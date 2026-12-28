using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>Port of src/server/sceneDoors.ts: default playfields and auto-generated doors.</summary>
public static class SceneDoors
{
    public static SceneLayout CreateDefaultSceneLayout(string id, string name) => new()
    {
        Id = id,
        Name = name.Length > 0 ? name : id,
        Size = new SceneSize { Width = 960, Height = 624 },
        Viewport = new SceneSize { Width = 960, Height = 624 },
        Spawn = new Vec2(480, 312),
        Floor = new SceneFloor { Color = "#333a33", Pattern = "stones" },
        Walls =
        [
            new SceneWall { X = 0, Y = 0, W = 960, H = 24 },
            new SceneWall { X = 0, Y = 600, W = 960, H = 24 },
            new SceneWall { X = 0, Y = 0, W = 24, H = 624 },
            new SceneWall { X = 936, Y = 0, W = 24, H = 624 },
        ],
        Props = [],
        Hotspots = [],
        Exits = [],
    };

    private static SceneWall CloneWall(SceneWall w) => new() { X = w.X, Y = w.Y, W = w.W, H = w.H, Color = w.Color };

    /// <summary>
    /// Split or trim any wall overlapping a doorway rect so players can always
    /// walk into an auto-generated exit.
    /// </summary>
    private static List<SceneWall> CarveDoorwayFromWalls(List<SceneWall> walls, SceneExit ex)
    {
        const double pad = 6;
        var dx0 = ex.X - pad;
        var dy0 = ex.Y - pad;
        var dx1 = ex.X + ex.W + pad;
        var dy1 = ex.Y + ex.H + pad;
        var outWalls = new List<SceneWall>();

        foreach (var w in walls)
        {
            var wx0 = w.X;
            var wy0 = w.Y;
            var wx1 = w.X + w.W;
            var wy1 = w.Y + w.H;

            var overlaps = wx0 < dx1 && wx1 > dx0 && wy0 < dy1 && wy1 > dy0;
            if (!overlaps)
            {
                outWalls.Add(w);
                continue;
            }

            // Horizontal wall (wider than tall): split left/right around doorway
            if (w.W >= w.H)
            {
                if (dx0 - wx0 >= 12) { var seg = CloneWall(w); seg.W = Math.Floor(dx0 - wx0 + 0.5); outWalls.Add(seg); }
                if (wx1 - dx1 >= 12) { var seg = CloneWall(w); seg.X = Math.Floor(dx1 + 0.5); seg.W = Math.Floor(wx1 - dx1 + 0.5); outWalls.Add(seg); }
            }
            else
            {
                // Vertical wall: split top/bottom around doorway
                if (dy0 - wy0 >= 12) { var seg = CloneWall(w); seg.H = Math.Floor(dy0 - wy0 + 0.5); outWalls.Add(seg); }
                if (wy1 - dy1 >= 12) { var seg = CloneWall(w); seg.Y = Math.Floor(dy1 + 0.5); seg.H = Math.Floor(wy1 - dy1 + 0.5); outWalls.Add(seg); }
            }
        }
        return outWalls;
    }

    private static string ExitEdge(SceneExit ex, SceneLayout layout)
    {
        var dTop = ex.Y;
        var dBottom = layout.Size.Height - (ex.Y + ex.H);
        var dLeft = ex.X;
        var dRight = layout.Size.Width - (ex.X + ex.W);
        var m = Math.Min(Math.Min(dTop, dBottom), Math.Min(dLeft, dRight));
        if (m == dTop) return "top";
        if (m == dBottom) return "bottom";
        if (m == dLeft) return "left";
        return "right";
    }

    private static SceneExit PickAutoExit(SceneLayout layout, WorldLocation loc, WorldLocation target, List<SceneExit> existingExits)
    {
        var W = layout.Size.Width;
        var H = layout.Size.Height;
        var dx = target.X - loc.X;
        var dy = target.Y - loc.Y;

        string edge;
        if (Math.Abs(dx) < 0.01 && Math.Abs(dy) < 0.01)
        {
            edge = (target.Level ?? 0) < (loc.Level ?? 0) ? "bottom" : "top";
        }
        else if (Math.Abs(dx) >= Math.Abs(dy))
        {
            edge = dx >= 0 ? "right" : "left";
        }
        else
        {
            edge = dy >= 0 ? "bottom" : "top";
        }

        // Offset along the wall if another exit already sits on this same edge
        var sameEdge = existingExits.Count(e => ExitEdge(e, layout) == edge);
        var slot = sameEdge;
        var offset = slot == 0 ? 0 : (slot % 2 == 1 ? 1 : -1) * (int)Math.Ceiling(slot / 2.0) * 150;

        if (edge is "left" or "right")
        {
            const double h = 108;
            const double w = 32;
            var y = Math.Max(36, Math.Min(H - h - 36, Math.Floor(H / 2 - h / 2 + offset + 0.5)));
            var x = edge == "left" ? 0 : W - w;
            return new SceneExit { Id = $"auto-exit-{target.Id}", To = target.Id, X = x, Y = y, W = w, H = h, Label = target.Name.Length > 0 ? target.Name : target.Id };
        }

        const double w2 = 108;
        const double h2 = 28;
        var x2 = Math.Max(36, Math.Min(W - w2 - 36, Math.Floor(W / 2 - w2 / 2 + offset + 0.5)));
        var y2 = edge == "top" ? 0 : H - h2;
        return new SceneExit { Id = $"auto-exit-{target.Id}", To = target.Id, X = x2, Y = y2, W = w2, H = h2, Label = target.Name.Length > 0 ? target.Name : target.Id };
    }

    /// <summary>
    /// Guarantee every map link on loc has a corresponding doorway exit in
    /// layout, and remove stale auto-exit-* doors when a connection is deleted.
    /// </summary>
    public static (SceneLayout Layout, bool Changed) EnsureExitsForLocation(SceneLayout layout, WorldLocation loc, List<WorldLocation> allLocations)
    {
        var byId = allLocations.ToDictionary(l => l.Id, StringComparer.Ordinal);
        var linkSet = loc.Links.ToHashSet(StringComparer.Ordinal);
        var changed = false;

        // Drop stale auto-generated exits whose link was removed
        var exits = layout.Exits.Where(e =>
        {
            if (e.Id.StartsWith("auto-exit-") && !linkSet.Contains(e.To))
            {
                changed = true;
                return false;
            }
            return true;
        }).ToList();

        var walls = layout.Walls.ToList();

        foreach (var targetId in loc.Links)
        {
            if (!byId.TryGetValue(targetId, out var target)) continue;
            if (exits.Any(e => e.To == targetId)) continue;
            var ex = PickAutoExit(layout, loc, target, exits);
            exits.Add(ex);
            walls = CarveDoorwayFromWalls(walls, ex);
            changed = true;
        }

        // Also ensure spawn is safely inside walkable bounds
        var spawn = layout.Spawn;
        if (spawn is { } sp)
        {
            var cx = Math.Max(32, Math.Min(layout.Size.Width - 32, sp.X));
            var cy = Math.Max(32, Math.Min(layout.Size.Height - 32, sp.Y));
            if (cx != sp.X || cy != sp.Y)
            {
                spawn = new Vec2(cx, cy);
                changed = true;
            }
        }

        if (!changed) return (layout, false);
        layout.Walls = walls;
        layout.Exits = exits;
        layout.Spawn = spawn;
        return (layout, true);
    }

    /// <summary>Ensure every connected location on a map has a scene file and bidirectional doors.</summary>
    public static void SyncMapDoors(AppConfig config, SceneStore scenes, List<WorldLocation> locations)
    {
        var scenesDir = Path.Combine(config.DataDir, "scenes");
        Directory.CreateDirectory(scenesDir);

        foreach (var loc in locations)
        {
            var filePath = Path.Combine(scenesDir, $"{loc.Id}.json");
            var existing = scenes.LoadSceneLayout(loc.Id);
            var created = false;
            if (existing is null)
            {
                if (loc.Links.Count == 0) continue;
                existing = CreateDefaultSceneLayout(loc.Id, loc.Name);
                created = true;
            }
            var (synced, changed) = EnsureExitsForLocation(existing, loc, locations);
            if (created || changed)
            {
                File.WriteAllText(filePath, JsonSerializer.Serialize(synced, JsonContract.Create(indent: true)));
            }
        }
        scenes.ClearCache();
    }
}