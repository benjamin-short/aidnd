using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of src/server/sceneLayout.ts loaders: parseLayout over raw JSON with
/// the same defaults and whitelists, plus the mtime cache so layout edits in
/// the editor show up without a restart.
/// </summary>
public sealed class SceneStore(AppConfig config)
{
    private sealed record CacheEntry(SceneLayout? Layout, long MtimeTicks);

    private readonly Dictionary<string, CacheEntry> _cache = new(StringComparer.Ordinal);

    /// <summary>Test/admin helper: drop the cache (layouts are re-read on next request).</summary>
    public void ClearCache() => _cache.Clear();

    public SceneLayout? LoadSceneLayout(string locationId)
    {
        var file = Path.Combine(config.DataDir, "scenes", $"{locationId}.json");
        var mtime = File.Exists(file) ? new FileInfo(file).LastWriteTimeUtc.Ticks : -1;
        if (_cache.TryGetValue(locationId, out var cached) && cached.MtimeTicks == mtime) return cached.Layout;

        SceneLayout? layout = null;
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(file));
            layout = ParseLayout(doc.RootElement);
            // The layout id must match the location it is keyed by — the file
            // name wins if they disagree, so a stray id cannot confuse lookups.
            if (layout is not null && layout.Id != locationId) layout.Id = locationId;
        }
        catch
        {
            layout = null;
        }
        _cache[locationId] = new CacheEntry(layout, mtime);
        return layout;
    }

    /// <summary>Admin routes: parseLayout({ ...raw, id }) — force the id, then parse.</summary>
    public static SceneLayout? ParseLayoutFromNode(System.Text.Json.Nodes.JsonNode? raw, string forceId)
    {
        if (raw is not System.Text.Json.Nodes.JsonObject obj) return null;
        obj["id"] = forceId;
        return ParseLayout(JsonSerializer.SerializeToElement(obj.DeepClone()));
    }

    public static SceneLayout? ParseLayout(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object) return null;
        var id = Str(raw, "id");
        if (string.IsNullOrEmpty(id)) return null;
        var layout = new SceneLayout
        {
            Id = id,
            Name = Str(raw, "name") ?? id,
        };

        if (raw.TryGetProperty("size", out var size) && size.ValueKind == JsonValueKind.Object)
            layout.Size = new SceneSize { Width = Dbl(size, "width", 800), Height = Dbl(size, "height", 520) };
        if (raw.TryGetProperty("viewport", out var vp) && vp.ValueKind == JsonValueKind.Object)
            layout.Viewport = new SceneSize { Width = Dbl(vp, "width", 800), Height = Dbl(vp, "height", 520) };
        if (raw.TryGetProperty("spawn", out var spawn) && spawn.ValueKind == JsonValueKind.Object)
            layout.Spawn = new Vec2(Dbl(spawn, "x", 400), Dbl(spawn, "y", 260));
        if (raw.TryGetProperty("dm", out var dm) && dm.ValueKind == JsonValueKind.Object)
            layout.Dm = new Vec2(Dbl(dm, "x", 0), Dbl(dm, "y", 0));
        if (raw.TryGetProperty("light", out var light) && light.ValueKind == JsonValueKind.Number
            && light.TryGetDouble(out var l) && !double.IsNaN(l) && !double.IsInfinity(l))
            layout.Light = Math.Clamp(l, 0, 1);
        if (raw.TryGetProperty("floor", out var floor) && floor.ValueKind == JsonValueKind.Object)
        {
            var pattern = Str(floor, "pattern");
            layout.Floor = new SceneFloor
            {
                Color = Str(floor, "color"),
                Pattern = pattern is "planks" or "stones" or "tiles" or "grass" or "sand" or "none" ? pattern : null,
            };
        }

        if (raw.TryGetProperty("walls", out var walls) && walls.ValueKind == JsonValueKind.Array)
        {
            foreach (var w in walls.EnumerateArray())
            {
                if (w.ValueKind != JsonValueKind.Object) continue;
                layout.Walls.Add(new SceneWall
                {
                    X = Dbl(w, "x", 0), Y = Dbl(w, "y", 0), W = Dbl(w, "w", 0), H = Dbl(w, "h", 0),
                    Color = Str(w, "color"),
                });
            }
        }

        if (raw.TryGetProperty("props", out var props) && props.ValueKind == JsonValueKind.Array)
        {
            foreach (var p in props.EnumerateArray())
            {
                var prop = ParseProp(p);
                if (prop is not null) layout.Props.Add(prop);
            }
        }

        if (raw.TryGetProperty("hotspots", out var hotspots) && hotspots.ValueKind == JsonValueKind.Array)
        {
            foreach (var h in hotspots.EnumerateArray())
            {
                var hotspot = ParseHotspot(h);
                if (hotspot is not null) layout.Hotspots.Add(hotspot);
            }
        }

        if (raw.TryGetProperty("exits", out var exits) && exits.ValueKind == JsonValueKind.Array)
        {
            foreach (var e in exits.EnumerateArray())
            {
                var exit = ParseExit(e);
                if (exit is not null) layout.Exits.Add(exit);
            }
        }

        return layout;
    }

    private static SceneProp? ParseProp(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object) return null;
        var kind = ParsePropKind(Str(raw, "kind"));
        if (kind is null) return null;
        return new SceneProp
        {
            Id = Str(raw, "id") ?? "prop",
            Kind = kind.Value,
            X = Dbl(raw, "x", 0),
            Y = Dbl(raw, "y", 0),
            W = raw.TryGetProperty("w", out var w) && w.ValueKind == JsonValueKind.Number ? w.GetDouble() : null,
            H = raw.TryGetProperty("h", out var h) && h.ValueKind == JsonValueKind.Number ? h.GetDouble() : null,
            R = raw.TryGetProperty("r", out var r) && r.ValueKind == JsonValueKind.Number ? r.GetDouble() : null,
            Color = Str(raw, "color"),
            Solid = raw.TryGetProperty("solid", out var solid) && solid.ValueKind is JsonValueKind.True or JsonValueKind.False
                ? solid.GetBoolean() : ScenePropDefaults.IsSolid(kind.Value),
            Height = raw.TryGetProperty("height", out var height) && height.ValueKind == JsonValueKind.Number ? height.GetDouble() : null,
            Label = Str(raw, "label"),
        };
    }

    private static ScenePropKind? ParsePropKind(string? kind) => kind switch
    {
        "rect" => ScenePropKind.Rect,
        "circle" => ScenePropKind.Circle,
        "ellipse" => ScenePropKind.Ellipse,
        "table" => ScenePropKind.Table,
        "rug" => ScenePropKind.Rug,
        "fireplace" => ScenePropKind.Fireplace,
        "bar" => ScenePropKind.Bar,
        "shelf" => ScenePropKind.Shelf,
        "crate" => ScenePropKind.Crate,
        "barrel" => ScenePropKind.Barrel,
        "stall" => ScenePropKind.Stall,
        "tree" => ScenePropKind.Tree,
        "fountain" => ScenePropKind.Fountain,
        "lamp" => ScenePropKind.Lamp,
        "crate-stack" => ScenePropKind.CrateStack,
        "ledge" => ScenePropKind.Ledge,
        _ => null,
    };

    private static SceneHotspot? ParseHotspot(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object) return null;
        var kind = Str(raw, "kind") switch
        {
            "npc" => SceneHotspotKind.Npc,
            "clue" => SceneHotspotKind.Clue,
            "sign" => SceneHotspotKind.Sign,
            "monster" => SceneHotspotKind.Monster,
            _ => (SceneHotspotKind?)null,
        };
        if (kind is null) return null;
        return new SceneHotspot
        {
            Id = Str(raw, "id") ?? "hotspot",
            Kind = kind.Value,
            RefId = Str(raw, "refId"),
            // group only applies to monster hotspots, non-empty strings only
            Group = kind == SceneHotspotKind.Monster && raw.TryGetProperty("group", out var g) && g.ValueKind == JsonValueKind.Array
                ? g.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String && x.GetString() is { Length: > 0 })
                    .Select(x => x.GetString()!).ToList()
                : null,
            Facing = raw.TryGetProperty("facing", out var f) && f.ValueKind == JsonValueKind.Number
                && f.TryGetInt32(out var fi) && fi is -1 or 0 or 1 or 2 ? fi : null,
            X = Dbl(raw, "x", 0),
            Y = Dbl(raw, "y", 0),
            Radius = raw.TryGetProperty("radius", out var radius) && radius.ValueKind == JsonValueKind.Number ? radius.GetDouble() : null,
            Label = Str(raw, "label") ?? "Something here",
            // prompts are player-safe by policy (checked by scripts/check-data.mjs)
            Prompt = Str(raw, "prompt"),
        };
    }

    private static SceneExit? ParseExit(JsonElement raw)
    {
        if (raw.ValueKind != JsonValueKind.Object) return null;
        var to = Str(raw, "to");
        if (string.IsNullOrEmpty(to)) return null;
        return new SceneExit
        {
            Id = Str(raw, "id") ?? $"exit-{to}",
            To = to,
            X = Dbl(raw, "x", 0),
            Y = Dbl(raw, "y", 0),
            W = Dbl(raw, "w", 60),
            H = Dbl(raw, "h", 24),
            Label = Str(raw, "label") ?? to,
        };
    }

    private static string? Str(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static double Dbl(JsonElement el, string key, double fallback) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d)
            && !double.IsNaN(d) && !double.IsInfinity(d) ? d : fallback;
}