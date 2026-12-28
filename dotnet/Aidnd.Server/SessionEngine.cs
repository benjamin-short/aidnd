using System.Collections.Concurrent;
using System.Security.Cryptography;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of src/server/sessions.ts — the session orchestration layer. Partial
/// class: SessionEngine.Core (this file) + SessionEngine.Combat (combat flow).
/// </summary>
public partial class SessionEngine(SessionServices services)
{
    protected readonly SessionServices Services = services;

    // In-memory session registry (the TS `sessions` Map).
    private readonly ConcurrentDictionary<string, SavedSession> _sessions = new(StringComparer.Ordinal);
    // Per-session serialized write queue (the TS writes WeakMap promise chain).
    private readonly ConcurrentDictionary<SavedSession, SemaphoreSlim> _writeLocks = new();
    // Transient flags: mid-combat-resolution / currently-playing-slots.
    private readonly HashSet<SavedSession> _resolving = [];
    private readonly HashSet<SavedSession> _playingSlots = [];
    private readonly object _flagsLock = new();

    public SavedSession? GetSession(string id) => _sessions.GetValueOrDefault(id);

    public void Remember(SavedSession session) => _sessions[session.Id] = session;

    public async Task<SavedSession?> LoadOrRemember(string id)
    {
        if (_sessions.TryGetValue(id, out var cached)) return cached;
        var loaded = Services.Saves.LoadSession(id);
        if (loaded is not null) _sessions[id] = loaded;
        return loaded;
    }

    public async Task<SavedSession?> FindByShareCode(string code)
    {
        foreach (var summary in Services.Saves.ListSessions())
        {
            var session = await LoadOrRemember(summary.Id);
            if (session?.ShareCode == code.Trim().ToUpperInvariant()) return session;
        }
        return null;
    }

    /// <summary>
    /// Serialized save (never mid-slot): skip while the combat loop plays
    /// slots, refresh updatedAt, write the save, then mirror each owned sheet
    /// back to its roster. The anonymous single-player fallback also refreshes
    /// hero.json (character.ts getOrCreateHero's file).
    /// </summary>
    /// <summary>Public save entry point (HTTP layer: rename and friends).</summary>
    public Task PersistPublic(SavedSession session) => Persist(session);

    protected async Task Persist(SavedSession session)
    {
        var gate = _writeLocks.GetOrAdd(session, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            lock (_flagsLock)
            {
                if (_playingSlots.Contains(session)) return;
            }
            session.UpdatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            Services.Saves.SaveSession(session);
            foreach (var (uid, character) in session.Characters)
            {
                if (uid == "unowned" || uid.Length == 0 || character.OwnerId != uid) continue;
                try { Services.Saves.UpdateRosterCharacter(character); } catch { /* best effort */ }
            }
            var ids = session.Characters.Keys.ToList();
            if (session.OwnerId is null && ids.Count == 1)
            {
                var single = session.Characters[ids[0]];
                if (single is not null) SaveHeroJson(single);
            }
        }
        finally
        {
            gate.Release();
        }
    }

    /// <summary>hero.json is only the anonymous single-player fallback.</summary>
    private void SaveHeroJson(Character character)
    {
        try
        {
            var dir = Path.Combine(Services.Config.DataDir, "characters");
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "hero.json"), JsonContract.WriteJson(character));
        }
        catch
        {
            // best effort (TS .catch(() => undefined))
        }
    }

    // -- character/scene helpers ----------------------------------------------

    public string? SceneFor(SavedSession session, string? userId) =>
        (userId is not null && session.PlayerScenes is not null && session.PlayerScenes.TryGetValue(userId, out var s))
            ? s : session.Scene;

    private bool Participating(SavedSession session, string? uid)
    {
        var fight = session.Combat;
        return fight?.Active == true && Heroes(fight).Any(h => Owner(session, h) == uid);
    }

    public Character CharacterFor(SavedSession session, string? userId)
    {
        if (userId is not null && session.Characters.TryGetValue(userId, out var sheet)) return sheet;
        // Fallback: owner character, then any, then default
        if (session.OwnerId is not null && session.Characters.TryGetValue(session.OwnerId, out var owned)) return owned;
        foreach (var ch in session.Characters.Values) return ch;
        return session.Character;
    }

    /// <summary>
    /// setCharacter: mutate the existing sheet in place so references held by
    /// callers (tests, the combat loop) stay live; sync the legacy "character"
    /// field for the owner.
    /// </summary>
    protected static void SetCharacter(SavedSession session, string? userId, Character character)
    {
        if (userId is not null)
        {
            if (session.Characters.TryGetValue(userId, out var current) && !ReferenceEquals(current, character))
            {
                Assign(current, character);
            }
            else
            {
                session.Characters[userId] = character;
            }
        }
        if (session.OwnerId == userId || userId is null)
        {
            session.Character = character;
        }
    }

    /// <summary>Field-for-field copy (the TS Object.assign-after-delete semantics).</summary>
    internal static void Assign(Character target, Character source)
    {
        target.Id = source.Id;
        target.Appearance = source.Appearance;
        target.Name = source.Name;
        target.Race = source.Race;
        target.CharClass = source.CharClass;
        target.Stats.Str = source.Stats.Str;
        target.Stats.Dex = source.Stats.Dex;
        target.Stats.Con = source.Stats.Con;
        target.Stats.Int = source.Stats.Int;
        target.Stats.Wis = source.Stats.Wis;
        target.Stats.Cha = source.Stats.Cha;
        target.Skills = new Dictionary<string, int>(source.Skills);
        target.Inventory = [.. source.Inventory];
        target.Hp = source.Hp;
        target.MaxHp = source.MaxHp;
        target.Ac = source.Ac;
        target.AttackBonus = source.AttackBonus;
        target.DamageDice = source.DamageDice;
        target.OwnerId = source.OwnerId;
        target.CreatorName = source.CreatorName;
        target.CreatedAt = source.CreatedAt;
        target.Bio = source.Bio;
        target.Level = source.Level;
        target.Xp = source.Xp;
        target.Equipped = source.Equipped is null ? null
            : new EquippedGear { Weapon = source.Equipped.Weapon, Armor = source.Equipped.Armor, Shield = source.Equipped.Shield };
        target.SpellSlots = source.SpellSlots is null ? null : new Dictionary<string, int>(source.SpellSlots);
        target.Gold = source.Gold;
    }

    protected static List<PlayerCombatant> Heroes(CombatState combat) =>
        [.. combat.Combatants.OfType<PlayerCombatant>()];

    /// <summary>Math.hypot (the TS engine's distance measure, world px).</summary>
    internal static double Distance(double ax, double ay, double bx, double by) =>
        Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));

    internal static double Distance(Vec2 a, Vec2 b) => Distance(a.X, a.Y, b.X, b.Y);

    protected static string? Owner(SavedSession session, PlayerCombatant hero) => hero.UserId ?? session.OwnerId;

    private static string CharacterAbilitySummary(Character character)
    {
        var strMod = Tools.AbilityMod(character.Stats.Str);
        return $"HP {character.Hp}/{character.MaxHp} · AC {character.Ac} · STR mod {(strMod >= 0 ? "+" : string.Empty)}{strMod}";
    }

    private string CharacterBlock(Character character, string? scene = null)
    {
        var s = character.Stats;
        var inventory = character.Inventory.Count > 0 ? string.Join(", ", character.Inventory) : "none";
        var sceneLine = string.IsNullOrEmpty(scene) ? "" : $" Scene: {scene}.";
        return $"Player character: {character.Name}, {character.Race} {character.CharClass}. {CharacterAbilitySummary(character)}. " +
               $"Stats: STR {s.Str} DEX {s.Dex} CON {s.Con} INT {s.Int} WIS {s.Wis} CHA {s.Cha}. Inventory: {inventory}." + sceneLine;
    }

    private string PartyBlock(SavedSession session, string? actorUserId)
    {
        var actors = session.Characters.ToList();
        if (actors.Count <= 1) return "";
        var lines = new List<string> { "Party:" };
        foreach (var (uid, ch) in actors)
        {
            var marker = $" in {SceneFor(session, uid)}{(uid == actorUserId ? " (this action)" : string.Empty)}";
            lines.Add($"  - {ch.Name} ({ch.Race} {ch.CharClass}) — HP {ch.Hp}/{ch.MaxHp}, AC {ch.Ac}{marker}");
        }
        return string.Join("\n", lines);
    }

    private string MysteryContext(SavedSession session)
    {
        var mystery = Services.Data.LoadMystery("marsa-vanily");
        if (mystery is null) return "";
        var known = session.Flags.Where(f => f.StartsWith("clue:")).Select(f => f[5..]).ToList();
        return MysteryRules.FormatMysteryContext(mystery, known);
    }

    /// <summary>Scene importance + NPC knowledge for the current location — feeds the DM.</summary>
    protected string LocationContext(string? sceneId)
    {
        try
        {
            var world = Services.Data.LoadWorld();
            var map = world.Maps.FirstOrDefault(m => m.Locations.Any(l => l.Id == sceneId)) ?? world.Maps.FirstOrDefault();
            return WorldQueries.FormatLocationContext(map, world.Npcs, sceneId);
        }
        catch
        {
            return "";
        }
    }

    /// <summary>randomBytes(3) hex uppercase → "ABC-123".</summary>
    internal static string GenerateShareCode()
    {
        var bytes = RandomNumberGenerator.GetBytes(3);
        var hex = Convert.ToHexString(bytes); // 6 uppercase chars
        return $"{hex[..3]}-{hex[3..]}";
    }
}