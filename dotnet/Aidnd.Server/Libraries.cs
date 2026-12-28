using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>Port of src/server/libraries.ts: monster/clue libraries and hotspot placement.</summary>
public sealed partial class Libraries(AppConfig config, DataStore data, SceneStore scenes)
{
    public sealed record MonsterRow(
        string Id, string Name, double Hp, int Ac, int AttackBonus, (int Num, int Sides) DamageDice,
        int DexMod, int Xp, string DamageType, string Notes);

    public sealed record ClueRow(
        string Id, string Name, string Description, string Location, string[] Tags,
        string MysteryId, string MysteryTitle);

    private string MonstersDir => Path.Combine(config.DataDir, "monsters");

    private string MysteriesDir => Path.Combine(config.DataDir, "story", "mysteries");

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
        File.WriteAllText(file, data.ToJsonString(new JsonSerializerOptions(JsonContract.Options) { WriteIndented = true }));
    }

    public static string Slug(string s) =>
        Regex.Replace(Regex.Replace(s.ToLowerInvariant().Trim(), @"[^a-z0-9]+", "-"), @"^-+|-+$", "");

    private static double Num(JsonNode? v, double fallback)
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

    private static (int, int) Dice(JsonNode? v) =>
        v is JsonArray arr && arr.Count == 2
            ? ((int)Num(arr[0], 1), (int)Num(arr[1], 6))
            : (1, 6);

    // --- monsters ---

    public List<MonsterRow> ListMonsters()
    {
        var outList = new List<MonsterRow>();
        try
        {
            foreach (var file in Directory.EnumerateFiles(MonstersDir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                if (!file.EndsWith(".json")) continue;
                var id = Path.GetFileNameWithoutExtension(file);
                var raw = ReadJson(file);
                if (raw is null) continue;
                var obj = raw.AsObject();
                outList.Add(new MonsterRow(
                    Slug(StringProp(obj, "id") ?? id),
                    StringProp(obj, "name") ?? id,
                    Num(obj["hp"], 7),
                    (int)Num(obj["ac"], 15),
                    (int)Num(obj["attackBonus"], 4),
                    Dice(obj["damageDice"]),
                    (int)Num(obj["dexMod"], 0),
                    (int)Num(obj["xp"], 100),
                    StringProp(obj, "damageType") ?? "slashing",
                    StringProp(obj, "notes") ?? ""));
            }
        }
        catch
        {
            // no monsters dir yet
        }
        return outList;
    }

    public MonsterRow? SaveMonster(JsonNode? input, string? forceId = null)
    {
        var obj = input as JsonObject;
        var id = Slug(forceId is { Length: > 0 } f ? f : (StringProp(obj ?? [], "id") ?? StringProp(obj ?? [], "name") ?? ""));
        if (id.Length == 0) return null;
        var row = new MonsterRow(
            id,
            StringProp(obj ?? [], "name") ?? id,
            Num(obj?["hp"], 7),
            (int)Num(obj?["ac"], 15),
            (int)Num(obj?["attackBonus"], 4),
            Dice(obj?["damageDice"]),
            (int)Num(obj?["dexMod"], 0),
            (int)Num(obj?["xp"], 100),
            StringProp(obj ?? [], "damageType") ?? "slashing",
            StringProp(obj ?? [], "notes") ?? "");
        WriteJson(Path.Combine(MonstersDir, $"{id}.json"), MonsterNode(row));
        return row;
    }

    private static JsonObject MonsterNode(MonsterRow row) => new()
    {
        ["id"] = row.Id,
        ["name"] = row.Name,
        ["hp"] = row.Hp,
        ["ac"] = row.Ac,
        ["attackBonus"] = row.AttackBonus,
        ["damageDice"] = new JsonArray(row.DamageDice.Num, row.DamageDice.Sides),
        ["dexMod"] = row.DexMod,
        ["xp"] = row.Xp,
        ["damageType"] = row.DamageType,
        ["notes"] = row.Notes,
    };

    public bool DeleteMonster(string id)
    {
        var clean = Slug(id);
        if (clean.Length == 0) return false;
        try
        {
            File.Delete(Path.Combine(MonstersDir, $"{clean}.json"));
            return true;
        }
        catch
        {
            return false;
        }
    }

    // --- clues (stored inside mystery files) ---

    public List<(string Id, string Title)> ListMysteriesForAdmin()
    {
        var outList = new List<(string, string)>();
        try
        {
            foreach (var file in Directory.EnumerateFiles(MysteriesDir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                if (!file.EndsWith(".json")) continue;
                var m = ReadJson(file) as JsonObject;
                if (m is null) continue;
                outList.Add((StringProp(m, "id") ?? Path.GetFileNameWithoutExtension(file),
                    StringProp(m, "title") ?? StringProp(m, "id") ?? "Mystery"));
            }
        }
        catch
        {
            // ignore
        }
        return outList;
    }

    public List<ClueRow> ListClues()
    {
        var outList = new List<ClueRow>();
        foreach (var m in ListMysteriesForAdmin())
        {
            var raw = ReadJson(Path.Combine(MysteriesDir, $"{m.Id}.json")) as JsonObject;
            if (raw?["clues"] is not JsonArray clues) continue;
            foreach (var c in clues.OfType<JsonObject>())
            {
                outList.Add(new ClueRow(
                    StringProp(c, "id") ?? "",
                    StringProp(c, "name") ?? StringProp(c, "id") ?? "Clue",
                    StringProp(c, "description") ?? "",
                    StringProp(c, "location") ?? "",
                    [.. (c["tags"] as JsonArray)?.OfType<JsonValue>().Select(t => t.GetValue<string>()) ?? []],
                    m.Id,
                    m.Title));
            }
        }
        return outList;
    }

    public ClueRow? SaveClue(string mysteryId, string clueId, JsonNode? input)
    {
        var file = Path.Combine(MysteriesDir, $"{mysteryId}.json");
        var mystery = ReadJson(file) as JsonObject;
        if (mystery is null) return null;
        var clues = new List<JsonObject>((mystery["clues"] as JsonArray ?? []).OfType<JsonObject>());
        var id = Slug(clueId);
        if (id.Length == 0) return null;
        var obj = input as JsonObject;
        var tags = obj?["tags"] as JsonArray;
        string[] tagList = tags is not null
            ? [.. tags.OfType<JsonValue>().Select(t => t.GetValue<string>())]
            : [.. (StringProp(obj ?? [], "tagsText") ?? "").Split(['\n', ','], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)];
        var row = new JsonObject
        {
            ["id"] = id,
            ["name"] = StringProp(obj ?? [], "name") ?? id,
            ["description"] = StringProp(obj ?? [], "description") ?? "",
            ["location"] = StringProp(obj ?? [], "location") ?? "",
            ["tags"] = new JsonArray([.. tagList]),
        };
        var idx = clues.FindIndex(c => (StringProp(c, "id") ?? "") == id);
        if (idx >= 0) clues[idx] = row;
        else clues.Add(row);
        // Clone: the kept clues are still parented to the mystery node
        mystery["clues"] = new JsonArray([.. clues.Select(c => (JsonNode)c.DeepClone())]);
        WriteJson(file, mystery.DeepClone());
        return new ClueRow(id, row["name"]!.GetValue<string>(), row["description"]!.GetValue<string>(),
            row["location"]!.GetValue<string>(), tagList, mysteryId, StringProp(mystery, "title") ?? mysteryId);
    }

    public bool DeleteClue(string mysteryId, string clueId)
    {
        var file = Path.Combine(MysteriesDir, $"{mysteryId}.json");
        var mystery = ReadJson(file) as JsonObject;
        if (mystery?["clues"] is not JsonArray clues) return false;
        var kept = clues.OfType<JsonObject>().Where(c => (StringProp(c, "id") ?? "") != clueId).ToList();
        if (kept.Count == clues.Count) return false;
        mystery["clues"] = new JsonArray([.. kept.Select(c => (JsonNode)c.DeepClone())]);
        WriteJson(file, mystery.DeepClone());
        return true;
    }

    // --- placement: libraries talk to the map ---

    private (WorldLocation Loc, List<WorldLocation> All)? ResolveLocation(string roomId)
    {
        var world = data.LoadWorld();
        foreach (var m in world.Maps)
        {
            var loc = m.Locations.Find(l => l.Id == roomId);
            if (loc is not null) return (loc, m.Locations);
        }
        return null;
    }

    private static Vec2 FreeSpot(SceneLayout layout, Vec2? preferred)
    {
        const double R = 16;
        var basePos = preferred ?? layout.Spawn ?? new Vec2(layout.Size.Width / 2, layout.Size.Height / 2);
        double ClampX(double x) => Math.Max(40, Math.Min(layout.Size.Width - 40, x));
        double ClampY(double y) => Math.Max(40, Math.Min(layout.Size.Height - 40, y));

        bool Clear(double x, double y)
        {
            foreach (var w in layout.Walls)
            {
                if (x > w.X - R && x < w.X + w.W + R && y > w.Y - R && y < w.Y + w.H + R) return false;
            }
            foreach (var p in layout.Props)
            {
                if (p.Solid == false) continue;
                var w = p.W ?? (p.R ?? 20) * 2;
                var h = p.H ?? (p.R ?? 20) * 2;
                var rw = w / 2 + R;
                var rh = h / 2 + R;
                if (Math.Abs(x - p.X) < rw && Math.Abs(y - p.Y) < rh) return false;
            }
            return true;
        }

        var start = new Vec2(ClampX(basePos.X), ClampY(basePos.Y));
        if (Clear(start.X, start.Y)) return start;
        for (var radius = 24d; radius <= 400; radius += 24)
        {
            for (var a = 0; a < 16; a++)
            {
                var angle = a / 16.0 * Math.PI * 2;
                var x = ClampX(start.X + Math.Cos(angle) * radius);
                var y = ClampY(start.Y + Math.Sin(angle) * radius);
                if (Clear(x, y)) return new Vec2(x, y);
            }
        }
        return new Vec2(layout.Size.Width / 2, layout.Size.Height / 2);
    }

    public sealed class PlacementInput
    {
        public string RoomId { get; set; } = "";
        public string Kind { get; set; } = "";
        public string RefId { get; set; } = "";
        public string? Label { get; set; }
        public string? Prompt { get; set; }
        public double? X { get; set; }
        public double? Y { get; set; }
    }

    public (SceneLayout Layout, SceneHotspot Hotspot)? PlaceHotspot(PlacementInput input)
    {
        var resolved = ResolveLocation(input.RoomId);
        if (resolved is null) return null;
        if (input.Kind is not ("npc" or "monster" or "clue" or "sign")) return null;
        if (input.RefId.Length == 0 && input.Kind != "sign") return null;

        var file = Path.Combine(config.DataDir, "scenes", $"{input.RoomId}.json");
        var layout = scenes.LoadSceneLayout(input.RoomId)
                     ?? SceneDoors.CreateDefaultSceneLayout(input.RoomId, resolved.Value.Loc.Name);
        var (synced, _) = SceneDoors.EnsureExitsForLocation(layout, resolved.Value.Loc, resolved.Value.All);
        layout = synced;

        var preferred = input.X is { } x && input.Y is { } y ? new Vec2(x, y) : null;
        var spot = FreeSpot(layout, preferred);

        var ref_ = input.RefId.Length > 0 ? input.RefId : Slug(input.Label is { Length: > 0 } l ? l : "sign");
        var hotspot = new SceneHotspot
        {
            Id = $"hs-{input.Kind}-{ref_}-{Base36Suffix()}",
            Kind = input.Kind switch
            {
                "npc" => SceneHotspotKind.Npc,
                "monster" => SceneHotspotKind.Monster,
                "clue" => SceneHotspotKind.Clue,
                _ => SceneHotspotKind.Sign,
            },
            RefId = input.RefId.Length > 0 ? input.RefId : null,
            X = Math.Floor(spot.X + 0.5), // JS Math.round parity
            Y = Math.Floor(spot.Y + 0.5),
            Radius = 44,
            Label = input.Label is { Length: > 0 } lbl ? lbl : ref_,
            Prompt = input.Prompt is { Length: > 0 } p ? p : input.Kind switch
            {
                "npc" => $"Talk to {(input.Label is { Length: > 0 } l2 ? l2 : ref_)}",
                "monster" => "A hostile presence blocks the way.",
                "sign" => $"Read {(input.Label is { Length: > 0 } l3 ? l3 : "the sign")}",
                _ => "Something worth inspecting.",
            },
        };

        layout.Hotspots.Add(hotspot);
        WriteJson(file, JsonSerializer.SerializeToNode(layout, JsonContract.Options)!.AsObject());
        scenes.ClearCache();
        return (layout, hotspot);
    }

    public SceneLayout? RemoveHotspot(string roomId, string hotspotId)
    {
        var layout = scenes.LoadSceneLayout(roomId);
        if (layout is null) return null;
        var hotspots = layout.Hotspots.Where(h => h.Id != hotspotId).ToList();
        if (hotspots.Count == layout.Hotspots.Count) return layout;
        layout.Hotspots = hotspots;
        WriteJson(Path.Combine(config.DataDir, "scenes", $"{roomId}.json"),
            JsonSerializer.SerializeToNode(layout, JsonContract.Options)!.AsObject());
        scenes.ClearCache();
        return layout;
    }

    /// <summary>Math.random().toString(36).slice(2, 6) — four base-36 characters.</summary>
    private static string Base36Suffix()
    {
        const string alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
        var chars = new char[4];
        for (var i = 0; i < 4; i++) chars[i] = alphabet[Random.Shared.Next(36)];
        return new string(chars);
    }

    private static string? StringProp(JsonObject obj, string name) =>
        obj[name] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
}