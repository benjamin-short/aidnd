using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>index.ts: combat endpoints and NPC talk.</summary>
public static partial class WebApi
{
    private static readonly string[] CombatActions =
    [
        "attack", "move", "skip-offline", "second-wind", "dash", "disengage", "dodge", "end-turn", "cast", "oil", "use-item",
    ];

    private static PlayerCombatAction ParseCombatAction(string action) => action switch
    {
        "attack" => PlayerCombatAction.Attack,
        "move" => PlayerCombatAction.Move,
        "skip-offline" => PlayerCombatAction.SkipOffline,
        "second-wind" => PlayerCombatAction.SecondWind,
        "dash" => PlayerCombatAction.Dash,
        "disengage" => PlayerCombatAction.Disengage,
        "dodge" => PlayerCombatAction.Dodge,
        "end-turn" => PlayerCombatAction.EndTurn,
        "cast" => PlayerCombatAction.Cast,
        "oil" => PlayerCombatAction.Oil,
        "use-item" => PlayerCombatAction.UseItem,
        _ => throw new InvalidOperationException($"Unknown combat action \"{action}\""),
    };

    private static void MapCombatEndpoints(WebApplication app, ApiHub hub)
    {
        app.MapPost("/api/session/{id}/combat/start", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            try
            {
                var session0 = await hub.Engine.LoadOrRemember(id);
                var monster = StringProp(body, "monster") ?? "goblin";
                var group = new List<string>();
                CombatSource? source = null;
                Vec2? monsterPos = null;
                var hotspotId = StringProp(body, "hotspotId") ?? "";
                var here = session0 is not null ? hub.Engine.SceneFor(session0, user?.Id) : null;
                if (hotspotId.Length > 0 && here is not null)
                {
                    // World encounter: the monster (and its spot) come from the scene layout
                    var layout = hub.Services.Scenes.LoadSceneLayout(here);
                    var hotspot = layout?.Hotspots.Find(h => h.Id == hotspotId && h.Kind == SceneHotspotKind.Monster);
                    if (hotspot is null) return Error($"No monster hotspot \"{hotspotId}\" in {here}", 400);
                    if (string.IsNullOrEmpty(hotspot.RefId)) return Error($"Monster hotspot \"{hotspotId}\" has no monster reference", 400);
                    monster = hotspot.RefId;
                    group = [.. hotspot.Group];
                    source = new CombatSource(here, hotspotId);
                    monsterPos = new Vec2(hotspot.X, hotspot.Y);
                }
                var point = VecProp(body, "playerPos");
                Vec2? startPos = source is not null && point is not null ? point : null;
                var session = await hub.Engine.StartCombat(id, user?.Id, monster, source, monsterPos, group, startPos);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/combat/turn", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var actionRaw = StringProp(body, "action") ?? "attack";
            if (!CombatActions.Contains(actionRaw))
                return Error($"Unknown combat action \"{actionRaw}\"", 400);
            var movementUsed = NumberProp(body, "movementUsed") is { } mv ? (int?)mv : null;
            var playerPos = VecProp(body, "playerPos");
            var path = new List<Vec2>();
            if (body["path"] is JsonArray pathArr)
            {
                if (pathArr.Count > 4096) return Error("Invalid movement path", 400);
                foreach (var p in pathArr)
                {
                    var po = p as JsonObject;
                    var x = po is not null ? NumberProp(po, "x") : null;
                    var y = po is not null ? NumberProp(po, "y") : null;
                    if (x is null || y is null) return Error("Invalid movement path", 400);
                    path.Add(new Vec2(x.Value, y.Value));
                }
            }
            var targetId = StringProp(body, "targetId");
            var spell = StringProp(body, "spell");
            var slot = NumberProp(body, "slot") is { } sl ? (int?)sl : null;
            var item = StringProp(body, "item");
            try
            {
                var session = await hub.Engine.CombatPlayerAction(id, user?.Id, ParseCombatAction(actionRaw),
                    movementUsed, playerPos, targetId, path,
                    new SessionEngine.CombatActionExtras { Spell = spell, Slot = slot, Item = item });
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/combat/end", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            try
            {
                if (existing?.Combat?.Active == true && existing.OwnerId != (user?.Id ?? "") &&
                    !existing.Combat.Combatants.OfType<PlayerCombatant>()
                        .Any(h => h.Id == "player" && h.UserId == user?.Id))
                {
                    return Error("Only the host or encounter leader can end the fight.", 403);
                }
                var session = await hub.Engine.EndCombat(id);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });
    }

    // --- talk to an NPC (in-character LLM dialogue, secret-bounded) ---

    private static void MapTalkEndpoints(WebApplication app, ApiHub hub)
    {
        app.MapPost("/api/npcs/{id}/talk", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to talk to NPCs", 401);
            var body = await ReadBody(c);
            var message = (StringProp(body, "message") ?? "").Trim();
            if (message.Length == 0) return Error("message required", 400);
            if (message.Length > 2000) return Error("message too long", 400);
            try
            {
                var sessionId = StringProp(body, "sessionId");
                var result = await hub.NpcChat.TalkToNpc(id, message, StringProp(body, "characterName"), sessionId);
                // Keep a live transcript on the session so partymates can listen in.
                await hub.Engine.RecordNpcTalk(sessionId, new SessionEngine.NpcTalkRecord(
                    result.NpcId, result.NpcName, user.Id, user.Username, message, result.Reply));
                return Results.Json(new JsonObject
                {
                    ["reply"] = result.Reply,
                    ["npcId"] = result.NpcId,
                    ["npcName"] = result.NpcName,
                });
            }
            catch (Exception err)
            {
                var status = err.Message.Contains("Unknown NPC") ? 404 : 500;
                return Error(err.Message, status);
            }
        });
    }
}