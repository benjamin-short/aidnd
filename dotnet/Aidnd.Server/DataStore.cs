using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>Port of src/server/config.ts (the values the server needs).</summary>
public sealed class AppConfig
{
    public string RootDir { get; }
    public int Port { get; }
    public IReadOnlyList<string> AdminUsers { get; }
    public string DataDir { get; }

    // -- oMLX (OpenAI-compatible local endpoint) --------------------------------

    public string OmlxApiKey { get; }
    public string OmlxBaseUrl { get; }
    public string OmlxModel { get; }
    public int OmlxTimeoutMs { get; }
    /// <summary>
    /// Reasoning models (Qwen3.x) burn the token budget on chain-of-thought and
    /// return an empty content for short roleplay replies. This disables that
    /// via chat_template_kwargs.enable_thinking; non-reasoning models ignore it.
    /// </summary>
    public bool DisableThinking { get; }
    /// <summary>config.isProd: serve the Vite build from ./dist/web.</summary>
    public bool IsProd { get; }

    public AppConfig(string? rootDir = null, string? omlxApiKey = null)
    {
        RootDir = rootDir ?? ResolveRoot();
        LoadEnvFile(Path.Combine(RootDir, ".env")); // dotenv parity: never overrides real env
        Port = int.TryParse(Environment.GetEnvironmentVariable("PORT"), out var p) ? p : 8787;
        AdminUsers = (Environment.GetEnvironmentVariable("ADMIN_USERS") ?? "")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(s => s.ToLowerInvariant()).ToList();
        DataDir = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("AIDND_DATA_DIR"))
            ? Path.GetFullPath(Environment.GetEnvironmentVariable("AIDND_DATA_DIR")!)
            : Path.Combine(RootDir, "data");
        OmlxApiKey = omlxApiKey ?? Environment.GetEnvironmentVariable("OMLX_API_KEY") ?? "";
        OmlxBaseUrl = Environment.GetEnvironmentVariable("OMLX_BASE_URL") ?? "http://127.0.0.1:6969/v1";
        OmlxModel = Environment.GetEnvironmentVariable("OMLX_MODEL") ?? "Inkling 2 Mini";
        OmlxTimeoutMs = int.TryParse(Environment.GetEnvironmentVariable("OMLX_TIMEOUT_MS"), out var t) ? t : 600_000;
        DisableThinking = (Environment.GetEnvironmentVariable("OMLX_DISABLE_THINKING") ?? "true").ToLowerInvariant() != "false";
        IsProd = Environment.GetEnvironmentVariable("NODE_ENV") == "production";
    }

    /// <summary>Minimal KEY=VALUE .env loader (comments, quotes, export prefix).</summary>
    private static void LoadEnvFile(string path)
    {
        try
        {
            foreach (var rawLine in File.ReadLines(path))
            {
                var line = rawLine.Trim();
                if (line.Length == 0 || line.StartsWith('#')) continue;
                if (line.StartsWith("export ")) line = line[7..];
                var eq = line.IndexOf('=');
                if (eq <= 0) continue;
                var key = line[..eq].Trim();
                var value = line[(eq + 1)..].Trim();
                if (value.Length >= 2 && ((value[0] == '"' && value[^1] == '"') || (value[0] == '\'' && value[^1] == '\'')))
                    value = value[1..^1];
                if (Environment.GetEnvironmentVariable(key) is null)
                    Environment.SetEnvironmentVariable(key, value);
            }
        }
        catch
        {
            // missing .env: fine
        }
    }

    /// <summary>Walk up from the assembly to the repo root (dotnet run cwd fallback).</summary>
    private static string ResolveRoot()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
            dir = Directory.GetParent(dir)?.FullName;
        return dir ?? Directory.GetCurrentDirectory();
    }
}

/// <summary>
/// File-backed stores for the data/ directory — the U2 persistence layer.
/// Read semantics mirror the TS loaders exactly (same defaults, same
/// permissiveness); scene layouts keep the TS mtime cache so editor edits
/// show up without a restart.
/// </summary>
public sealed class DataStore(AppConfig config)
{
    private readonly AppConfig _config = config;

    // -- shared readers -----------------------------------------------------

    private static string? Str(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static string? NonEmptyStr(JsonElement el, string key)
    {
        var s = Str(el, key);
        return string.IsNullOrEmpty(s) ? null : s;
    }

    private static double Dbl(JsonElement el, string key, double fallback) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) && !double.IsNaN(d) && !double.IsInfinity(d) ? d : fallback;

    private static int Int(JsonElement el, string key, int fallback) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? n : fallback;

    private static List<string> StrList(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
            : [];

    /// <summary>readJsonDir: parse every *.json in a dir, skipping malformed files.</summary>
    private static List<JsonElement> ReadJsonDir(string dir)
    {
        var outList = new List<JsonElement>();
        try
        {
            foreach (var entry in Directory.EnumerateFiles(dir, "*.json").OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                try
                {
                    outList.Add(JsonDocument.Parse(File.ReadAllText(entry)).RootElement.Clone());
                }
                catch
                {
                    // skip malformed files
                }
            }
        }
        catch
        {
            // missing dir: empty
        }
        return outList;
    }

    // -- world.ts -------------------------------------------------------------

    public WorldData LoadWorld()
    {
        var world = new WorldData();
        foreach (var m in ReadJsonDir(Path.Combine(_config.DataDir, "maps")))
        {
            var map = new WorldMap
            {
                Id = Str(m, "id") ?? "map",
                Name = Str(m, "name") ?? "Map",
                Type = Str(m, "type") ?? "map",
                Adventure = NonEmptyStr(m, "adventure"),
                Description = Str(m, "description") ?? "",
                Hub = NonEmptyStr(m, "hub"),
            };
            if (m.TryGetProperty("scenes", out var scenes) && scenes.ValueKind == JsonValueKind.Array)
            {
                foreach (var sc in scenes.EnumerateArray())
                {
                    if (sc.ValueKind != JsonValueKind.Object) continue;
                    map.Scenes.Add(new WorldScene
                    {
                        Id = Str(sc, "id") ?? "scene",
                        Location = Str(sc, "location") ?? "",
                        Name = Str(sc, "name") ?? "Scene",
                        Type = Str(sc, "type") ?? "scene",
                        Description = Str(sc, "description") ?? "",
                        Importance = Str(sc, "importance") ?? "",
                        Order = Int(sc, "order", 0),
                    });
                }
            }
            if (m.TryGetProperty("locations", out var locs) && locs.ValueKind == JsonValueKind.Array)
            {
                foreach (var loc in locs.EnumerateArray())
                {
                    if (loc.ValueKind != JsonValueKind.Object) continue;
                    map.Locations.Add(new WorldLocation
                    {
                        Id = Str(loc, "id") ?? "location",
                        Name = Str(loc, "name") ?? "Location",
                        Type = Str(loc, "type") ?? "location",
                        Hub = loc.TryGetProperty("hub", out var h) && h.ValueKind == JsonValueKind.True,
                        X = Dbl(loc, "x", 0.5),
                        Y = Dbl(loc, "y", 0.5),
                        W = loc.TryGetProperty("w", out var w) && w.ValueKind == JsonValueKind.Number ? w.GetDouble() : null,
                        H = loc.TryGetProperty("h", out var hh) && hh.ValueKind == JsonValueKind.Number ? hh.GetDouble() : null,
                        StackWith = NonEmptyStr(loc, "stackWith"),
                        Level = loc.TryGetProperty("level", out var lv) && lv.ValueKind == JsonValueKind.Number ? lv.GetInt32() : null,
                        Description = Str(loc, "description") ?? "",
                        Notes = NonEmptyStr(loc, "notes"),
                        Links = StrList(loc, "links"),
                    });
                }
            }
            world.Maps.Add(map);
        }

        foreach (var n in ReadJsonDir(Path.Combine(_config.DataDir, "npcs")))
        {
            world.Npcs.Add(new WorldNpc
            {
                Id = Str(n, "id") ?? "npc",
                Name = Str(n, "name") ?? "NPC",
                Type = Str(n, "type") ?? "npc",
                Adventure = NonEmptyStr(n, "adventure"),
                Location = Str(n, "location") ?? "",
                Description = Str(n, "description") ?? "",
                Disposition = NonEmptyStr(n, "disposition"),
                PassivePerception = n.TryGetProperty("passivePerception", out var pp) && pp.ValueKind == JsonValueKind.Number
                    ? (int)Math.Round(pp.GetDouble()) : 10,
                Inventory = StrList(n, "inventory"),
                Wants = StrList(n, "wants"),
                Knows = StrList(n, "knows"),
                DoesNotKnow = StrList(n, "doesNotKnow"),
                Notes = NonEmptyStr(n, "notes"),
            });
        }

        foreach (var i in ReadJsonDir(Path.Combine(_config.DataDir, "items")))
        {
            world.Items.Add(new WorldItem
            {
                Id = Str(i, "id") ?? "item",
                Name = Str(i, "name") ?? "Item",
                Type = Str(i, "type") ?? "item",
                Location = Str(i, "location") ?? "",
                Description = Str(i, "description") ?? "",
                Notes = NonEmptyStr(i, "notes"),
            });
        }

        try
        {
            foreach (var entry in Directory.EnumerateFiles(Path.Combine(_config.DataDir, "rules")).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                var name = Path.GetFileName(entry);
                if (!name.EndsWith(".md", StringComparison.OrdinalIgnoreCase) && !name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)) continue;
                world.Rules.Add(new WorldRule(name, File.ReadAllText(entry)));
            }
        }
        catch
        {
            // ignore
        }

        return world;
    }

    // -- sessions.ts loadMonsterStats ----------------------------------------

    public MonsterStats? LoadMonsterStats(string name)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(
                Path.Combine(_config.DataDir, "monsters", $"{name.ToLowerInvariant()}.json")));
            var d = doc.RootElement;
            var hp = Int(d, "hp", 7);
            return new MonsterStats(
                Str(d, "name") ?? name,
                hp,
                d.TryGetProperty("maxHp", out var mh) && mh.ValueKind == JsonValueKind.Number ? mh.GetInt32() : null,
                Int(d, "ac", 15),
                Int(d, "attackBonus", 4),
                d.TryGetProperty("damageDice", out var dd) && dd.ValueKind == JsonValueKind.Array && dd.GetArrayLength() >= 2
                    ? (dd.EnumerateArray().ElementAt(0).GetInt32(), dd.EnumerateArray().ElementAt(1).GetInt32())
                    : (1, 6),
                d.TryGetProperty("dexMod", out var dm) && dm.ValueKind == JsonValueKind.Number ? dm.GetInt32() : null,
                Str(d, "notes"),
                d.TryGetProperty("xp", out var xp) && xp.ValueKind == JsonValueKind.Number ? xp.GetInt32() : null,
                Str(d, "damageType"));
        }
        catch
        {
            return null;
        }
    }

    // -- mystery.ts -----------------------------------------------------------

    public Mystery? LoadMystery(string id)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(
                Path.Combine(_config.DataDir, "story", "mysteries", $"{id}.json")));
            var d = doc.RootElement;
            var m = new Mystery
            {
                Id = Str(d, "id") ?? "",
                Title = Str(d, "title") ?? "",
                Location = Str(d, "location") ?? "",
                Status = Str(d, "status") ?? "",
                Summary = Str(d, "summary") ?? "",
            };
            if (d.TryGetProperty("clues", out var clues) && clues.ValueKind == JsonValueKind.Array)
                foreach (var c in clues.EnumerateArray())
                    if (c.ValueKind == JsonValueKind.Object)
                        m.Clues.Add(new MysteryClue
                        {
                            Id = Str(c, "id") ?? "", Name = Str(c, "name") ?? "",
                            Description = Str(c, "description") ?? "", Location = Str(c, "location") ?? "",
                            Tags = StrList(c, "tags"),
                        });
            if (d.TryGetProperty("npcs", out var npcs) && npcs.ValueKind == JsonValueKind.Array)
                foreach (var n in npcs.EnumerateArray())
                    if (n.ValueKind == JsonValueKind.Object)
                        m.Npcs.Add(new MysteryNpc
                        {
                            Id = Str(n, "id") ?? "", Name = Str(n, "name") ?? "", Role = Str(n, "role") ?? "",
                            Location = Str(n, "location") ?? "", Description = Str(n, "description") ?? "",
                            Disposition = Str(n, "disposition") ?? "",
                        });
            if (d.TryGetProperty("secrets", out var secrets) && secrets.ValueKind == JsonValueKind.Array)
                foreach (var s in secrets.EnumerateArray())
                    if (s.ValueKind == JsonValueKind.Object)
                        m.Secrets.Add(new MysterySecret
                        {
                            Id = Str(s, "id") ?? "", Description = Str(s, "description") ?? "",
                            RevealToPlayer = s.TryGetProperty("revealToPlayer", out var r) && r.ValueKind == JsonValueKind.True,
                        });
            return m;
        }
        catch
        {
            return null;
        }
    }

    public List<(string Id, string Title, string Status)> ListMysteries()
    {
        var outList = new List<(string, string, string)>();
        try
        {
            foreach (var entry in Directory.EnumerateFiles(Path.Combine(_config.DataDir, "story", "mysteries"), "*.json")
                         .OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                var mystery = LoadMystery(Path.GetFileNameWithoutExtension(entry));
                if (mystery is not null) outList.Add((mystery.Id, mystery.Title, mystery.Status));
            }
        }
        catch
        {
            // missing dir: empty
        }
        return outList;
    }

    // -- npcChat.ts loadNpc ---------------------------------------------------

    /// <summary>
    /// Load one NPC by id from data/npcs/&lt;id&gt;.json, falling back to mystery
    /// NPCs (unrevealed secrets become doesNotKnow). The world npcs and this
    /// loader apply the same defaults, so the world list backs the primary path.
    /// </summary>
    public NpcIdentity? LoadNpc(string id)
    {
        var safe = new string(id.Where(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-').ToArray());
        if (safe.Length == 0) return null;
        var world = LoadWorld();
        var npc = world.Npcs.Find(n => n.Id == safe);
        if (npc is not null)
        {
            return new NpcIdentity
            {
                Id = npc.Id, Name = npc.Name, Type = npc.Type, Location = npc.Location,
                Description = npc.Description, Disposition = npc.Disposition,
                PassivePerception = npc.PassivePerception, Inventory = [.. npc.Inventory],
                Wants = [.. npc.Wants], Knows = [.. npc.Knows], DoesNotKnow = [.. npc.DoesNotKnow],
                Notes = npc.Notes,
            };
        }
        // Mystery fallback: every story NPC is talkable even without a world file.
        foreach (var (mid, _, _) in ListMysteries())
        {
            var mystery = LoadMystery(mid);
            if (mystery is null) continue;
            var mn = mystery.Npcs.Find(n => n.Id == safe);
            if (mn is null) continue;
            return NpcChat.FromMysteryNpc(mn, mystery);
        }
        return null;
    }
}