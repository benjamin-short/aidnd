using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>index.ts: the per-session action endpoints (messages, dice, world, sprites, NPCs).</summary>
public static partial class WebApi
{
    private static void MapSessionEndpoints(WebApplication app, ApiHub hub)
    {
        // --- messaging ---
        app.MapPost("/api/session/{id}/message/stream", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var content = StringProp(body, "content") ?? "";

            c.Response.ContentType = "text/event-stream";
            c.Response.Headers["Cache-Control"] = "no-cache";
            c.Response.Headers["Connection"] = "keep-alive";
            // The engine's onChunk callback is sync; Kestrel forbids the sync
            // Write methods but allows awaiting the async ones inline (no
            // SynchronizationContext here, so blocking is safe and ordered).
            void SendEvent(JsonObject node)
            {
                var bytes = System.Text.Encoding.UTF8.GetBytes($"data: {node.ToJsonString()}\n\n");
                c.Response.Body.WriteAsync(bytes).GetAwaiter().GetResult();
                c.Response.Body.FlushAsync().GetAwaiter().GetResult();
            }
            try
            {
                await hub.Engine.SendPlayerMessageStream(id, user?.Id, content, text =>
                    SendEvent(new JsonObject { ["type"] = "chunk", ["text"] = text }));
                SendEvent(new JsonObject { ["type"] = "done" });
            }
            catch (Exception err)
            {
                SendEvent(new JsonObject { ["type"] = "error", ["error"] = err.Message });
            }
            return Results.Empty;
        });

        app.MapPost("/api/session/{id}/message", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var content = StringProp(body, "content") ?? "";
            try
            {
                var session = await hub.Engine.SendPlayerMessage(id, user?.Id, content);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, err.Message.Contains("not found") ? 404 : 500);
            }
        });

        app.MapPost("/api/session/{id}/action", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var kind = StringProp(body, "kind") ?? "";
            if (kind is not ("attack" or "check" or "damage" or "heal"))
                return Error("kind must be attack|check|damage|heal", 400);
            try
            {
                var session = await hub.Engine.PerformAction(id, user?.Id, kind,
                    skill: StringProp(body, "skill"),
                    dc: (int?)NumberProp(body, "dc"),
                    amount: (int?)NumberProp(body, "amount"),
                    userText: StringProp(body, "userText"));
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, err.Message.Contains("not found") ? 404 : 400);
            }
        });

        app.MapPost("/api/session/{id}/discover", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!IsPlayer(session, user?.Id)) return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var clueId = StringProp(body, "clueId") ?? "";
            if (clueId.Length == 0) return Error("clueId required", 400);
            try
            {
                var updated = await hub.Engine.DiscoverClue(session.Id, user?.Id, clueId);
                return Results.Json(SessionJson(hub, updated));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        // --- world interaction ---
        app.MapPost("/api/session/{id}/explore", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            try
            {
                await hub.Engine.Explore(session, user?.Id, StringProp(body, "id") ?? "", VecProp(body, "pos"));
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message.Length > 0 ? err.Message : "Interaction failed", 400);
            }
        });

        app.MapPost("/api/session/{id}/npc-action", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            try
            {
                await hub.Engine.NpcAction(session, user?.Id, new SessionEngine.NpcActionInput
                {
                    NpcId = StringProp(body, "npcId") ?? "",
                    Action = StringProp(body, "action") ?? "",
                    Item = StringProp(body, "item"),
                    Mode = StringProp(body, "mode"),
                });
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message.Length > 0 ? err.Message : "That didn't work", 400);
            }
        });

        app.MapPost("/api/session/{id}/hide", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            try
            {
                var hide = body["hide"] is JsonValue hv && hv.TryGetValue(out bool hb) && hb;
                await hub.Engine.HideCharacter(session, user?.Id, hide);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message.Length > 0 ? err.Message : "That didn't work", 400);
            }
        });

        app.MapPost("/api/session/{id}/perception", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            await hub.Engine.NpcPerception(session, user?.Id, StringProp(body, "npcId") ?? "");
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        app.MapPost("/api/session/{id}/talk-end", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            await hub.Engine.EndNpcTalk(session.Id, StringProp(body, "npcId") ?? "");
            return Results.Json(new JsonObject
            {
                ["npcTalks"] = JsonSerializer.SerializeToNode(hub.Engine.ActiveNpcTalks(session), JsonContract.Options),
            });
        });

        app.MapPost("/api/session/{id}/appearance", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var bodyObj = await TryReadObject(c);
            if (bodyObj is null) return Error("Appearance required", 400);
            await hub.Engine.UpdateAppearance(session, user?.Id, ParseAppearance(bodyObj) ?? new Appearance());
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- sprite presence ---
        app.MapPost("/api/session/{id}/sprite", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in", 401);
            var body = await ReadBody(c);
            if (body["leave"] is JsonValue lv && lv.TryGetValue(out bool lb) && lb)
            {
                hub.Services.Sprites.ClearSpritePosition(id, user.Id);
                return Results.Json(new JsonObject { ["ok"] = true });
            }
            var x = NumberProp(body, "x");
            var y = NumberProp(body, "y");
            if (x is null || y is null) return Error("x and y required", 400);
            var scene = StringProp(body, "scene") is { } s && s.Length > 0 ? s : "default";
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user.Id)) return Error("Not a player", 403);
            if (scene != hub.Engine.SceneFor(session, user.Id)) return Results.Json(new JsonObject { ["ok"] = false });
            hub.Services.Sprites.SetSpritePosition(session.Id, user.Id, x.Value, y.Value, scene);
            await hub.Engine.RecruitNearby(session);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        app.MapGet("/api/session/{id}/sprite", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!IsPlayer(session, user?.Id)) return Error("Not a player in this session", 403);
            var scene = hub.Engine.SceneFor(session, user?.Id);
            var pub = hub.Engine.PublicSession(session);

            // Fog of war: rooms this player has travelled through (plus where they stand).
            var visited = new List<string>();
            foreach (var s in (session.VisitedScenes is not null && session.VisitedScenes.TryGetValue(user?.Id ?? "", out var list) ? list : [])
                         .Concat(scene is not null ? [scene] : []))
            {
                if (!visited.Contains(s)) visited.Add(s);
            }

            // Where every live player stands, normalized to each room's size for the map.
            var party = new JsonArray();
            foreach (var sprite in hub.Services.Sprites.GetSpritePositions(session.Id))
            {
                var layout = !string.IsNullOrEmpty(sprite.Scene) ? hub.Services.Scenes.LoadSceneLayout(sprite.Scene) : null;
                if (layout is null) continue;
                party.Add(new JsonObject
                {
                    ["userId"] = sprite.UserId,
                    ["name"] = session.Characters.GetValueOrDefault(sprite.UserId)?.Name ?? "Player",
                    ["scene"] = sprite.Scene,
                    ["nx"] = sprite.X / layout.Size.Width,
                    ["ny"] = sprite.Y / layout.Size.Height,
                });
            }

            var response = new JsonObject();
            // Spread narratorState (clone: JsonNode refuses re-parenting)
            var narrator = hub.Engine.NarratorStateJson(session, c.Request.Query["revision"].ToString());
            foreach (var prop in narrator.AsObject())
            {
                response[prop.Key] = prop.Value?.DeepClone();
            }
            response["cellar"] = JsonSerializer.SerializeToNode(
                session.Flags.Where(f => f.StartsWith("cellar:")).ToList());
            response["npcTalks"] = JsonSerializer.SerializeToNode(hub.Engine.ActiveNpcTalks(session), JsonContract.Options);
            response["hidden"] = session.Hidden is not null;
            response["visited"] = JsonSerializer.SerializeToNode(visited);
            response["party"] = party;
            response["sprites"] = new JsonArray([.. hub.Services.Sprites
                .GetSpritePositions(session.Id, string.IsNullOrEmpty(scene) ? null : scene)
                .Select(sprite =>
                {
                    var sheet = session.Characters.GetValueOrDefault(sprite.UserId);
                    var node = JsonSerializer.SerializeToNode(sprite, JsonContract.Options)!.AsObject();
                    node["look"] = sheet is null ? null : new JsonObject
                    {
                        ["race"] = sheet.Race,
                        ["name"] = sheet.Name,
                        ["appearance"] = JsonSerializer.SerializeToNode(sheet.Appearance, JsonContract.Options),
                    };
                    return node;
                })]);
            response["scene"] = scene;
            response["combat"] = pub["combat"]?.DeepClone();
            response["slainSpots"] = pub["slainSpots"]?.DeepClone();
            response["quests"] = pub["quests"]?.DeepClone();
            response["character"] = JsonSerializer.SerializeToNode(
                user is not null ? session.Characters.GetValueOrDefault(user.Id) : session.Character, JsonContract.Options);
            return Results.Json(response);
        });

        // --- scene travel, rest, dice, equip ---
        app.MapPost("/api/session/{id}/scene", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var sceneId = (StringProp(body, "sceneId") ?? "").Trim();
            if (sceneId.Length == 0) return Error("sceneId required", 400);
            try
            {
                var session = await hub.Engine.SetScene(id, user?.Id, sceneId);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/rest", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            try
            {
                var body = await ReadBody(c);
                var kind = StringProp(body, "kind") == "long" ? "long" : "short";
                var session = await hub.Engine.RestCharacter(id, user?.Id, kind);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/roll", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is not null && !IsPlayer(existing, user?.Id))
                return Error("Not a player in this session", 403);
            var body = await ReadBody(c);
            var sides = (int)(NumberProp(body, "sides") ?? 20);
            var numDice = (int)(NumberProp(body, "numDice") ?? 1);
            var modifier = (int)(NumberProp(body, "modifier") ?? 0);
            try
            {
                var session = await hub.Engine.RollDiceAction(id, user?.Id, sides, numDice, modifier);
                return Results.Json(SessionJson(hub, session));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/equip", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null || !IsPlayer(session, user?.Id)) return Error("Not a player", 403);
            var body = await ReadBody(c);
            var slot = StringProp(body, "slot") ?? "";
            if (slot is not ("weapon" or "armor" or "shield"))
                return Error("slot must be weapon, armor or shield", 400);
            try
            {
                var item = StringProp(body, "item");
                var updated = await hub.Engine.EquipItem(session, user?.Id, slot, item);
                return Results.Json(SessionJson(hub, updated));
            }
            catch (Exception err)
            {
                return Error(err.Message.Length > 0 ? err.Message : "Equip failed", 400);
            }
        });
    }

    /// <summary>Read a JSON object body, or null when absent/not an object.</summary>
    internal static async Task<JsonObject?> TryReadObject(HttpContext c)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(c.Request.Body);
            return doc.RootElement.ValueKind == JsonValueKind.Object
                ? doc.RootElement.Clone().Deserialize<JsonObject>()
                : null;
        }
        catch
        {
            return null;
        }
    }
}