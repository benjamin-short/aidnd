using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>Port of src/server/sprites.ts: custom sprite catalog + routing.</summary>
public sealed class SpriteCatalog(AppConfig config)
{
    public static readonly string[] FrameKeys = ["idle", "walkA", "walkB", "sideIdle", "sideA", "sideB", "flex"];

    public sealed class CustomSprite
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string? Adventure { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public bool Playable { get; set; }
        public int Fps { get; set; }
        public Dictionary<string, string> Frames { get; set; } = new();
        public long? UpdatedAt { get; set; }
    }

    public sealed class SpriteRoutes
    {
        public Dictionary<string, string> Npcs { get; set; } = new();
        public Dictionary<string, string> Monsters { get; set; } = new();
        public Dictionary<string, string> Races { get; set; } = new();
    }

    private static readonly Regex DataUrlRe = new(@"^data:image/(png|webp|gif);base64,[A-Za-z0-9+/=]+$", RegexOptions.Compiled);
    private const int MaxFrameLen = 350_000;

    private string SpritesDir => Path.Combine(config.DataDir, "sprites");

    private string RoutesFile => Path.Combine(SpritesDir, "routes.json");

    public static string SlugifySpriteId(string s) =>
        Regex.Replace(Regex.Replace(s.ToLowerInvariant().Trim(), @"[^a-z0-9]+", "-"), @"^-+|-+$", "");

    private static int ClampInt(JsonNode? v, int min, int max, int fallback)
    {
        try
        {
            if (v is null) return fallback;
            var n = (int)Math.Round(v.GetValue<double>());
            return Math.Max(min, Math.Min(max, n));
        }
        catch
        {
            return fallback;
        }
    }

    public static CustomSprite? NormalizeCustomSprite(JsonNode? raw, string? forceId = null)
    {
        var obj = raw as JsonObject;
        var id = SlugifySpriteId(forceId ?? (obj?["id"]?.GetValue<string>() ?? obj?["name"]?.GetValue<string>() ?? ""));
        if (id.Length == 0 || id == "routes") return null;

        var rawFrames = obj?["frames"] as JsonObject ?? [];
        var frames = new Dictionary<string, string>();
        foreach (var key in FrameKeys)
        {
            if (rawFrames[key] is JsonValue { } val && val.TryGetValue(out string? s) &&
                s.Length <= MaxFrameLen && DataUrlRe.IsMatch(s))
            {
                frames[key] = s;
            }
        }

        var advRaw = obj?["adventure"] is JsonValue av && av.TryGetValue(out string? advStr) ? advStr : null;
        var adv = !string.IsNullOrWhiteSpace(advRaw) ? advRaw!.Trim() : "all";
        var nameRaw = obj?["name"] is JsonValue nv && nv.TryGetValue(out string? n) ? n : null;
        return new CustomSprite
        {
            Id = id,
            Name = (!string.IsNullOrWhiteSpace(nameRaw) ? nameRaw!.Trim() : null) ?? id,
            Adventure = adv,
            Width = ClampInt(obj?["width"], 8, 96, 32),
            Height = ClampInt(obj?["height"], 8, 96, 42),
            Playable = obj?["playable"] is JsonValue pv && pv.TryGetValue(out bool pb) && pb,
            Fps = ClampInt(obj?["fps"], 40, 500, 95),
            Frames = frames,
            UpdatedAt = obj?["updatedAt"] is JsonValue uv && uv.TryGetValue(out long ul) ? ul
                : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        };
    }

    private static Dictionary<string, string> NormalizeRouteMap(JsonNode? raw)
    {
        var outMap = new Dictionary<string, string>(StringComparer.Ordinal);
        if (raw is not JsonObject obj) return outMap;
        foreach (var (k, v) in obj)
        {
            var target = k.Trim();
            var spriteId = v is JsonValue sv && sv.TryGetValue(out string? s) ? SlugifySpriteId(s) : "";
            if (target.Length > 0 && spriteId.Length > 0) outMap[target] = spriteId;
        }
        return outMap;
    }

    public static SpriteRoutes NormalizeSpriteRoutes(JsonNode? raw)
    {
        var obj = raw as JsonObject;
        return new SpriteRoutes
        {
            Npcs = NormalizeRouteMap(obj?["npcs"]),
            Monsters = NormalizeRouteMap(obj?["monsters"]),
            Races = NormalizeRouteMap(obj?["races"]),
        };
    }

    private static JsonNode? ReadJson(string file)
    {
        try
        {
            return File.Exists(file) ? JsonNode.Parse(File.ReadAllText(file)) : null;
        }
        catch
        {
            return null;
        }
    }

    private static void WriteJson(string file, JsonNode data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllText(file, data.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
    }

    public (List<CustomSprite> Sprites, SpriteRoutes Routes) LoadCatalog()
    {
        var sprites = new List<CustomSprite>();
        try
        {
            foreach (var file in Directory.EnumerateFiles(SpritesDir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                if (!file.EndsWith(".json") || Path.GetFileName(file) == "routes.json") continue;
                var raw = ReadJson(file);
                if (raw is null) continue;
                var sprite = NormalizeCustomSprite(raw, Path.GetFileNameWithoutExtension(file));
                if (sprite is not null) sprites.Add(sprite);
            }
        }
        catch
        {
            // no sprites directory yet — return empty catalog
        }
        return (sprites, NormalizeSpriteRoutes(ReadJson(RoutesFile)));
    }

    public CustomSprite? SaveCustomSprite(JsonNode? input, string? forceId = null)
    {
        var obj = (input as JsonObject ?? []).DeepClone().AsObject();
        obj["updatedAt"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var sprite = NormalizeCustomSprite(obj, forceId);
        if (sprite is null) return null;
        WriteJson(Path.Combine(SpritesDir, $"{sprite.Id}.json"),
            JsonSerializer.SerializeToNode(sprite, JsonContract.Options)!.AsObject());
        return sprite;
    }

    public bool DeleteCustomSprite(string spriteId)
    {
        var id = SlugifySpriteId(spriteId);
        if (id.Length == 0 || id == "routes") return false;
        var file = Path.Combine(SpritesDir, $"{id}.json");
        try
        {
            File.Delete(file);
        }
        catch
        {
            return false;
        }
        // Clean up any routes referencing this sprite
        var (sprites, routes) = LoadCatalog();
        var changed = false;
        foreach (var bucket in new[] { routes.Npcs, routes.Monsters, routes.Races })
        {
            foreach (var key in bucket.Where(kv => kv.Value == id).Select(kv => kv.Key).ToList())
            {
                bucket.Remove(key);
                changed = true;
            }
        }
        if (changed) SaveSpriteRoutes(ToRoutesNode(routes));
        return true;
    }

    public SpriteRoutes SaveSpriteRoutes(JsonNode? input)
    {
        var routes = NormalizeSpriteRoutes(input);
        WriteJson(RoutesFile, ToRoutesNode(routes));
        return routes;
    }

    private static JsonObject ToRoutesNode(SpriteRoutes routes) => new()
    {
        ["npcs"] = JsonSerializer.SerializeToNode(routes.Npcs),
        ["monsters"] = JsonSerializer.SerializeToNode(routes.Monsters),
        ["races"] = JsonSerializer.SerializeToNode(routes.Races),
    };

    public sealed record SpriteTarget(string Id, string? Name, string? Location, string? Adventure);

    public SpriteTargets LoadTargets()
    {
        // Infer NPC adventure from explicit npc.adventure or the map containing npc.location
        var locationAdventure = new Dictionary<string, string>(StringComparer.Ordinal);
        try
        {
            var mapsDir = Path.Combine(config.DataDir, "maps");
            foreach (var file in Directory.EnumerateFiles(mapsDir))
            {
                if (!file.EndsWith(".json")) continue;
                var m = ReadJson(file) as JsonObject;
                var adv = m?["adventure"] is JsonValue av && av.TryGetValue(out string? advStr) && advStr.Length > 0
                    ? advStr
                    : m?["id"]?.GetValue<string>() == "aethrehaven" ? "murder" : null;
                if (adv is null) continue;
                foreach (var l in m?["locations"]?.AsArray() ?? [])
                {
                    if (l is JsonObject lo && lo["id"] is JsonValue lv && lv.TryGetValue(out string? lid))
                        locationAdventure[lid] = adv;
                }
            }
        }
        catch
        {
            // ignore
        }

        var npcs = new List<SpriteTarget> { new("dm", "DM / Narrator", null, "all") };
        try
        {
            var dir = Path.Combine(config.DataDir, "npcs");
            foreach (var file in Directory.EnumerateFiles(dir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                if (!file.EndsWith(".json")) continue;
                var raw = ReadJson(file) as JsonObject;
                if (raw is null) continue;
                var id = raw["id"] is JsonValue iv && iv.TryGetValue(out string? ivs) && ivs.Length > 0
                    ? ivs : Path.GetFileNameWithoutExtension(file);
                var name = raw["name"] is JsonValue nv && nv.TryGetValue(out string? nvs) && nvs.Length > 0 ? nvs : id;
                var location = raw["location"] is JsonValue lv2 && lv2.TryGetValue(out string? ls) && ls.Length > 0 ? ls : null;
                var adventure = raw["adventure"] is JsonValue xv && xv.TryGetValue(out string? xs) && xs.Length > 0
                    ? xs
                    : location is not null ? locationAdventure.GetValueOrDefault(location) : null;
                npcs.Add(new SpriteTarget(id, name, location, adventure));
            }
        }
        catch
        {
            // ignore
        }

        var monsters = new List<SpriteTarget>();
        try
        {
            var dir = Path.Combine(config.DataDir, "monsters");
            foreach (var file in Directory.EnumerateFiles(dir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                if (!file.EndsWith(".json")) continue;
                var raw = ReadJson(file) as JsonObject;
                if (raw is null) continue;
                var id = raw["id"] is JsonValue iv && iv.TryGetValue(out string? ivs) && ivs.Length > 0
                    ? ivs : Path.GetFileNameWithoutExtension(file);
                var name = raw["name"] is JsonValue nv && nv.TryGetValue(out string? nvs) && nvs.Length > 0 ? nvs : id;
                monsters.Add(new SpriteTarget(id, name, null, null));
            }
        }
        catch
        {
            // ignore
        }

        return new SpriteTargets(npcs, monsters, ["Human", "Elf", "Dwarf", "Orc", "Mystic", "Goblin", "Clockwork"]);
    }

    public sealed record SpriteTargets(List<SpriteTarget> Npcs, List<SpriteTarget> Monsters, string[] Races);

    /// <summary>Client-facing catalog payload: { sprites: [...], routes: {...} }.</summary>
    public JsonObject CatalogJson()
    {
        var (sprites, routes) = LoadCatalog();
        return new JsonObject
        {
            ["sprites"] = JsonSerializer.SerializeToNode(sprites, JsonContract.Options),
            ["routes"] = ToRoutesNode(routes),
        };
    }
}