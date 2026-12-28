using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>index.ts: lobby listing/join-by-code and session lifecycle endpoints.</summary>
public static partial class WebApi
{
    private static void MapLobbyEndpoints(WebApplication app, ApiHub hub)
    {
        // --- open lobbies ---
        app.MapPost("/api/lobbies/join-by-code", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to join a lobby", 401);
            var body = await ReadBody(c);
            var code = (StringProp(body, "code") ?? "").Trim().ToUpperInvariant();
            if (code.Length == 0) return Error("code required", 400);
            var session = await hub.Engine.FindByShareCode(code);
            if (session is null) return Error("No lobby found with that code", 404);
            if (session.Status == "ended") return Error("Lobby has ended", 400);
            var characterId = StringProp(body, "characterId");
            var character = body["character"] is JsonObject ? CreateCharacterFromJson(body["character"]) : null;
            try
            {
                var joined = await hub.Engine.JoinLobby(session.Id, user.Id, character, characterId);
                hub.Presence.SetSession(user.Id, joined.Id);
                return Results.Json(SessionJson(hub, joined));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapGet("/api/lobbies", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            // Open lobbies are visible to everyone (that's the point of the lobby).
            // Ownership is enforced on invite/begin/end actions, not on viewing.
            var all = hub.Services.Saves.ListSessions();
            var lobbies = new JsonArray();
            foreach (var summary in all)
            {
                var session = hub.Services.Saves.LoadSession(summary.Id);
                if (session is null) continue;
                if (session.Status != "lobby") continue;
                if (session.Solo == true) continue;
                lobbies.Add(new JsonObject
                {
                    ["id"] = session.Id,
                    ["name"] = session.Name,
                    ["difficulty"] = session.Difficulty,
                    ["adventure"] = session.Adventure,
                    ["dmName"] = Prompts.GetDifficultyForAdventure(session.Adventure, session.Difficulty).DmName,
                    ["ownerId"] = session.OwnerId,
                    ["players"] = JsonSerializer.SerializeToNode(session.Players),
                    ["invited"] = JsonSerializer.SerializeToNode(session.Invited),
                    ["createdAt"] = session.CreatedAt,
                    ["shareCode"] = session.ShareCode,
                    ["characterName"] = session.Character?.Name,
                    ["isMine"] = session.OwnerId == user?.Id,
                    ["invitedToMe"] = user is not null && session.Invited.Contains(user.Id),
                    ["alreadyJoined"] = user is not null && session.Players.Contains(user.Id),
                });
            }
            return Results.Json(new JsonObject { ["lobbies"] = lobbies });
        });

        // --- session lifecycle ---
        app.MapPost("/api/session/start", async (HttpContext c) =>
        {
            try
            {
                var user = await OptionalUser(hub, c);
                var body = await ReadBody(c);
                if (StringProp(body, "resume") is { } resume && resume.Length > 0)
                {
                    var saved = await hub.Engine.LoadOrRemember(resume);
                    if (saved is null) return Error("Save not found", 404);
                    // Access control: owner or unowned
                    if (!string.IsNullOrEmpty(saved.OwnerId) && saved.OwnerId != user?.Id)
                        return Error("Not your save", 403);
                    hub.Engine.Remember(saved);
                    var resumed = SessionJson(hub, saved);
                    resumed["resumed"] = true;
                    return Results.Json(resumed);
                }

                Character? character = null;
                string? characterId = null;
                if (StringProp(body, "characterId") is { } cid && cid.Length > 0)
                {
                    characterId = cid;
                    // Load the owner's roster character — it travels with the player
                    if (user is not null) character = hub.Services.Saves.LoadRosterCharacter(user.Id, cid);
                }
                else if (body["character"] is JsonObject)
                {
                    character = CreateCharacterFromJson(body["character"]);
                }

                var difficulty = StringProp(body, "difficulty") ?? "neutral";
                var adventure = StringProp(body, "adventure") ?? "murder";
                var status = StringProp(body, "status") == "lobby" ? "lobby" : "playing";
                var session = await hub.Engine.StartSession(new SessionEngine.StartSessionOptions
                {
                    Difficulty = difficulty,
                    Adventure = adventure,
                    Name = StringProp(body, "name"),
                    OwnerId = user?.Id,
                    Character = character,
                    CharacterId = characterId,
                    Status = status,
                    Solo = body["solo"] is JsonValue sv && sv.TryGetValue(out bool sb) && sb,
                });
                if (user is not null) hub.Presence.SetSession(user.Id, session.Id);
                var json = SessionJson(hub, session);
                json["resumed"] = false;
                return Results.Json(json);
            }
            catch (Exception err)
            {
                return Error(err.Message, 500);
            }
        });

        app.MapPost("/api/session/{id}/begin", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!string.IsNullOrEmpty(session.OwnerId) && session.OwnerId != user?.Id) return Error("Not your save", 403);
            try
            {
                var started = await hub.Engine.BeginSession(session.Id);
                if (user is not null) hub.Presence.SetSession(user.Id, started.Id);
                return Results.Json(SessionJson(hub, started));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/ready", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to ready up", 401);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!session.Players.Contains(user.Id)) return Error("You have not joined this lobby", 403);
            try
            {
                var updated = await hub.Engine.ToggleReady(session.Id, user.Id);
                return Results.Json(SessionJson(hub, updated));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/join", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to join a lobby", 401);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (session.Status == "ended") return Error("Lobby has ended", 400);
            var body = await ReadBody(c);
            try
            {
                var character = body["character"] is JsonObject ? CreateCharacterFromJson(body["character"]) : null;
                var joined = await hub.Engine.JoinLobby(session.Id, user.Id, character, StringProp(body, "characterId"));
                hub.Presence.SetSession(user.Id, joined.Id);
                return Results.Json(SessionJson(hub, joined));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/invite", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to invite", 401);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!string.IsNullOrEmpty(session.OwnerId) && session.OwnerId != user.Id) return Error("Not your save", 403);
            var body = await ReadBody(c);
            var username = (StringProp(body, "username") ?? "").Trim();
            if (username.Length == 0) return Error("Username required", 400);
            var target = hub.Auth.FindUserByUsername(username);
            if (target is null) return Error("User not found", 404);
            if (target.Id == user.Id) return Error("Cannot invite yourself", 400);
            try
            {
                var invited = await hub.Engine.InviteToLobby(session.Id, target.Id);
                return Results.Json(SessionJson(hub, invited));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/session/{id}/end", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!string.IsNullOrEmpty(session.OwnerId) && session.OwnerId != user?.Id) return Error("Not your save", 403);
            try
            {
                var ended = await hub.Engine.EndLobby(session.Id);
                return Results.Json(SessionJson(hub, ended));
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapGet("/api/session/current", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            var current = hub.Services.Saves.LoadCurrentSession();
            var saved = current is not null ? await hub.Engine.LoadOrRemember(current.Id) : null;
            if (saved is null) return Error("No current session", 404);
            if (!string.IsNullOrEmpty(saved.OwnerId) && saved.OwnerId != user?.Id) return Error("Not your save", 403);
            hub.Engine.Remember(saved);
            var json = SessionJson(hub, saved);
            json["resumed"] = true;
            return Results.Json(json);
        });

        app.MapGet("/api/session/{id}", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!IsPlayer(session, user?.Id)) return Error("Not a player in this session", 403);
            return Results.Json(SessionJson(hub, session));
        });

        app.MapGet("/api/sessions", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            var sessions = hub.Services.Saves.ListSessions(user?.Id);
            var current = hub.Services.Saves.LoadCurrentSession();
            return Results.Json(new JsonObject
            {
                ["sessions"] = JsonSerializer.SerializeToNode(sessions, JsonContract.Options),
                ["currentId"] = current?.Id,
                ["user"] = user is null ? null : AuthStore.PublicUser(user),
            });
        });

        app.MapPost("/api/session/{id}/rename", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var existing = await hub.Engine.LoadOrRemember(id);
            if (existing is null) return Error("Session not found", 404);
            if (!string.IsNullOrEmpty(existing.OwnerId) && existing.OwnerId != user?.Id) return Error("Not your save", 403);
            var body = await ReadBody(c);
            var name = (StringProp(body, "name") ?? "").Trim();
            if (name.Length == 0) return Error("Name required", 400);
            existing.Name = name;
            hub.Engine.Remember(existing);
            await hub.Engine.PersistPublic(existing);
            return Results.Json(SessionJson(hub, existing));
        });

        app.MapDelete("/api/session/{id}", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is not null && !string.IsNullOrEmpty(session.OwnerId) && session.OwnerId != user?.Id)
                return Error("Not your save", 403);
            // Also check disk
            var saved = session ?? hub.Services.Saves.LoadSession(id);
            if (saved is null) return Error("Session not found", 404);
            if (!string.IsNullOrEmpty(saved.OwnerId) && saved.OwnerId != user?.Id) return Error("Not your save", 403);
            var ok = hub.Services.Saves.DeleteSession(id);
            return Results.Json(new JsonObject { ["ok"] = ok });
        });
    }
}