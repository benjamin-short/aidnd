using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Aidnd.Core;
using static Aidnd.Server.WebApi;

namespace Aidnd.Server;

/// <summary>Port of src/server/admin.ts: the map builder / library admin surface.</summary>
public static partial class WebApiAdmin
{
    [GeneratedRegex("[^a-z0-9]+")]
    private static partial Regex SlugRe();

    private static string Slug(string s) =>
        Regex.Replace(SlugRe().Replace(s.ToLowerInvariant().Trim(), "-"), @"^-+|-+$", "");

    private static string AsString(JsonNode? v) =>
        v is JsonValue sv && sv.TryGetValue(out string? s) ? s : "";

    private static List<string> AsStringArray(JsonNode? v) =>
        [.. (v as JsonArray)?.OfType<JsonValue>().Select(t => t.GetValue<string>()).Where(s => s.Trim().Length > 0) ?? []];

    private static double AsNumber(JsonNode? v, double fallback)
    {
        try
        {
            return v is null ? fallback : v.GetValue<double>();
        }
        catch
        {
            return fallback;
        }
    }

    private static (AuthStore.User? User, IResult? Error) RequireAdmin(ApiHub hub, HttpContext c)
    {
        // requireAdmin is async in TS (token lookup); the C# store is sync-fast enough here.
        var user = hub.Auth.AuthenticateToken(BearerToken(c)).GetAwaiter().GetResult();
        if (user is null) return (null, Error("Sign in to use the map builder.", 401));
        if (!user.Admin) return (null, Error("Admin access required.", 403));
        return (user, null);
    }

    /// <summary>Every location id across every map — exits must point at one of these.</summary>
    private static HashSet<string> KnownLocationIds(AppConfig config)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var file in Directory.EnumerateFiles(Path.Combine(config.DataDir, "maps")))
            {
                if (!file.EndsWith(".json")) continue;
                var map = JsonNode.Parse(File.ReadAllText(file));
                foreach (var l in map?["locations"]?.AsArray() ?? [])
                {
                    if (l is JsonObject lo && lo["id"] is JsonValue lv && lv.TryGetValue(out string? lid)) ids.Add(lid);
                }
            }
        }
        catch
        {
            // no maps dir — exits will be rejected, which is the safe outcome
        }
        return ids;
    }

    private static List<JsonObject> NormalizeLocations(JsonNode? v)
    {
        var outList = new List<JsonObject>();
        foreach (var loc in (v as JsonArray ?? []).OfType<JsonObject>())
        {
            var id = Slug(AsString(loc["id"]) is { } s1 && s1.Length > 0 ? s1 : Slug(AsString(loc["name"]))) is { } s2 && s2.Length > 0 ? s2 : "location";
            var node = new JsonObject
            {
                ["id"] = id,
                ["name"] = AsString(loc["name"]) is { } n && n.Length > 0 ? n : "Location",
                ["type"] = AsString(loc["type"]) is { } t && t.Length > 0 ? t : "room",
                ["hub"] = loc["hub"] is JsonValue hv && hv.TryGetValue(out bool hb) && hb,
                ["x"] = AsNumber(loc["x"], 0.5),
                ["y"] = AsNumber(loc["y"], 0.5),
            };
            // Map-display hints: room footprint (fractions of the map) and stacking.
            if (loc["w"] is JsonValue wv && wv.TryGetValue(out double w) && !double.IsNaN(w)) node["w"] = w;
            if (loc["h"] is JsonValue hv2 && hv2.TryGetValue(out double h) && !double.IsNaN(h)) node["h"] = h;
            if (AsString(loc["stackWith"]) is { Length: > 0 } sw) node["stackWith"] = sw;
            if (loc["level"] is JsonValue lv && lv.TryGetValue(out int lvl)) node["level"] = lvl;
            node["description"] = AsString(loc["description"]);
            if (AsString(loc["notes"]) is { Length: > 0 } notes) node["notes"] = notes;
            node["links"] = new JsonArray([.. AsStringArray(loc["links"])]);
            outList.Add(node);
        }
        return outList;
    }

    private static List<JsonObject> NormalizeScenes(JsonNode? v)
    {
        var outList = new List<JsonObject>();
        foreach (var sc in (v as JsonArray ?? []).OfType<JsonObject>())
        {
            var id = Slug(AsString(sc["id"])) is { } s1 && s1.Length > 0 ? s1
                : Slug(AsString(sc["name"])) is { } s2 && s2.Length > 0 ? s2 : "scene";
            outList.Add(new JsonObject
            {
                ["id"] = id,
                ["location"] = AsString(sc["location"]),
                ["name"] = AsString(sc["name"]) is { } n && n.Length > 0 ? n : "Scene",
                ["type"] = AsString(sc["type"]) is { } t && t.Length > 0 ? t : "scene",
                ["description"] = AsString(sc["description"]),
                ["importance"] = AsString(sc["importance"]),
                ["order"] = AsNumber(sc["order"], 0),
            });
        }
        return outList;
    }

    private static JsonObject? NormalizeNpc(JsonNode? v)
    {
        var n = v as JsonObject;
        if (n is null) return null;
        var id = Slug(AsString(n["id"]) is { } s1 && s1.Length > 0 ? s1 : Slug(AsString(n["name"])));
        if (id.Length == 0) return null;
        var node = new JsonObject
        {
            ["id"] = id,
            ["name"] = AsString(n["name"]) is { } nm && nm.Length > 0 ? nm : "NPC",
            ["type"] = AsString(n["type"]) is { } t && t.Length > 0 ? t : "npc",
            ["location"] = AsString(n["location"]),
            ["description"] = AsString(n["description"]),
            ["knows"] = new JsonArray([.. AsStringArray(n["knows"])]),
            ["doesNotKnow"] = new JsonArray([.. AsStringArray(n["doesNotKnow"])]),
        };
        if (AsString(n["adventure"]) is { Length: > 0 } adv) node["adventure"] = adv;
        if (AsString(n["disposition"]) is { Length: > 0 } disp) node["disposition"] = disp;
        if (AsString(n["notes"]) is { Length: > 0 } notes) node["notes"] = notes;
        return node;
    }

    private static JsonNode? ReadJsonFile(string filePath)
    {
        try
        {
            return File.Exists(filePath) ? JsonNode.Parse(File.ReadAllText(filePath)) : null;
        }
        catch
        {
            return null;
        }
    }

    private static void WriteJsonFile(string filePath, JsonNode data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(filePath)!);
        File.WriteAllText(filePath, data.ToJsonString(new JsonSerializerOptions(JsonContract.Options) { WriteIndented = true }));
    }

    public static void MapAdminEndpoints(this WebApplication app, ApiHub hub)
    {
        var config = hub.Services.Config;
        var mapsDir = Path.Combine(config.DataDir, "maps");
        var npcsDir = Path.Combine(config.DataDir, "npcs");
        var scenesDir = Path.Combine(config.DataDir, "scenes");

        app.MapGet("/api/admin/world", (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var world = hub.Services.Data.LoadWorld();
            foreach (var m in world.Maps)
            {
                SceneDoors.SyncMapDoors(config, hub.Services.Scenes, m.Locations);
            }
            return Results.Json(JsonSerializer.SerializeToNode(world, JsonContract.Options));
        });

        app.MapPost("/api/admin/maps", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var id = Slug(AsString(body["id"]) is { } s && s.Length > 0 ? s : AsString(body["name"]));
            if (id.Length == 0) return Error("Map id or name required.", 400);
            var filePath = Path.Combine(mapsDir, $"{id}.json");
            if (ReadJsonFile(filePath) is not null) return Error("A map with that id already exists.", 409);
            var map = new JsonObject
            {
                ["id"] = id,
                ["name"] = AsString(body["name"]) is { } n && n.Length > 0 ? n : id,
                ["type"] = AsString(body["type"]) is { } t && t.Length > 0 ? t : "city",
                ["description"] = AsString(body["description"]),
                ["hub"] = null,
                ["locations"] = new JsonArray(),
                ["scenes"] = new JsonArray(),
            };
            if (AsString(body["adventure"]) is { Length: > 0 } adv) map["adventure"] = adv;
            WriteJsonFile(filePath, map);
            return Results.Json(new JsonObject { ["ok"] = true, ["map"] = map.DeepClone() });
        });

        app.MapDelete("/api/admin/maps/{mapId}", (HttpContext c, string mapId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(mapId);
            var filePath = Path.Combine(mapsDir, $"{id}.json");
            if (ReadJsonFile(filePath) is null) return Error("Map not found.", 404);
            File.Delete(filePath);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        app.MapPut("/api/admin/maps/{mapId}", async (HttpContext c, string mapId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(mapId);
            var filePath = Path.Combine(mapsDir, $"{id}.json");
            var existing = ReadJsonFile(filePath) as JsonObject;
            if (existing is null) return Error("Map not found.", 404);
            var body = await ReadBody(c);

            var locations = NormalizeLocations(body["locations"]);
            var scenes = NormalizeScenes(body["scenes"]);

            var locationIds = locations.Select(l => l["id"]!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
            foreach (var l in locations)
            {
                foreach (var link in AsStringArray(l["links"]))
                {
                    if (!locationIds.Contains(link))
                        return Error($"Location \"{l["name"]}\" links to unknown location \"{link}\".", 400);
                }
            }
            foreach (var s in scenes)
            {
                if (!locationIds.Contains(AsString(s["location"])))
                    return Error($"Scene \"{s["name"]}\" references unknown location \"{AsString(s["location"])}\".", 400);
            }

            var hubId = AsString(body["hub"]) is { Length: > 0 } h ? h : AsString(existing["hub"]) is { Length: > 0 } eh ? eh : null;
            if (hubId is not null && !locationIds.Contains(hubId))
                return Error($"Hub \"{hubId}\" is not a location on this map.", 400);

            var adventure = AsString(body["adventure"]) is { Length: > 0 } a ? a : AsString(existing["adventure"]) is { Length: > 0 } ea ? ea : null;
            var map = new JsonObject
            {
                ["id"] = id,
                ["name"] = AsString(body["name"]) is { } bn && bn.Length > 0 ? bn : AsString(existing["name"]) is { } en && en.Length > 0 ? en : id,
                ["type"] = AsString(body["type"]) is { } bt && bt.Length > 0 ? bt : AsString(existing["type"]) is { } et && et.Length > 0 ? et : "city",
                ["description"] = AsString(body["description"]),
                ["hub"] = hubId,
                ["locations"] = new JsonArray([.. locations]),
                ["scenes"] = new JsonArray([.. scenes]),
            };
            if (adventure is not null) map["adventure"] = adventure;
            // Carry any unknown existing fields through (TS spreads ...existing)
            foreach (var (key, value) in existing)
            {
                if (!map.ContainsKey(key) && key is not ("locations" or "scenes" or "hub")) map[key] = value?.DeepClone();
            }
            // Ensure hub flag consistency
            foreach (var l in locations) l["hub"] = hubId is not null && l["id"]!.GetValue<string>() == hubId;
            WriteJsonFile(filePath, map);
            SceneDoors.SyncMapDoors(config, hub.Services.Scenes,
                [.. locations.Select(l => JsonToLocation(l))]);
            return Results.Json(new JsonObject { ["ok"] = true, ["map"] = map.DeepClone() });
        });

        app.MapPost("/api/admin/npcs", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var npc = NormalizeNpc(body);
            if (npc is null) return Error("NPC id or name required.", 400);
            var filePath = Path.Combine(npcsDir, $"{npc["id"]!.GetValue<string>()}.json");
            if (ReadJsonFile(filePath) is not null) return Error("An NPC with that id already exists.", 409);
            WriteJsonFile(filePath, npc);
            return Results.Json(new JsonObject { ["ok"] = true, ["npc"] = npc.DeepClone() });
        });

        app.MapPut("/api/admin/npcs/{npcId}", async (HttpContext c, string npcId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(npcId);
            var filePath = Path.Combine(npcsDir, $"{id}.json");
            var existing = ReadJsonFile(filePath) as JsonObject;
            if (existing is null) return Error("NPC not found.", 404);
            var body = await ReadBody(c);
            // normalizeNpc({ ...existing, ...body, id })
            var merged = existing.DeepClone().AsObject();
            foreach (var (key, value) in body) merged[key] = value?.DeepClone();
            merged["id"] = id;
            var npc = NormalizeNpc(merged);
            if (npc is null) return Error("NPC invalid.", 400);
            WriteJsonFile(filePath, npc);
            return Results.Json(new JsonObject { ["ok"] = true, ["npc"] = npc.DeepClone() });
        });

        app.MapDelete("/api/admin/npcs/{npcId}", (HttpContext c, string npcId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(npcId);
            var filePath = Path.Combine(npcsDir, $"{id}.json");
            if (ReadJsonFile(filePath) is null) return Error("NPC not found.", 404);
            File.Delete(filePath);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- scene playfields (walls, props, hotspots, exits, lighting) ---
        app.MapGet("/api/admin/scenes/{sceneId}", (HttpContext c, string sceneId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(sceneId);
            var filePath = Path.Combine(scenesDir, $"{id}.json");
            var raw = ReadJsonFile(filePath);
            var world = hub.Services.Data.LoadWorld();
            var map = world.Maps.Find(m => m.Locations.Any(l => l.Id == id));
            var loc = map?.Locations.Find(l => l.Id == id);
            if (map is not null && loc is not null)
            {
                var parsed = raw is not null ? SceneStore.ParseLayoutFromNode(raw, id) : null;
                var layout = parsed ?? SceneDoors.CreateDefaultSceneLayout(id, loc.Name);
                var (synced, changed) = SceneDoors.EnsureExitsForLocation(layout, loc, map.Locations);
                if (raw is null || changed)
                {
                    WriteJsonFile(filePath, JsonSerializer.SerializeToNode(synced, JsonContract.Options)!.AsObject());
                    hub.Services.Scenes.ClearCache();
                    raw = JsonSerializer.SerializeToNode(synced, JsonContract.Options);
                }
            }
            return Results.Json(new JsonObject { ["layout"] = raw });
        });

        app.MapPut("/api/admin/scenes/{sceneId}", async (HttpContext c, string sceneId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(sceneId);
            var body = await TryReadObject(c);
            var layout = body is not null ? SceneStore.ParseLayoutFromNode(body, id) : null;
            if (layout is null) return Error("Scene layout is missing an id or is not valid JSON.", 400);
            var locations = KnownLocationIds(config);
            foreach (var exit in layout.Exits)
            {
                if (!locations.Contains(exit.To))
                    return Error($"Exit \"{exit.Id}\" leads to unknown location \"{exit.To}\".", 400);
            }
            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in layout.Props.Cast<object>().Concat(layout.Hotspots.Cast<object>()))
            {
                var itemId = item switch
                {
                    SceneProp p => p.Id,
                    SceneHotspot h => h.Id,
                    _ => "",
                };
                if (!ids.Add(itemId)) return Error($"Duplicate id \"{itemId}\" in the scene.", 400);
            }
            WriteJsonFile(Path.Combine(scenesDir, $"{id}.json"),
                JsonSerializer.SerializeToNode(layout, JsonContract.Options)!.AsObject());
            hub.Services.Scenes.ClearCache();
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["layout"] = JsonSerializer.SerializeToNode(layout, JsonContract.Options),
            });
        });

        app.MapDelete("/api/admin/scenes/{sceneId}", (HttpContext c, string sceneId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = Slug(sceneId);
            var filePath = Path.Combine(scenesDir, $"{id}.json");
            if (ReadJsonFile(filePath) is null) return Error("Playfield not found.", 404);
            File.Delete(filePath);
            hub.Services.Scenes.ClearCache();
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- custom sprites & routing ---
        app.MapGet("/api/admin/sprites", (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var catalog = hub.Sprites.CatalogJson();
            var targets = hub.Sprites.LoadTargets();
            catalog["targets"] = new JsonObject
            {
                ["npcs"] = JsonSerializer.SerializeToNode(targets.Npcs.Select(t =>
                {
                    var node = new JsonObject { ["id"] = t.Id, ["name"] = t.Name };
                    if (t.Location is not null) node["location"] = t.Location;
                    if (t.Adventure is not null) node["adventure"] = t.Adventure;
                    return node;
                }), JsonContract.Options),
                ["monsters"] = JsonSerializer.SerializeToNode(targets.Monsters.Select(t => new JsonObject
                {
                    ["id"] = t.Id, ["name"] = t.Name,
                }), JsonContract.Options),
                ["races"] = new JsonArray([.. targets.Races]),
            };
            return Results.Json(catalog);
        });

        app.MapPost("/api/admin/sprites", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var id = SpriteCatalog.SlugifySpriteId(AsString(body["id"]) is { } s && s.Length > 0 ? s : AsString(body["name"]));
            if (id.Length == 0 || id == "routes") return Error("Sprite id or name required.", 400);
            var (sprites, _) = hub.Sprites.LoadCatalog();
            if (sprites.Any(s => s.Id == id)) return Error("A sprite with that id already exists.", 409);
            var sprite = hub.Sprites.SaveCustomSprite(body, id);
            if (sprite is null) return Error("Invalid sprite payload.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["sprite"] = JsonSerializer.SerializeToNode(sprite, JsonContract.Options),
            });
        });

        app.MapPut("/api/admin/sprites/routes", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var routes = hub.Sprites.SaveSpriteRoutes(body);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["routes"] = new JsonObject
                {
                    ["npcs"] = JsonSerializer.SerializeToNode(routes.Npcs),
                    ["monsters"] = JsonSerializer.SerializeToNode(routes.Monsters),
                    ["races"] = JsonSerializer.SerializeToNode(routes.Races),
                },
            });
        });

        app.MapPut("/api/admin/sprites/{spriteId}", async (HttpContext c, string spriteId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var id = SpriteCatalog.SlugifySpriteId(spriteId);
            var body = await ReadBody(c);
            var sprite = hub.Sprites.SaveCustomSprite(body, id);
            if (sprite is null) return Error("Invalid sprite payload.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["sprite"] = JsonSerializer.SerializeToNode(sprite, JsonContract.Options),
            });
        });

        app.MapDelete("/api/admin/sprites/{spriteId}", (HttpContext c, string spriteId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var ok = hub.Sprites.DeleteCustomSprite(spriteId);
            if (!ok) return Error("Sprite not found.", 404);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- monster library ---
        var libraries = new Libraries(config, hub.Services.Data, hub.Services.Scenes);

        app.MapGet("/api/admin/monsters", (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            return Results.Json(new JsonObject
            {
                ["monsters"] = JsonSerializer.SerializeToNode(libraries.ListMonsters().Select(m => new JsonObject
                {
                    ["id"] = m.Id, ["name"] = m.Name, ["hp"] = m.Hp, ["ac"] = m.Ac,
                    ["attackBonus"] = m.AttackBonus,
                    ["damageDice"] = new JsonArray(m.DamageDice.Num, m.DamageDice.Sides),
                    ["dexMod"] = m.DexMod, ["xp"] = m.Xp,
                    ["damageType"] = m.DamageType, ["notes"] = m.Notes,
                }), JsonContract.Options),
            });
        });

        app.MapPost("/api/admin/monsters", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var id = SpriteCatalog.SlugifySpriteId(AsString(body["id"]) is { } s && s.Length > 0 ? s : AsString(body["name"]));
            if (id.Length == 0) return Error("Monster name required.", 400);
            if (libraries.ListMonsters().Any(m => m.Id == id)) return Error("A monster with that id already exists.", 409);
            var monster = libraries.SaveMonster(body, id);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["monster"] = monster is null ? null : JsonSerializer.SerializeToNode(monster, JsonContract.Options),
            });
        });

        app.MapPut("/api/admin/monsters/{monsterId}", async (HttpContext c, string monsterId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var monster = libraries.SaveMonster(body, monsterId);
            if (monster is null) return Error("Invalid monster.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["monster"] = JsonSerializer.SerializeToNode(monster, JsonContract.Options),
            });
        });

        app.MapDelete("/api/admin/monsters/{monsterId}", (HttpContext c, string monsterId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var ok = libraries.DeleteMonster(monsterId);
            if (!ok) return Error("Monster not found.", 404);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- clue library (lives inside mystery files) ---
        app.MapGet("/api/admin/clues", (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            return Results.Json(new JsonObject
            {
                ["clues"] = JsonSerializer.SerializeToNode(libraries.ListClues().Select(cl => new JsonObject
                {
                    ["id"] = cl.Id, ["name"] = cl.Name, ["description"] = cl.Description,
                    ["location"] = cl.Location, ["tags"] = new JsonArray([.. cl.Tags]),
                    ["mysteryId"] = cl.MysteryId, ["mysteryTitle"] = cl.MysteryTitle,
                }), JsonContract.Options),
                ["mysteries"] = JsonSerializer.SerializeToNode(libraries.ListMysteriesForAdmin()
                    .Select(m => new JsonObject { ["id"] = m.Id, ["title"] = m.Title }), JsonContract.Options),
            });
        });

        app.MapPost("/api/admin/clues", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var mysteryId = AsString(body["mysteryId"]);
            var clue = libraries.SaveClue(mysteryId, AsString(body["id"]) is { } s && s.Length > 0 ? s : AsString(body["name"]), body);
            if (clue is null) return Error("Mystery or clue id required.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["clue"] = JsonSerializer.SerializeToNode(clue, JsonContract.Options),
            });
        });

        app.MapPut("/api/admin/clues/{clueId}", async (HttpContext c, string clueId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var clue = libraries.SaveClue(AsString(body["mysteryId"]), clueId, body);
            if (clue is null) return Error("Mystery or clue invalid.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["clue"] = JsonSerializer.SerializeToNode(clue, JsonContract.Options),
            });
        });

        app.MapDelete("/api/admin/clues/{clueId}", (HttpContext c, string clueId) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var mysteryId = c.Request.Query["mystery"].ToString();
            var ok = libraries.DeleteClue(mysteryId, clueId);
            if (!ok) return Error("Clue not found.", 404);
            return Results.Json(new JsonObject { ["ok"] = true });
        });

        // --- placement: place library entries directly into a room's playfield ---
        app.MapPost("/api/admin/placement", async (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var body = await ReadBody(c);
            var input = new Libraries.PlacementInput
            {
                RoomId = AsString(body["roomId"]),
                Kind = AsString(body["kind"]),
                RefId = AsString(body["refId"]),
                Label = AsString(body["label"]) is { Length: > 0 } l ? l : null,
                Prompt = AsString(body["prompt"]) is { Length: > 0 } p ? p : null,
                X = body["x"] is JsonValue xv && xv.TryGetValue(out double xd) && !double.IsNaN(xd) ? xd : null,
                Y = body["y"] is JsonValue yv && yv.TryGetValue(out double yd) && !double.IsNaN(yd) ? yd : null,
            };
            var result = libraries.PlaceHotspot(input);
            if (result is null) return Error("Unknown room, kind, or ref id.", 400);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["layout"] = JsonSerializer.SerializeToNode(result.Value.Layout, JsonContract.Options),
                ["hotspot"] = JsonSerializer.SerializeToNode(result.Value.Hotspot, JsonContract.Options),
            });
        });

        app.MapDelete("/api/admin/placement", (HttpContext c) =>
        {
            var (_, error) = RequireAdmin(hub, c);
            if (error is not null) return error;
            var roomId = c.Request.Query["room"].ToString();
            var hotspotId = c.Request.Query["hotspot"].ToString();
            var layout = libraries.RemoveHotspot(roomId, hotspotId);
            if (layout is null) return Error("Playfield not found.", 404);
            return Results.Json(new JsonObject
            {
                ["ok"] = true,
                ["layout"] = JsonSerializer.SerializeToNode(layout, JsonContract.Options),
            });
        });
    }

    /// <summary>Normalized location JSON → WorldLocation for the door sync.</summary>
    private static WorldLocation JsonToLocation(JsonObject l) => new()
    {
        Id = l["id"]!.GetValue<string>(),
        Name = l["name"]!.GetValue<string>(),
        Type = l["type"]?.GetValue<string>() ?? "room",
        Hub = l["hub"] is JsonValue hv && hv.TryGetValue(out bool hb) && hb,
        X = l["x"]?.GetValue<double>() ?? 0.5,
        Y = l["y"]?.GetValue<double>() ?? 0.5,
        Level = l["level"] is JsonValue lv && lv.TryGetValue(out int lvl) ? lvl : null,
        StackWith = l["stackWith"]?.GetValue<string>(),
        Links = [.. AsStringArray(l["links"])],
    };
}