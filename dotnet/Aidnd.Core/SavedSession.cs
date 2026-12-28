using System.Text.Json;

namespace Aidnd.Core;

/// <summary>One live NPC conversation, shared with the party so others can listen in.</summary>
public sealed class NpcTalk
{
    public string NpcId { get; set; } = "";
    public string NpcName { get; set; } = "";
    public string UserId { get; set; } = "";
    public string Username { get; set; } = "";
    public List<NpcTalkLine> Lines { get; set; } = [];
    public long StartedAt { get; set; }
    public long UpdatedAt { get; set; }
}

public sealed class NpcTalkLine
{
    /// <summary>"player" or "npc".</summary>
    public string Speaker { get; set; } = "player";
    public string Text { get; set; } = "";
}

public sealed class SavedMessage
{
    public string? NarrationId { get; set; }
    /// <summary>"user" or "assistant".</summary>
    public string Role { get; set; } = "user";
    public string Content { get; set; } = "";
    public string? Chip { get; set; }
    public string? UserId { get; set; }
    /// <summary>Display name of the sender for user messages.</summary>
    public string? Username { get; set; }
}

public sealed class LlmMessage
{
    /// <summary>"system", "user" or "assistant".</summary>
    public string Role { get; set; } = "user";
    public string Content { get; set; } = "";
}

/// <summary>While the player is hiding: their stealth total and who has seen through it.</summary>
public sealed class HiddenState
{
    public int Roll { get; set; }
    public List<string> SeenBy { get; set; } = [];
}

/// <summary>Per-session NPC overrides: inventories changed by trades and thefts.</summary>
public sealed class NpcStateOverride
{
    public List<string>? Inventory { get; set; }
}

/// <summary>
/// Port of SavedSession (src/server/persistence.ts). JSON contract: camelCase,
/// undefined keys omitted (JSON.stringify semantics). Status/difficulty/adventure
/// stay permissive strings — the TS loader casts without validation.
/// </summary>
public sealed class SavedSession
{
    public string Id { get; set; } = "";
    /// <summary>Named save title (e.g. "Marsa Vanily case").</summary>
    public string Name { get; set; } = "Untitled";
    public string? OwnerId { get; set; }
    public string Difficulty { get; set; } = "neutral";
    public string Adventure { get; set; } = "murder";
    /// <summary>"lobby" | "playing" | "ended".</summary>
    public string Status { get; set; } = "playing";
    /// <summary>UserIds of players in this session.</summary>
    public List<string> Players { get; set; } = [];
    /// <summary>UserIds invited but not yet joined.</summary>
    public List<string> Invited { get; set; } = [];
    /// <summary>Per-player character sheets, keyed by userId (or "unowned" for legacy saves).</summary>
    public Dictionary<string, Character> Characters { get; set; } = [];
    /// <summary>Locations each player has travelled through, keyed by userId — powers map fog.</summary>
    public Dictionary<string, List<string>>? VisitedScenes { get; set; }
    /// <summary>Per-session NPC overrides: inventories changed by trades and thefts.</summary>
    public Dictionary<string, NpcStateOverride>? NpcState { get; set; }
    public HiddenState? Hidden { get; set; }
    /// <summary>Live NPC conversations keyed by npcId — stale ones are ignored, not deleted.</summary>
    public Dictionary<string, NpcTalk>? NpcTalks { get; set; }
    /// <summary>Starting scene, and fallback for saves predating individual travel.</summary>
    public string? Scene { get; set; }
    public Dictionary<string, string>? PlayerScenes { get; set; }
    /// <summary>Short code to join this lobby without seeing the lobby list.</summary>
    public string? ShareCode { get; set; }
    /// <summary>Solo lobby: hidden from the public lobby list (private game, still joinable by code).</summary>
    public bool? Solo { get; set; }
    /// <summary>UserIds of players who pressed ready in the lobby.</summary>
    public List<string>? Ready { get; set; }
    /// <summary>Recent dice rolls (last 20).</summary>
    public List<DiceResult> DiceHistory { get; set; } = [];
    public long CreatedAt { get; set; }
    public long UpdatedAt { get; set; }
    /// <summary>Legacy single-character field; kept in sync with Characters[ownerId].</summary>
    public Character Character { get; set; } = new();
    public List<SavedMessage> UiMessages { get; set; } = [];
    public List<LlmMessage> LlmMessages { get; set; } = [];
    public List<string> Flags { get; set; } = [];
    public CombatState? Combat { get; set; }

    /// <summary>
    /// Load-time normalization — the loadSession() semantics of persistence.ts:
    /// defaults for absent fields, buildCharacter over every sheet, legacy
    /// single-character bootstrap, and the roster repair for saves whose player
    /// slots bind to another player's roster file. playerDefault is injected so
    /// Core stays free of file I/O (the server wires the real roster).
    /// </summary>
    public static SavedSession? FromElement(JsonElement data, Func<string, Character>? playerDefault = null)
    {
        if (data.ValueKind != JsonValueKind.Object) return null;

        var session = new SavedSession
        {
            Id = data.TryGetProperty("id", out var idEl) && idEl.ValueKind == JsonValueKind.String ? idEl.GetString()! : "",
            Name = CombatJson.Str(data, "name")
                   ?? (data.TryGetProperty("character", out var ch) && ch.ValueKind == JsonValueKind.Object
                       ? CombatJson.Str(ch, "name") : null)
                   ?? "Untitled",
            OwnerId = CombatJson.Str(data, "ownerId"),
            Difficulty = CombatJson.Str(data, "difficulty") ?? "neutral",
            Adventure = CombatJson.Str(data, "adventure") ?? "murder",
            Status = CombatJson.Str(data, "status") ?? "playing",
            Players = StrList(data, "players"),
            Invited = StrList(data, "invited") ?? [],
            Scene = CombatJson.Str(data, "scene"),
            ShareCode = CombatJson.Str(data, "shareCode"),
            Solo = data.TryGetProperty("solo", out var soloEl) && soloEl.ValueKind is JsonValueKind.True or JsonValueKind.False
                ? soloEl.GetBoolean() : null,
            Ready = StrList(data, "ready"),
            DiceHistory = DiceList(data),
            CreatedAt = data.TryGetProperty("createdAt", out var ca) && ca.ValueKind == JsonValueKind.Number ? ca.GetInt64() : 0,
            UpdatedAt = data.TryGetProperty("updatedAt", out var ua) && ua.ValueKind == JsonValueKind.Number ? ua.GetInt64() : 0,
            Character = data.TryGetProperty("character", out var charEl) && charEl.ValueKind == JsonValueKind.Object
                ? CharacterJsonConverter.FromElement(charEl) : CharacterFactory.Build(new CharacterInput()),
            UiMessages = Messages(data),
            LlmMessages = LlmMessagesFrom(data),
            Flags = StrList(data, "flags") ?? [],
            Combat = NormalizeSavedCombat(data.TryGetProperty("combat", out var combatEl) ? combatEl : (JsonElement?)null),
        };

        // characters: built sheets, or the legacy single-character bootstrap
        if (data.TryGetProperty("characters", out var charsEl) && charsEl.ValueKind == JsonValueKind.Object)
        {
            session.Characters = [];
            foreach (var p in charsEl.EnumerateObject())
            {
                if (p.Value.ValueKind == JsonValueKind.Object)
                    session.Characters[p.Name] = CharacterJsonConverter.FromElement(p.Value);
            }
        }
        else
        {
            session.Characters[session.OwnerId ?? "unowned"] = session.Character;
        }

        if (data.TryGetProperty("visitedScenes", out var vs) && vs.ValueKind == JsonValueKind.Object)
        {
            session.VisitedScenes = [];
            foreach (var p in vs.EnumerateObject())
                session.VisitedScenes[p.Name] = p.Value.ValueKind == JsonValueKind.Array
                    ? p.Value.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
                    : [];
        }
        if (data.TryGetProperty("npcState", out var ns) && ns.ValueKind == JsonValueKind.Object)
        {
            session.NpcState = [];
            foreach (var p in ns.EnumerateObject())
            {
                session.NpcState[p.Name] = new NpcStateOverride
                {
                    Inventory = p.Value.ValueKind == JsonValueKind.Object
                        ? p.Value.TryGetProperty("inventory", out var inv) && inv.ValueKind == JsonValueKind.Array
                            ? inv.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
                            : null
                        : null,
                };
            }
        }
        if (data.TryGetProperty("hidden", out var hid) && hid.ValueKind == JsonValueKind.Object)
        {
            session.Hidden = new HiddenState
            {
                Roll = CombatJson.Int(hid, "roll") ?? 0,
                SeenBy = StrList(hid, "seenBy") ?? [],
            };
        }
        if (data.TryGetProperty("npcTalks", out var talks) && talks.ValueKind == JsonValueKind.Object)
        {
            session.NpcTalks = [];
            foreach (var p in talks.EnumerateObject())
            {
                if (p.Value.ValueKind != JsonValueKind.Object) continue;
                session.NpcTalks[p.Name] = new NpcTalk
                {
                    NpcId = CombatJson.Str(p.Value, "npcId") ?? p.Name,
                    NpcName = CombatJson.Str(p.Value, "npcName") ?? "",
                    UserId = CombatJson.Str(p.Value, "userId") ?? "",
                    Username = CombatJson.Str(p.Value, "username") ?? "",
                    Lines = p.Value.TryGetProperty("lines", out var lines) && lines.ValueKind == JsonValueKind.Array
                        ? lines.EnumerateArray().Where(l => l.ValueKind == JsonValueKind.Object).Select(l => new NpcTalkLine
                        {
                            Speaker = CombatJson.Str(l, "speaker") ?? "player",
                            Text = CombatJson.Str(l, "text") ?? "",
                        }).ToList()
                        : [],
                    StartedAt = p.Value.TryGetProperty("startedAt", out var sa) && sa.ValueKind == JsonValueKind.Number ? sa.GetInt64() : 0,
                    UpdatedAt = p.Value.TryGetProperty("updatedAt", out var upa) && upa.ValueKind == JsonValueKind.Number ? upa.GetInt64() : 0,
                };
            }
        }
        if (data.TryGetProperty("playerScenes", out var ps) && ps.ValueKind == JsonValueKind.Object)
        {
            session.PlayerScenes = [];
            foreach (var p in ps.EnumerateObject())
                if (p.Value.ValueKind == JsonValueKind.String) session.PlayerScenes[p.Name] = p.Value.GetString()!;
        }

        // Roster repair: older multiplayer saves could bind two player slots to
        // the same roster file. Needs the roster lookup (server injects it).
        if (playerDefault is not null)
        {
            foreach (var id in session.Players)
            {
                session.Characters.TryGetValue(id, out var sheet);
                if (sheet is not null && (string.IsNullOrEmpty(sheet.OwnerId) || sheet.OwnerId == id)) continue;
                var own = playerDefault(id);
                if (sheet is not null) own.Hp = Math.Min(own.MaxHp, sheet.Hp);
                session.Characters[id] = own;
                if (id == session.OwnerId) session.Character = own;
                var hero = session.Combat?.Combatants.OfType<PlayerCombatant>()
                    .FirstOrDefault(c => (c.UserId ?? session.OwnerId) == id);
                if (hero is not null) hero.Name = own.Name;
            }
        }

        return session;
    }

    /// <summary>Saves from before combatants existed carry a single `monster` field.</summary>
    public static CombatState? NormalizeSavedCombat(JsonElement? raw)
    {
        if (raw is not { } el || el.ValueKind != JsonValueKind.Object) return null;
        if (el.TryGetProperty("combatants", out var c) && c.ValueKind == JsonValueKind.Array) return CombatJson.FromElement(el);
        return MigrateLegacyCombat(el);
    }

    /// <summary>
    /// Port of migrateLegacyCombat (combat.ts): a pre-combatants save with a
    /// single `monster` field becomes a two-combatant fight with rolled-in
    /// legacy initiative.
    /// </summary>
    public static CombatState? MigrateLegacyCombat(JsonElement raw)
    {
        try
        {
            if (raw.ValueKind != JsonValueKind.Object
                || !raw.TryGetProperty("monster", out var m) || m.ValueKind != JsonValueKind.Object
                || (raw.TryGetProperty("combatants", out var c) && c.ValueKind == JsonValueKind.Array))
                return null;

            var legacyInit = raw.TryGetProperty("initiative", out var li) && li.ValueKind == JsonValueKind.Object ? li : default;
            // id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
            var id = System.Text.RegularExpressions.Regex.Replace(
                (CombatJson.Str(m, "name") ?? "").ToLowerInvariant(), "[^a-z0-9]+", "-");

            List<string> order;
            if (legacyInit.ValueKind == JsonValueKind.Object
                && legacyInit.TryGetProperty("order", out var o) && o.ValueKind == JsonValueKind.Array
                && o.EnumerateArray().Any(x => x.ValueKind == JsonValueKind.String && x.GetString() == "player")
                && o.GetArrayLength() == 2)
            {
                order = o.EnumerateArray().Select(x => x.GetString() == "monster" ? id : x.GetString()!).ToList();
            }
            else if (legacyInit.ValueKind == JsonValueKind.Object
                && legacyInit.TryGetProperty("playerWins", out var pw) && pw.ValueKind == JsonValueKind.False)
            {
                order = [id, "player"];
            }
            else
            {
                order = ["player", id];
            }

            var playerTotal = LegacyRollTotal(legacyInit, "player") ?? CombatJson.Int(legacyInit, "player") ?? 10;
            var monsterTotal = LegacyRollTotal(legacyInit, "monster") ?? CombatJson.Int(legacyInit, "monster") ?? 10;

            var player = new PlayerCombatant("player", "You", 0, new Initiative(0, 0, playerTotal))
            {
                Dodging = CombatJson.Truthy(raw, "dodging") || CombatJson.Truthy(raw, "defending"),
                Conditions = [],
            };
            var monsterHp = CombatJson.Int(m, "hp") ?? 7;
            var monster = new MonsterCombatant(id, (CombatJson.Str(m, "name") ?? "").ToLowerInvariant(),
                CombatJson.Str(m, "name") ?? "", CombatJson.Int(m, "dexMod") ?? 0, new Initiative(0, 0, monsterTotal))
            {
                Hp = monsterHp,
                MaxHp = CombatJson.Int(m, "maxHp") ?? monsterHp,
                Ac = CombatJson.Int(m, "ac") ?? 15,
                AttackBonus = CombatJson.Int(m, "attackBonus") ?? 4,
                DamageDice = m.TryGetProperty("damageDice", out var dd) && dd.ValueKind == JsonValueKind.Array
                    && dd.GetArrayLength() >= 2
                    && dd.EnumerateArray().Take(2).All(x => x.ValueKind == JsonValueKind.Number)
                    ? (dd.EnumerateArray().ElementAt(0).GetInt32(), dd.EnumerateArray().ElementAt(1).GetInt32())
                    : (1, 6),
                Alive = (CombatJson.Int(m, "hp") ?? 0) > 0,
                Pos = raw.TryGetProperty("monsterPos", out var pos) && pos.ValueKind == JsonValueKind.Object
                    ? new Vec2(CombatJson.Dbl(pos, "x") ?? 0, CombatJson.Dbl(pos, "y") ?? 0) : null,
                Conditions = [],
            };

            return new CombatState
            {
                Active = CombatJson.Bool(raw, "active"),
                Combatants = [player, monster],
                Round = CombatJson.Int(raw, "round") ?? 1,
                LastAction = CombatJson.Str(raw, "lastAction") == "monster" ? LastActionKind.Monster
                    : CombatJson.Str(raw, "lastAction") == "player" ? LastActionKind.Player : null,
                InitiativeOrder = new InitiativeTracker(order, order.IndexOf("player")),
                Dodging = CombatJson.Bool(raw, "dodging") || CombatJson.Bool(raw, "defending"),
                Disengaged = CombatJson.Bool(raw, "disengaged"),
                ActionUsed = CombatJson.Bool(raw, "actionUsed"),
                Movement = raw.TryGetProperty("movement", out var mv) && mv.ValueKind == JsonValueKind.Object
                    ? new MovementBudget(CombatJson.Int(mv, "used") ?? 0, CombatJson.Int(mv, "max") ?? CombatScale.MovementPerTurn)
                    : new MovementBudget(0, CombatScale.MovementPerTurn),
                Source = raw.TryGetProperty("source", out var src) && src.ValueKind == JsonValueKind.Object
                    ? new CombatSource(CombatJson.Str(src, "scene") ?? "", CombatJson.Str(src, "hotspotId") ?? "") : null,
                Surfaces = [],
                Bless = null,
            };
        }
        catch
        {
            return null;
        }
    }

    private static int? LegacyRollTotal(JsonElement init, string who)
    {
        if (init.ValueKind != JsonValueKind.Object || !init.TryGetProperty("rolls", out var rolls) || rolls.ValueKind != JsonValueKind.Array)
            return null;
        foreach (var r in rolls.EnumerateArray())
        {
            if (r.ValueKind == JsonValueKind.Object && CombatJson.Str(r, "who") == who)
                return CombatJson.Int(r, "total");
        }
        return null;
    }

    private static List<string>? StrList(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
            : null;

    private static List<DiceResult> DiceList(JsonElement data)
    {
        var outList = new List<DiceResult>();
        if (!data.TryGetProperty("diceHistory", out var dh) || dh.ValueKind != JsonValueKind.Array) return outList;
        foreach (var d in dh.EnumerateArray())
        {
            if (d.ValueKind != JsonValueKind.Object) continue;
            var rolls = d.TryGetProperty("rolls", out var r) && r.ValueKind == JsonValueKind.Array
                ? r.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetInt32()).ToArray()
                : [];
            outList.Add(new DiceResult(
                CombatJson.Int(d, "sides") ?? 0,
                CombatJson.Int(d, "numDice") ?? rolls.Length,
                rolls,
                CombatJson.Int(d, "modifier") ?? 0,
                CombatJson.Int(d, "total") ?? 0,
                CombatJson.Str(d, "label") ?? "",
                d.TryGetProperty("timestamp", out var t) && t.ValueKind == JsonValueKind.Number ? t.GetInt64() : 0));
        }
        return outList;
    }

    private static List<SavedMessage> Messages(JsonElement data)
    {
        var outList = new List<SavedMessage>();
        if (!data.TryGetProperty("uiMessages", out var msgs) || msgs.ValueKind != JsonValueKind.Array) return outList;
        foreach (var m in msgs.EnumerateArray())
        {
            if (m.ValueKind != JsonValueKind.Object) continue;
            outList.Add(new SavedMessage
            {
                NarrationId = CombatJson.Str(m, "narrationId"),
                Role = CombatJson.Str(m, "role") ?? "user",
                Content = CombatJson.Str(m, "content") ?? "",
                Chip = CombatJson.Str(m, "chip"),
                UserId = CombatJson.Str(m, "userId"),
                Username = CombatJson.Str(m, "username"),
            });
        }
        return outList;
    }

    private static List<LlmMessage> LlmMessagesFrom(JsonElement data)
    {
        var outList = new List<LlmMessage>();
        if (!data.TryGetProperty("llmMessages", out var msgs) || msgs.ValueKind != JsonValueKind.Array) return outList;
        foreach (var m in msgs.EnumerateArray())
        {
            if (m.ValueKind != JsonValueKind.Object) continue;
            outList.Add(new LlmMessage
            {
                Role = CombatJson.Str(m, "role") ?? "user",
                Content = CombatJson.Str(m, "content") ?? "",
            });
        }
        return outList;
    }
}