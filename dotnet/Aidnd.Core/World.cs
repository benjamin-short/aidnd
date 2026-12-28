namespace Aidnd.Core;

/// <summary>
/// Port of the world model and player-safe projections from src/server/world.ts.
/// File loading (loadWorld) is a U2 persistence concern; everything here is pure.
/// </summary>
public sealed class WorldLocation
{
    public string Id { get; set; } = "location";
    public string Name { get; set; } = "Location";
    public string Type { get; set; } = "location";
    public bool Hub { get; set; }
    /// <summary>Fraction of map width/height.</summary>
    public double X { get; set; } = 0.5;
    public double Y { get; set; } = 0.5;
    /// <summary>Map-display footprint (fractions of the map width/height).</summary>
    public double? W { get; set; }
    public double? H { get; set; }
    /// <summary>Draw this room stacked on another (e.g. a cellar under its tavern).</summary>
    public string? StackWith { get; set; }
    /// <summary>Floor level for stacked rooms (0 ground, -1 basement…).</summary>
    public int? Level { get; set; }
    public string Description { get; set; } = "";
    public string? Notes { get; set; }
    public List<string> Links { get; set; } = [];
}

public sealed class WorldScene
{
    public string Id { get; set; } = "scene";
    /// <summary>Location this scene takes place in.</summary>
    public string Location { get; set; } = "";
    public string Name { get; set; } = "Scene";
    public string Type { get; set; } = "scene";
    public string Description { get; set; } = "";
    /// <summary>What is important in this scene — DM context only, never projected.</summary>
    public string Importance { get; set; } = "";
    public int Order { get; set; }
}

public sealed class WorldMap
{
    public string Id { get; set; } = "map";
    public string Name { get; set; } = "Map";
    public string Type { get; set; } = "map";
    public string? Adventure { get; set; }
    public string Description { get; set; } = "";
    public string? Hub { get; set; }
    public List<WorldLocation> Locations { get; set; } = [];
    /// <summary>DM-only: scenes never appear in the public projection.</summary>
    public List<WorldScene> Scenes { get; set; } = [];
}

public sealed class WorldItem
{
    public string Id { get; set; } = "item";
    public string Name { get; set; } = "Item";
    public string Type { get; set; } = "item";
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
    public string? Notes { get; set; }
}

public sealed class WorldNpc
{
    public string Id { get; set; } = "npc";
    public string Name { get; set; } = "NPC";
    public string Type { get; set; } = "npc";
    public string? Adventure { get; set; }
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
    /// <summary>How the NPC is perceived (friendly/hostile/uncertain/etc.).</summary>
    public string? Disposition { get; set; }
    /// <summary>Sense DC for sneak/steal attempts.</summary>
    public int PassivePerception { get; set; } = 10;
    /// <summary>What the NPC carries — trade and steal targets.</summary>
    public List<string> Inventory { get; set; } = [];
    /// <summary>Items this NPC will accept in a trade.</summary>
    public List<string> Wants { get; set; } = [];
    /// <summary>DM-only: injected into the DM context, never projected.</summary>
    public List<string> Knows { get; set; } = [];
    /// <summary>DM-only: the DM must not leak these through the NPC.</summary>
    public List<string> DoesNotKnow { get; set; } = [];
    public string? Notes { get; set; }
}

public sealed record WorldRule(string Name, string Content);

public sealed class WorldData
{
    public List<WorldMap> Maps { get; set; } = [];
    public List<WorldNpc> Npcs { get; set; } = [];
    public List<WorldItem> Items { get; set; } = [];
    public List<WorldRule> Rules { get; set; } = [];
}

/// <summary>Player-safe projection types (world.ts PublicWorld*).</summary>
public sealed class PublicWorldLocation
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public bool Hub { get; set; }
    public double X { get; set; }
    public double Y { get; set; }
    public double? W { get; set; }
    public double? H { get; set; }
    public string? StackWith { get; set; }
    public int? Level { get; set; }
    public string Description { get; set; } = "";
    public string? Notes { get; set; }
    public List<string> Links { get; set; } = [];
}

public sealed class PublicWorldMap
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string? Adventure { get; set; }
    public string Description { get; set; } = "";
    public string? Hub { get; set; }
    /// <summary>Scenes are DM-only and deliberately absent.</summary>
    public List<PublicWorldLocation> Locations { get; set; } = [];
}

public sealed class PublicWorldNpc
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string? Adventure { get; set; }
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
    public string? Disposition { get; set; }
    public int PassivePerception { get; set; }
    public List<string> Inventory { get; set; } = [];
    public List<string> Wants { get; set; } = [];
}

public sealed class PublicWorldItem
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Type { get; set; } = "";
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
}

public sealed record PublicWorld(
    List<PublicWorldMap> Maps,
    List<PublicWorldNpc> Npcs,
    List<PublicWorldItem> Items,
    List<WorldRule> Rules);

public static class WorldProjections
{
    /// <summary>
    /// Player-safe projection of the world: drops DM-only fields (scene
    /// importance, NPC knows/doesNotKnow/notes, item notes, scene objects) so
    /// the client never receives unrevealed case facts.
    /// </summary>
    public static PublicWorld PublicWorld(WorldData world) => new(
        world.Maps.Select(m => new PublicWorldMap
        {
            Id = m.Id,
            Name = m.Name,
            Type = m.Type,
            Adventure = m.Adventure,
            Description = m.Description,
            Hub = m.Hub,
            Locations = m.Locations.Select(l => new PublicWorldLocation
            {
                Id = l.Id,
                Name = l.Name,
                Type = l.Type,
                Hub = l.Hub,
                X = l.X,
                Y = l.Y,
                W = l.W,
                H = l.H,
                StackWith = l.StackWith,
                Level = l.Level,
                Description = l.Description,
                Notes = l.Notes,
                Links = [.. l.Links],
            }).ToList(),
        }).ToList(),
        world.Npcs.Select(n => new PublicWorldNpc
        {
            Id = n.Id,
            Name = n.Name,
            Type = n.Type,
            Adventure = n.Adventure,
            Location = n.Location,
            Description = n.Description,
            Disposition = n.Disposition,
            PassivePerception = n.PassivePerception,
            Inventory = [.. n.Inventory],
            Wants = [.. n.Wants],
        }).ToList(),
        world.Items.Select(i => new PublicWorldItem
        {
            Id = i.Id,
            Name = i.Name,
            Type = i.Type,
            Location = i.Location,
            Description = i.Description,
        }).ToList(),
        world.Rules);
}

public static class WorldQueries
{
    public static WorldLocation? HubLocation(WorldMap map) =>
        map.Hub is null ? null : map.Locations.Find(l => l.Id == map.Hub);

    public static WorldLocation? LocationById(WorldMap map, string id) =>
        map.Locations.Find(l => l.Id == id);

    /// <summary>Scenes that belong to a location, ordered for the DM.</summary>
    public static List<WorldScene> ScenesForLocation(WorldMap? map, string? locationId)
    {
        if (map is null || locationId is null) return [];
        return map.Scenes
            .Where(s => s.Location == locationId)
            .OrderBy(s => s.Order)
            .ToList();
    }

    /// <summary>NPCs at a location.</summary>
    public static List<WorldNpc> NpcsForLocation(List<WorldNpc> npcs, string? locationId) =>
        locationId is null ? [] : npcs.Where(n => n.Location == locationId).ToList();

    /// <summary>DM context block for the current location: what is important, what the NPCs know.</summary>
    public static string FormatLocationContext(WorldMap? map, List<WorldNpc> npcs, string? locationId)
    {
        if (map is null || locationId is null) return "";
        var loc = map.Locations.Find(l => l.Id == locationId);
        if (loc is null) return "";
        var parts = new List<string>
        {
            $"Current location: {loc.Name} ({loc.Type}). {loc.Description}".Trim(),
        };

        var scenes = ScenesForLocation(map, locationId);
        if (scenes.Count > 0)
        {
            var lines = new List<string>
            {
                "What is important in this location (do not contradict, do not reveal secrets):",
            };
            lines.AddRange(scenes.Select(s =>
                $"- {s.Name}: {(s.Importance.Length > 0 ? s.Importance : s.Description.Length > 0 ? s.Description : "(no importance note)")}"));
            parts.Add(string.Join("\n", lines));
        }

        var here = NpcsForLocation(npcs, locationId);
        if (here.Count > 0)
        {
            var lines = new List<string>
            {
                "NPCs here — speak as they would, respecting what they know and don't know:",
            };
            lines.AddRange(here.Select(n =>
            {
                var knows = n.Knows.Count > 0 ? $"Knows: {string.Join("; ", n.Knows)}" : "Knows: (nothing)";
                var doesNotKnow = n.DoesNotKnow.Count > 0 ? $" Does NOT know: {string.Join("; ", n.DoesNotKnow)}" : "";
                return $"- {n.Name} ({n.Type}, {n.Location}): {n.Description} [{n.Disposition ?? "uncertain"}] {knows}{doesNotKnow}";
            }));
            parts.Add(string.Join("\n", lines));
        }

        return string.Join("\n\n", parts);
    }
}
