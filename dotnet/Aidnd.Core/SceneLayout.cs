using System.Text.Json;
using System.Text.Json.Serialization;
namespace Aidnd.Core;

/// <summary>
/// Port of the scene-layout model from src/server/sceneLayout.ts — the walkable
/// playfields ("data/scenes/&lt;locationId&gt;.json"). The schema is player-safe by
/// design (geometry, decorations, generic hotspot labels — never clue text);
/// the projection enforces a strict field whitelist. JSON parsing (parseLayout)
/// is a U2 persistence concern; the solid-default table ports now.
/// </summary>

public sealed class SceneWall
{
    /// <summary>Top-left corner in world pixels.</summary>
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public string? Color { get; set; }
}

public enum ScenePropKind
{
    Rect, Circle, Ellipse, Table, Rug, Fireplace, Bar, Shelf, Crate, Barrel,
    Stall, Tree, Fountain, Lamp, CrateStack, Ledge,
}

/// <summary>ScenePropKind serializes as its lowercase name ("rect", "crate-stack") — the TS contract.</summary>
public sealed class ScenePropKindConverter : JsonConverter<ScenePropKind>
{
    public override ScenePropKind Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        Enum.Parse<ScenePropKind>(reader.GetString().Replace("\u002D", ""), ignoreCase: true);

    public override void Write(Utf8JsonWriter writer, ScenePropKind value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value == ScenePropKind.CrateStack ? "crate-stack" : value.ToString().ToLowerInvariant());
}

/// <summary>Whether a prop kind blocks movement by default (SOLID_DEFAULTS).</summary>
public static class ScenePropDefaults
{
    public static bool IsSolid(ScenePropKind kind) => kind != ScenePropKind.Rug;
}

public sealed class SceneProp
{
    public string Id { get; set; } = "prop";
    [JsonConverter(typeof(ScenePropKindConverter))]
    public ScenePropKind Kind { get; set; }
    /// <summary>Center of the prop in world pixels.</summary>
    public double X { get; set; }
    public double Y { get; set; }
    /// <summary>Width/height for rect-ish props.</summary>
    public double? W { get; set; }
    public double? H { get; set; }
    /// <summary>Radius for circle/ellipse props.</summary>
    public double? R { get; set; }
    public string? Color { get; set; }
    /// <summary>Blocks movement (defaults to true for solid kinds).</summary>
    public bool? Solid { get; set; }
    /// <summary>Height in world px — props taller than ~40px can be climbed.</summary>
    public double? Height { get; set; }
    public string? Label { get; set; }

    /// <summary>Effective solidity: explicit flag wins, else the kind default.</summary>
    [JsonIgnore]
    public bool EffectiveSolid => Solid ?? ScenePropDefaults.IsSolid(Kind);
}

public enum SceneHotspotKind { Npc, Clue, Sign, Monster }

/// <summary>SceneHotspotKind serializes as its lowercase name ("npc", "monster") — the TS contract.</summary>
public sealed class SceneHotspotKindConverter : JsonConverter<SceneHotspotKind>
{
    public override SceneHotspotKind Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        Enum.Parse<SceneHotspotKind>(reader.GetString(), ignoreCase: true);

    public override void Write(Utf8JsonWriter writer, SceneHotspotKind value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.ToString().ToLowerInvariant());
}

public sealed class SceneHotspot
{
    public string Id { get; set; } = "hotspot";
    [JsonConverter(typeof(SceneHotspotKindConverter))]
    public SceneHotspotKind Kind { get; set; }
    /// <summary>References a world npc id, a mystery clue id, or a monster id.</summary>
    public string? RefId { get; set; }
    /// <summary>Monster ids that join a monster encounter (in addition to RefId).</summary>
    public List<string>? Group { get; set; }
    /// <summary>Fixed facing for placed NPCs/monsters: -1 left, 0 front, 1 right, 2 back.</summary>
    public int? Facing { get; set; }
    public double X { get; set; }
    public double Y { get; set; }
    /// <summary>Interaction radius in world pixels (default 40).</summary>
    public double? Radius { get; set; }
    /// <summary>Player-safe label drawn above the hotspot.</summary>
    public string Label { get; set; } = "Something here";
    /// <summary>Player-safe hint shown when the player is near (never a clue description).</summary>
    public string? Prompt { get; set; }
}

public sealed class SceneExit
{
    public string Id { get; set; } = "";
    /// <summary>Target location id — the walkable destination.</summary>
    public string To { get; set; } = "";
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
    public string Label { get; set; } = "";
}

public sealed class SceneFloor
{
    public string? Color { get; set; }
    public string? Pattern { get; set; }
}

public sealed class SceneSize
{
    public double Width { get; set; }
    public double Height { get; set; }
}

public sealed class SceneLayout
{
    /// <summary>Location id this playfield belongs to.</summary>
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// <summary>Full walkable world size — may exceed the viewport.</summary>
    public SceneSize Size { get; set; } = new() { Width = 800, Height = 520 };
    /// <summary>Canvas/viewport size; the camera follows the player when size &gt; viewport.</summary>
    public SceneSize? Viewport { get; set; }
    /// <summary>Where a player appears when entering this playfield.</summary>
    public Vec2? Spawn { get; set; }
    /// <summary>Where the DM stands (optional).</summary>
    public Vec2? Dm { get; set; }
    /// <summary>Ambient brightness 0 (pitch dark) … 1 (full daylight); default 1.</summary>
    public double? Light { get; set; }
    public SceneFloor Floor { get; set; } = new();
    public List<SceneWall> Walls { get; set; } = [];
    public List<SceneProp> Props { get; set; } = [];
    public List<SceneHotspot> Hotspots { get; set; } = [];
    public List<SceneExit> Exits { get; set; } = [];
}

public static class SceneLayoutProjections
{
    /// <summary>
    /// Player-safe projection. The layout schema is already player-safe by
    /// design (no clue descriptions, no DM notes); the projection enforces a
    /// strict field whitelist — every field is copied explicitly, so any future
    /// DM-only fields added to a layout file can never reach the client.
    /// </summary>
    public static SceneLayout PublicSceneLayout(SceneLayout layout) => new()
    {
        Id = layout.Id,
        Name = layout.Name,
        Size = new SceneSize { Width = layout.Size.Width, Height = layout.Size.Height },
        Viewport = layout.Viewport is { } v ? new SceneSize { Width = v.Width, Height = v.Height } : null,
        Spawn = layout.Spawn is { } s ? new Vec2(s.X, s.Y) : null,
        Dm = layout.Dm is { } d ? new Vec2(d.X, d.Y) : null,
        Light = layout.Light,
        Floor = new SceneFloor { Color = layout.Floor.Color, Pattern = layout.Floor.Pattern },
        Walls = layout.Walls.Select(w => new SceneWall
        {
            X = w.X, Y = w.Y, W = w.W, H = w.H, Color = w.Color,
        }).ToList(),
        Props = layout.Props.Select(p => new SceneProp
        {
            Id = p.Id, Kind = p.Kind, X = p.X, Y = p.Y, W = p.W, H = p.H, R = p.R,
            Color = p.Color, Solid = p.Solid, Height = p.Height, Label = p.Label,
        }).ToList(),
        Hotspots = layout.Hotspots.Select(h => new SceneHotspot
        {
            Id = h.Id, Kind = h.Kind, RefId = h.RefId,
            Group = h.Group is { Count: > 0 } ? [.. h.Group] : null,
            Facing = h.Facing, X = h.X, Y = h.Y, Radius = h.Radius,
            Label = h.Label, Prompt = h.Prompt,
        }).ToList(),
        Exits = layout.Exits.Select(e => new SceneExit
        {
            Id = e.Id, To = e.To, X = e.X, Y = e.Y, W = e.W, H = e.H, Label = e.Label,
        }).ToList(),
    };
}