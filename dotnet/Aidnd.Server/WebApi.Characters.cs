using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>index.ts: character, roster, export, presence, world and scene-layout endpoints.</summary>
public static partial class WebApi
{
    [GeneratedRegex("[^a-z0-9]+", RegexOptions.IgnoreCase)]
    private static partial Regex ExportSlugRe();

    private static AbilityScores? ParseStats(JsonObject? body)
    {
        if (body is null) return null;
        var stats = new AbilityScores();
        var any = false;
        foreach (var (key, target) in new (string, Action<int>)[]
                 {
                     ("str", v => stats.Str = v), ("dex", v => stats.Dex = v), ("con", v => stats.Con = v),
                     ("int", v => stats.Int = v), ("wis", v => stats.Wis = v), ("cha", v => stats.Cha = v),
                 })
        {
            if (body[key] is JsonValue v && v.TryGetValue(out int n)) { target(n); any = true; }
        }
        return any ? stats : null;
    }

    private static Appearance? ParseAppearance(JsonObject? body)
    {
        if (body is null) return null;
        string? Str(string key) => body[key] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
        return new Appearance
        {
            Gender = Str("gender"), Hair = Str("hair"), Headwear = Str("headwear"), Beard = Str("beard"),
            Tunic = Str("tunic"), Trim = Str("trim"), HairColor = Str("hairColor"), HatColor = Str("hatColor"),
            Skin = Str("skin"), SpriteId = Str("spriteId"),
        };
    }

    /// <summary>index.ts createCharacter({appearance, name, race, charClass, stats}) from a body node.</summary>
    private static Character CreateCharacterFromJson(JsonNode? node)
    {
        var obj = node as JsonObject;
        return CharacterFactory.CreateCharacter(
            StringProp(obj ?? [], "name") ?? "Wanderer",
            race: StringProp(obj ?? [], "race"),
            charClass: StringProp(obj ?? [], "class") ?? StringProp(obj ?? [], "charClass"),
            stats: ParseStats(obj?["stats"] as JsonObject),
            appearance: ParseAppearance(obj?["appearance"] as JsonObject));
    }

    private static void MapCharacterEndpoints(WebApplication app, ApiHub hub)
    {
        app.MapGet("/api/character", () => Results.Json(new JsonObject
        {
            ["character"] = JsonSerializer.SerializeToNode(hub.Engine.GetOrCreateHero(), JsonContract.Options),
        }));

        app.MapGet("/api/characters", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to view your roster", 401);
            var roster = hub.Services.Saves.ListRoster(user.Id);
            return Results.Json(new JsonObject
            {
                ["characters"] = JsonSerializer.SerializeToNode(roster, JsonContract.Options),
            });
        });

        app.MapPost("/api/character/create", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            var body = await ReadBody(c);
            try
            {
                var character = CharacterFactory.CreateCharacter(
                    StringProp(body, "name") ?? "Wanderer",
                    race: StringProp(body, "race"),
                    charClass: StringProp(body, "class") ?? StringProp(body, "charClass"),
                    stats: ParseStats(body["stats"] as JsonObject),
                    appearance: ParseAppearance(body["appearance"] as JsonObject));
                // Save to the user's roster — the character travels with them
                if (user is not null)
                {
                    var saved = hub.Services.Saves.SaveCharacterToRoster(user.Id, character, user.Username);
                    return Results.Json(new JsonObject
                    {
                        ["character"] = JsonSerializer.SerializeToNode(saved, JsonContract.Options),
                    });
                }
                return Results.Json(new JsonObject
                {
                    ["character"] = JsonSerializer.SerializeToNode(character, JsonContract.Options),
                });
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapGet("/api/characters/{id}", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to view your roster", 401);
            var character = hub.Services.Saves.LoadRosterCharacter(user.Id, id);
            if (character is null) return Error("Character not found", 404);
            return Results.Json(new JsonObject
            {
                ["character"] = JsonSerializer.SerializeToNode(character, JsonContract.Options),
            });
        });

        // --- case export ---
        app.MapGet("/api/session/{id}/export", async (HttpContext c, string id) =>
        {
            var user = await OptionalUser(hub, c);
            var session = await hub.Engine.LoadOrRemember(id);
            if (session is null) return Error("Session not found", 404);
            if (!IsPlayer(session, user?.Id)) return Error("Not a player in this session", 403);

            var mystery = hub.Services.Data.LoadMystery("marsa-vanily");
            var known = session.Flags.Where(f => f.StartsWith("clue:")).Select(f => f[5..]).ToList();
            var lines = new List<string>
            {
                $"# {session.Name} — Case Export",
                "",
                $"Scene: {session.Scene ?? "unknown"}",
                $"Adventure: {session.Adventure} · Difficulty: {session.Difficulty}",
                "",
                "## Characters",
            };
            lines.AddRange(session.Characters.Values.Select(ch =>
                $"- {ch.Name} ({ch.Race} {ch.CharClass}) — HP {ch.Hp}/{ch.MaxHp}, AC {ch.Ac}"));
            lines.Add("");
            lines.Add("## Mystery");
            lines.Add(mystery is not null ? $"{mystery.Title} — {mystery.Status}" : "(no mystery)");
            lines.Add($"Clues found: {known.Count}/{mystery?.Clues.Count ?? 0}");
            if (mystery is not null)
            {
                lines.AddRange(mystery.Clues.Where(cl => known.Contains(cl.Id))
                    .Select(cl => $"- {cl.Name}: {cl.Description}"));
            }
            lines.Add("");
            lines.Add("## Messages");
            lines.AddRange(session.UiMessages.TakeLast(30)
                .Select(m => $"{(m.Role == "user" ? m.Username ?? "You" : "Duke")}: {m.Content}"));
            lines.Add("");
            lines.Add("## Dice history");
            lines.AddRange((session.DiceHistory ?? []).TakeLast(20)
                .Select(r => $"{r.Label} = {r.Total} ({string.Join(", ", r.Rolls)})"));

            var filename = ExportSlugRe().Replace(session.Name, "-").ToLowerInvariant() + "-export.txt";
            c.Response.Headers["Content-Disposition"] = $"attachment; filename=\"{filename}\"";
            return Results.Text(string.Join("\n", lines), "text/plain; charset=utf-8");
        });

        // --- presence ---
        app.MapPost("/api/presence", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is null) return Error("Sign in to appear online", 401);
            var body = await ReadBody(c);
            hub.Presence.Heartbeat(user, StringProp(body, "sessionId"));
            return Results.Json(new JsonObject { ["ok"] = true, ["user"] = AuthStore.PublicUser(user) });
        });

        app.MapGet("/api/presence", () => Results.Json(new JsonObject
        {
            ["online"] = JsonSerializer.SerializeToNode(hub.Presence.GetOnline().Select(e => new JsonObject
            {
                ["userId"] = e.UserId,
                ["username"] = e.Username,
                ["sessionId"] = e.SessionId,
                ["lastSeen"] = e.LastSeen,
            }), JsonContract.Options),
        }));

        // --- world / maps ---
        app.MapGet("/api/world", () =>
        {
            var world = hub.Services.Data.LoadWorld();
            return Results.Json(JsonSerializer.SerializeToNode(WorldProjections.PublicWorld(world), JsonContract.Options));
        });

        app.MapGet("/api/world/{mapId}", (string mapId) =>
        {
            var world = hub.Services.Data.LoadWorld();
            var pub = WorldProjections.PublicWorld(world);
            var map = pub.Maps.Find(m => m.Id == mapId);
            if (map is null) return Error("Map not found", 404);
            var hubLoc = map.Locations.Find(l => l.Id == map.Hub);
            return Results.Json(new JsonObject
            {
                ["map"] = JsonSerializer.SerializeToNode(map, JsonContract.Options),
                ["hub"] = hubLoc is null ? null : JsonSerializer.SerializeToNode(hubLoc, JsonContract.Options),
                ["npcs"] = JsonSerializer.SerializeToNode(pub.Npcs
                    .Where(n => n.Location == map.Hub || map.Locations.Any(l => l.Id == n.Location)), JsonContract.Options),
                ["items"] = JsonSerializer.SerializeToNode(pub.Items
                    .Where(i => map.Locations.Any(l => l.Id == i.Location)), JsonContract.Options),
            });
        });

        // --- scene layouts (walkable playfields) ---
        app.MapGet("/api/scenes/layouts", () =>
        {
            var dir = Path.Combine(hub.Services.Config.DataDir, "scenes");
            var layouts = new JsonObject();
            try
            {
                foreach (var file in Directory.EnumerateFiles(dir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
                {
                    if (!file.EndsWith(".json")) continue;
                    var layoutId = Path.GetFileNameWithoutExtension(file);
                    var layout = hub.Services.Scenes.LoadSceneLayout(layoutId);
                    if (layout is not null)
                        layouts[layoutId] = JsonSerializer.SerializeToNode(SceneLayoutProjections.PublicSceneLayout(layout), JsonContract.Options);
                }
            }
            catch
            {
                // ignore missing scenes dir
            }
            return Results.Json(new JsonObject { ["layouts"] = layouts });
        });

        app.MapGet("/api/scenes/{locationId}/layout", (string locationId) =>
        {
            var layout = hub.Services.Scenes.LoadSceneLayout(locationId);
            if (layout is null) return Error("No layout for this location", 404);
            return Results.Json(new JsonObject
            {
                ["layout"] = JsonSerializer.SerializeToNode(SceneLayoutProjections.PublicSceneLayout(layout), JsonContract.Options),
            });
        });
    }
}