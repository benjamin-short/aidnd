using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>SessionEngine part 6: quest journal + the client-facing projection.</summary>
public partial class SessionEngine
{
    public sealed record QuestStep(string Label, bool Done);

    public sealed record QuestStateView(string Id, string Title, string Detail, string Status, List<QuestStep> Steps);

    private sealed record QuestDef(string Id, string Title, string Detail, (string Label, string Flag)[] Steps);

    private static readonly QuestDef[] QuestDefs =
    [
        new("marsa", "The Murder of Marsa Vanily",
            "No wound, only frost. Find out who killed the crystal merchant — and why.",
            [
                ("Examine the scene at the Twisted Tea Kettle", "clue:frost"),
                ("Find the missing ledger page", "clue:ledger-page"),
                ("Identify the Shadow Clan courier", "clue:courier"),
                ("Uncover what the Sky Wardens are hiding", "clue:sky-wardens"),
                ("Gather every clue in the case", "clue:mirror"),
            ]),
        new("cellar", "The Brewer's Vault",
            "Something is locked below the Kettle. The seals, the goblin, the brass chest.",
            [
                ("Read the brewer's verse", "cellar:recipe-read"),
                ("Open the brewer's gate", "cellar:open"),
                ("Deal with the vault goblin", "slain:kettle-cellar:vault-guard"),
                ("Open the brass chest", "cellar:vault-chest"),
            ]),
        new("docks", "Trouble at the Docks",
            "Something is moving crates that are too heavy to be honest.",
            [("Clear the goblins from the docks", "slain:docks:monster-goblin")]),
    ];

    /// <summary>
    /// Quest journal, derived from session flags. The mystery is the spine; the
    /// Shadow Clan parcel is the side thread. Deterministic — the LLM narrates,
    /// but flags are the truth.
    /// </summary>
    public List<QuestStateView> QuestState(SavedSession session)
    {
        var flags = session.Flags.ToHashSet(StringComparer.Ordinal);
        return
        [
            .. QuestDefs.Select(q =>
            {
                var steps = q.Steps.Select(s => new QuestStep(s.Label, flags.Contains(s.Flag))).ToList();
                var done = steps.Count(s => s.Done);
                return new QuestStateView(q.Id, q.Title, q.Detail, done == steps.Count ? "complete" : "active", steps);
            }),
        ];
    }

    /// <summary>
    /// The client-facing session payload (the exact /api shape the web client
    /// consumes — player-safe: no llmMessages, no secrets beyond flags).
    /// </summary>
    public JsonObject PublicSession(SavedSession session)
    {
        var json = new JsonObject
        {
            ["id"] = session.Id,
            ["name"] = session.Name,
            ["ownerId"] = session.OwnerId,
            ["difficulty"] = session.Difficulty,
            ["adventure"] = session.Adventure,
            ["status"] = session.Status,
            ["players"] = JsonSerializer.SerializeToNode(session.Players),
            ["invited"] = JsonSerializer.SerializeToNode(session.Invited),
            ["dmName"] = Prompts.GetDifficultyForAdventure(session.Adventure, session.Difficulty).DmName,
            ["createdAt"] = session.CreatedAt,
            ["updatedAt"] = session.UpdatedAt,
            ["character"] = JsonSerializer.SerializeToNode(session.Character, JsonContract.Options),
            ["characters"] = CharactersNode(session),
            ["messages"] = JsonSerializer.SerializeToNode(session.UiMessages, JsonContract.Options),
            ["flags"] = JsonSerializer.SerializeToNode(session.Flags),
            ["npcTalks"] = JsonSerializer.SerializeToNode(ActiveNpcTalks(session), JsonContract.Options),
            ["hidden"] = session.Hidden is not null,
            ["solo"] = session.Solo == true,
            ["ready"] = JsonSerializer.SerializeToNode(session.Ready ?? []),
            ["diceHistory"] = JsonSerializer.SerializeToNode(session.DiceHistory, JsonContract.Options),
            ["knownClues"] = JsonSerializer.SerializeToNode(
                session.Flags.Where(f => f.StartsWith("clue:")).Select(f => f[5..]).ToList()),
            ["quests"] = JsonSerializer.SerializeToNode(QuestState(session), JsonContract.Options),
            // Monster hotspots defeated this session ("scene:hotspotId") — stay cleared
            ["slainSpots"] = JsonSerializer.SerializeToNode(
                session.Flags.Where(f => f.StartsWith("slain:")).Select(f => f[6..]).ToList()),
            ["combat"] = session.Combat is null ? null : CombatNode(session, session.Combat),
        };
        // JSON.stringify drops undefined-valued keys; these fields are optional in TS.
        if (session.Scene is not null) json["scene"] = session.Scene;
        if (session.PlayerScenes is not null) json["playerScenes"] = JsonSerializer.SerializeToNode(session.PlayerScenes);
        if (session.ShareCode is not null) json["shareCode"] = session.ShareCode;
        return json;
    }

    private JsonObject CharactersNode(SavedSession session)
    {
        var node = new JsonObject();
        foreach (var (userId, sheet) in session.Characters)
        {
            node[userId] = JsonSerializer.SerializeToNode(sheet, JsonContract.Options);
        }
        return node;
    }

    private JsonObject CombatNode(SavedSession session, CombatState combat)
    {
        var combatants = new JsonArray();
        foreach (var c in combat.Combatants)
        {
            if (c is PlayerCombatant p)
            {
                var sheet = CharacterFor(session, Owner(session, p));
                combatants.Add(new JsonObject
                {
                    ["id"] = p.Id,
                    ["kind"] = "player",
                    ["name"] = p.Name,
                    ["dexMod"] = p.DexMod,
                    ["initiative"] = InitiativeNode(p.Initiative),
                    ["userId"] = Owner(session, p),
                    ["race"] = sheet.Race,
                    ["appearance"] = p is not null && sheet.Appearance is not null
                        ? JsonSerializer.SerializeToNode(sheet.Appearance, JsonContract.Options) : null,
                    ["hp"] = sheet.Hp,
                    ["maxHp"] = sheet.MaxHp,
                    ["dodging"] = p.Dodging,
                    ["windUsed"] = p.WindUsed,
                    ["bonusUsed"] = p.BonusUsed,
                    ["reactionUsed"] = p.ReactionUsed,
                    ["pos"] = p.Pos is null ? null : VecNode(p.Pos),
                    ["conditions"] = ConditionsNode(p.Conditions),
                    ["concentrating"] = p.Concentrating,
                });
            }
            else if (c is MonsterCombatant m)
            {
                combatants.Add(new JsonObject
                {
                    ["id"] = m.Id,
                    ["kind"] = "monster",
                    ["refId"] = m.RefId,
                    ["name"] = m.Name,
                    ["hp"] = m.Hp,
                    ["maxHp"] = m.MaxHp,
                    ["ac"] = m.Ac,
                    ["attackBonus"] = m.AttackBonus,
                    ["damageDice"] = new JsonArray(m.DamageDice.Num, m.DamageDice.Sides),
                    ["damageType"] = m.DamageType,
                    ["pos"] = m.Pos is null ? null : VecNode(m.Pos),
                    ["hotspotId"] = m.HotspotId,
                    ["alive"] = m.Alive,
                    ["reacted"] = m.Reacted,
                    ["initiative"] = InitiativeNode(m.Initiative),
                    ["dexMod"] = m.DexMod,
                    ["conditions"] = ConditionsNode(m.Conditions),
                    ["concentrating"] = m.Concentrating,
                    ["xp"] = m.Xp ?? 0,
                });
            }
        }

        return new JsonObject
        {
            ["active"] = combat.Active,
            ["resolving"] = IsResolving(session),
            ["effects"] = JsonSerializer.SerializeToNode(RecentEffects(combat)),
            ["lastExchange"] = combat.LastExchange,
            ["offlineTurn"] = OfflineTurn(session),
            ["combatants"] = combatants,
            ["round"] = combat.Round,
            ["initiative"] = combat.InitiativeOrder is null ? null : new JsonObject
            {
                ["order"] = JsonSerializer.SerializeToNode(combat.InitiativeOrder.Order),
                ["cursor"] = combat.InitiativeOrder.Cursor,
            },
            ["dodging"] = combat.Dodging,
            ["disengaged"] = combat.Disengaged,
            ["actionUsed"] = combat.ActionUsed,
            ["movement"] = new JsonObject { ["used"] = combat.Movement.Used, ["max"] = combat.Movement.Max },
            ["surfaces"] = JsonSerializer.SerializeToNode(combat.Surfaces.Select(s => new
            {
                id = s.Id, kind = s.Kind == SurfaceKind.Fire ? "fire" : "oil", x = s.X, y = s.Y, r = s.R, rounds = s.Rounds,
            }).ToList()),
            ["bless"] = combat.Bless is null ? null : new JsonObject { ["by"] = combat.Bless.By, ["rounds"] = combat.Bless.Rounds },
            // which spot the encounter came from (slain tracking)
            ["source"] = combat.Source is null ? null : new JsonObject
            {
                ["scene"] = combat.Source.Scene, ["hotspotId"] = combat.Source.HotspotId,
            },
        };
    }

    private bool IsResolving(SavedSession session)
    {
        lock (_flagsLock) return _resolving.Contains(session);
    }

    private static JsonObject InitiativeNode(Initiative init) => new()
    {
        ["roll"] = init.Roll,
        ["mod"] = init.Mod,
        ["total"] = init.Total,
    };

    private static JsonObject VecNode(Vec2 v) => new() { ["x"] = v.X, ["y"] = v.Y };

    private static JsonArray ConditionsNode(List<Condition>? conditions)
    {
        var node = new JsonArray();
        if (conditions is not null)
        {
            foreach (var c in conditions)
            {
                node.Add(new JsonObject
                {
                    ["id"] = c.Id.ToString().ToLowerInvariant(),
                    ["rounds"] = c.Rounds,
                });
            }
        }
        return node;
    }
}