using System.Text.Json;

namespace Aidnd.Core.Tests;

/// <summary>
/// Parity tests for world.ts projections and queries — mirroring the
/// world/mystery assertions of test-projections.ts with synthetic data.
/// The C# projections build brand-new whitelist objects, so DM-only fields
/// are structurally undroppable-by-construction; the JSON leak-guard test
/// verifies that at runtime the way the TS suite smuggles fields in.
/// </summary>
public class WorldProjectionsTests
{
    private const string Secret = "the ledger page names the Sky Warden captain";

    private static WorldData SyntheticWorld() => new()
    {
        Maps =
        [
            new WorldMap
            {
                Id = "aethrehaven",
                Name = "Aetherhaven",
                Type = "city",
                Adventure = "murder",
                Description = "A port city.",
                Hub = "kettle",
                Locations =
                [
                    new WorldLocation
                    {
                        Id = "kettle", Name = "The Twisted Tea Kettle", Type = "tavern", Hub = true,
                        X = 0.5, Y = 0.5, W = 0.24, H = 0.2,
                        Description = "A crooked tavern.", Notes = "DM note: basement cellar.",
                        Links = ["market"],
                    },
                    new WorldLocation { Id = "market", Name = "Market Square", Type = "plaza", X = 0.72, Y = 0.35, Links = ["kettle"] },
                ],
                Scenes =
                [
                    new WorldScene
                    {
                        Id = "s1", Location = "kettle", Name = "The tavern floor", Type = "scene",
                        Description = "Rain on stained glass.", Importance = Secret, Order = 1,
                    },
                    new WorldScene { Id = "s0", Location = "kettle", Name = "Cellar", Importance = "", Order = 0 },
                ],
            },
        ],
        Npcs =
        [
            new WorldNpc
            {
                Id = "innkeeper", Name = "Rhea", Type = "npc", Location = "kettle",
                Description = "The innkeep.", Disposition = "friendly", PassivePerception = 12,
                Inventory = ["Coin Purse"], Wants = ["Room Keys"],
                Knows = ["the courier came at night"], DoesNotKnow = [Secret], Notes = "DM note",
            },
        ],
        Items =
        [
            new WorldItem
            {
                Id = "ledger", Name = "Marsa's Ledger", Type = "quest", Location = "kettle",
                Description = "A crystal merchant's ledger.", Notes = Secret,
            },
        ],
        Rules = [new WorldRule("combat.md", "Melee reach is 6 ft.")],
    };

    [Fact]
    public void PublicWorld_MapsCarryPublicFieldsOnly()
    {
        var pub = WorldProjections.PublicWorld(SyntheticWorld());
        var map = pub.Maps[0];
        Assert.Equal("aethrehaven", map.Id);
        Assert.Equal("murder", map.Adventure);
        Assert.Equal("kettle", map.Hub);
        Assert.Equal(2, map.Locations.Count);
        // scenes are structurally absent from PublicWorldMap
        var loc = map.Locations[0];
        Assert.True(loc.Hub);
        Assert.Equal(0.24, loc.W);
        Assert.Equal("DM note: basement cellar.", loc.Notes); // location notes stay public (TS parity)
        Assert.Equal(["market"], loc.Links);
    }

    [Fact]
    public void PublicWorld_DropsNpcAndItemDmFields()
    {
        var pub = WorldProjections.PublicWorld(SyntheticWorld());
        var npc = pub.Npcs[0];
        Assert.Equal(12, npc.PassivePerception);
        Assert.Equal(["Coin Purse"], npc.Inventory);
        Assert.Equal(["Room Keys"], npc.Wants);
        // knows / doesNotKnow / notes structurally absent from PublicWorldNpc

        var item = pub.Items[0];
        Assert.Equal("A crystal merchant's ledger.", item.Description);
        // notes structurally absent from PublicWorldItem
    }

    [Fact]
    public void PublicWorld_SerializedFormLeaksNoSecrets()
    {
        // The runtime twin of the TS smuggle test: serialize the projection and
        // prove no DM-only field name or secret string survives.
        var json = JsonSerializer.Serialize(WorldProjections.PublicWorld(SyntheticWorld()));
        Assert.DoesNotContain(Secret, json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("importance", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("doesNotKnow", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("knows", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("courier came at night", json, StringComparison.OrdinalIgnoreCase);
        // rules content passes through untouched
        Assert.Contains("Melee reach is 6 ft.", json);
    }

    [Fact]
    public void Queries_HubLocationAndLookup()
    {
        var map = SyntheticWorld().Maps[0];
        Assert.Equal("kettle", WorldQueries.HubLocation(map)!.Id);
        Assert.Equal("Market Square", WorldQueries.LocationById(map, "market")!.Name);
        Assert.Null(WorldQueries.LocationById(map, "nowhere"));

        var noHub = new WorldMap { Hub = null };
        Assert.Null(WorldQueries.HubLocation(noHub));
    }

    [Fact]
    public void Queries_ScenesForLocation_SortsByOrder()
    {
        var map = SyntheticWorld().Maps[0];
        var scenes = WorldQueries.ScenesForLocation(map, "kettle");
        Assert.Equal(["s0", "s1"], scenes.Select(s => s.Id));
        Assert.Empty(WorldQueries.ScenesForLocation(map, "market"));
        Assert.Empty(WorldQueries.ScenesForLocation(null, "kettle"));
        Assert.Empty(WorldQueries.ScenesForLocation(map, null));
    }

    [Fact]
    public void Queries_NpcsForLocation()
    {
        var world = SyntheticWorld();
        Assert.Single(WorldQueries.NpcsForLocation(world.Npcs, "kettle"));
        Assert.Empty(WorldQueries.NpcsForLocation(world.Npcs, "market"));
        Assert.Empty(WorldQueries.NpcsForLocation(world.Npcs, null));
    }

    [Fact]
    public void FormatLocationContext_DmViewIncludesImportanceAndKnowledge()
    {
        var world = SyntheticWorld();
        var context = WorldQueries.FormatLocationContext(world.Maps[0], world.Npcs, "kettle");
        Assert.Contains("Current location: The Twisted Tea Kettle (tavern). A crooked tavern.", context);
        Assert.Contains(Secret, context); // DM sees scene importance
        Assert.Contains("Rhea (npc, kettle)", context);
        Assert.Contains("Knows: the courier came at night", context);
        Assert.Contains($"Does NOT know: {Secret}", context);
        Assert.Contains("[friendly]", context);

        Assert.Equal("", WorldQueries.FormatLocationContext(null, world.Npcs, "kettle"));
        Assert.Equal("", WorldQueries.FormatLocationContext(world.Maps[0], world.Npcs, "ghost-room"));
    }

    [Fact]
    public void FormatLocationContext_FallsBackWhenNoImportance()
    {
        var map = new WorldMap
        {
            Locations = [new WorldLocation { Id = "x", Name = "X", Type = "t", Description = "d" }],
            Scenes = [new WorldScene { Id = "s", Location = "x", Name = "S", Description = "scene desc", Importance = "", Order = 0 }],
        };
        var context = WorldQueries.FormatLocationContext(map, [], "x");
        Assert.Contains("- S: scene desc", context);
    }
}
