using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// DataStore tests against the REAL data/ directory — the C# twin of
/// scripts/test-projections.ts, which asserts the same things about the same
/// files (world projections leak no secrets, mystery projection gates clues,
/// scene layouts stay player-safe).
/// </summary>
public class DataStoreTests
{
    private static DataStore RealStore()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
            dir = Directory.GetParent(dir)?.FullName;
        Assert.NotNull(dir);
        return new DataStore(new AppConfig(dir));
    }

    [Fact]
    public void LoadWorld_ReadsTheRealAetherhaven()
    {
        var world = RealStore().LoadWorld();
        var map = world.Maps.Find(m => m.Id == "aethrehaven");
        Assert.NotNull(map);
        // the shipped map carries no adventure field — loaders keep it null
        Assert.Null(map!.Adventure);
        Assert.NotNull(WorldQueries.HubLocation(map!));
        Assert.Contains(map.Locations, l => l.Id == "twisted-tea-kettle");
        Assert.NotEmpty(world.Rules); // data/rules/*.md
        Assert.Contains(world.Rules, r => r.Name.EndsWith(".md"));
    }

    [Fact]
    public void PublicWorld_LeaksNoDmFields_OverRealData()
    {
        // test-projections.ts lines 20-42, over the real files
        var world = RealStore().LoadWorld();
        var pub = WorldProjections.PublicWorld(world);
        var json = JsonSerializer.Serialize(pub, JsonContract.Options);
        Assert.DoesNotContain("importance", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("doesNotKnow", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("\"knows\"", json);
        Assert.DoesNotContain("\"scenes\"", json);
        // NPC/item notes are DM-only; location notes are public (TS parity:
        // publicWorld copies l.notes through), so check the types structurally.
        Assert.DoesNotContain("\"notes\"", JsonSerializer.Serialize(pub.Npcs));
        Assert.DoesNotContain("\"notes\"", JsonSerializer.Serialize(pub.Items));
        Assert.Null(typeof(PublicWorldNpc).GetProperty("Notes"));
        Assert.Null(typeof(PublicWorldItem).GetProperty("Notes"));
        // PublicWorldMap structurally has no Scenes member at all
        Assert.Null(typeof(PublicWorldMap).GetProperty("Scenes"));
    }

    [Fact]
    public void RealNpcs_CarryKnowsListsIntoTheDmContext()
    {
        var world = RealStore().LoadWorld();
        var innkeeper = world.Npcs.Find(n => n.Id == "innkeeper");
        Assert.NotNull(innkeeper);
        Assert.NotEmpty(innkeeper!.Knows);
        Assert.NotEmpty(innkeeper.DoesNotKnow);
        var context = WorldQueries.FormatLocationContext(
            world.Maps.Find(m => m.Locations.Any(l => l.Id == innkeeper.Location)),
            world.Npcs, innkeeper.Location);
        Assert.Contains(innkeeper.Knows[0], context);
        Assert.Contains(innkeeper.DoesNotKnow[0], context);
    }

    [Fact]
    public void LoadMystery_RealCase_Structure()
    {
        var mystery = RealStore().LoadMystery("marsa-vanily");
        Assert.NotNull(mystery);
        Assert.NotEmpty(mystery!.Clues);
        Assert.NotEmpty(mystery.Npcs);
        Assert.NotEmpty(mystery.Secrets);

        var listed = RealStore().ListMysteries();
        Assert.Contains(listed, m => m.Id == "marsa-vanily");
    }

    [Fact]
    public void PublicMystery_OverRealData_GatesSecretsAndClues()
    {
        // test-projections.ts lines 50-71 over the real case
        var mystery = RealStore().LoadMystery("marsa-vanily")!;
        var pub = MysteryProjections.PublicMystery(mystery, []);
        Assert.All(pub.Secrets, s => Assert.DoesNotContain("revealToPlayer",
            JsonSerializer.Serialize(s).ToLowerInvariant()));
        // unrevealed secrets never surface
        var unrevealed = mystery.Secrets.Where(s => !s.RevealToPlayer).Select(s => s.Description);
        var pubJson = JsonSerializer.Serialize(pub, JsonContract.Options);
        foreach (var secret in unrevealed)
        {
            if (secret.Length > 0) Assert.DoesNotContain(secret, pubJson);
        }
        // undiscovered clues carry no description or tags
        Assert.All(pub.Clues, c =>
        {
            Assert.False(c.Found);
            Assert.Null(c.Description);
            Assert.Empty(c.Tags);
        });

        var all = MysteryProjections.PublicMystery(mystery, mystery.Clues.Select(c => c.Id).ToList());
        Assert.All(all.Clues, c => Assert.NotNull(c.Description));
    }

    [Fact]
    public void LoadMonsterStats_RealGoblin_AndMissingIsNull()
    {
        var store = RealStore();
        var goblin = store.LoadMonsterStats("goblin");
        Assert.NotNull(goblin);
        Assert.Equal("Goblin", goblin!.Name);
        Assert.InRange(goblin.Hp, 1, 30);
        Assert.Null(store.LoadMonsterStats("tarrasque"));
    }

    [Fact]
    public void SceneLayouts_ParseAndCache()
    {
        var sceneStore = new SceneStore(RealConfig());
        var tavern = sceneStore.LoadSceneLayout("twisted-tea-kettle");
        Assert.NotNull(tavern);
        Assert.Equal("twisted-tea-kettle", tavern!.Id);
        Assert.NotEmpty(tavern.Walls);
        Assert.NotEmpty(tavern.Props);
        Assert.NotEmpty(tavern.Hotspots);
        Assert.NotEmpty(tavern.Exits);
        // prompts/labels are player-safe: no clue or secret text
        var mystery = RealStore().LoadMystery("marsa-vanily")!;
        var forbidden = mystery.Clues.Select(c => c.Description)
            .Concat(mystery.Secrets.Select(s => s.Description)).Where(f => f.Length > 0).ToList();
        foreach (var h in tavern.Hotspots)
        {
            foreach (var text in new[] { h.Label, h.Prompt })
            {
                if (text is null) continue;
                Assert.All(forbidden, f => Assert.DoesNotContain(f, text));
            }
        }

        // mtime cache: the second load returns the same instance
        Assert.Same(tavern, sceneStore.LoadSceneLayout("twisted-tea-kettle"));
        Assert.Null(sceneStore.LoadSceneLayout("no-such-place"));
    }

    [Fact]
    public void LoadNpc_RealInnkeeper_WorldFile()
    {
        var npc = RealStore().LoadNpc("innkeeper");
        Assert.NotNull(npc);
        Assert.Equal("innkeeper", npc!.Id);
        Assert.NotEmpty(npc.Knows);
        // the leak guard sees the real doesNotKnow list
        if (npc.DoesNotKnow.Count > 0)
        {
            Assert.NotNull(NpcChat.LeaksSecret(npc, $"Tell me about {npc.DoesNotKnow[0]}."));
        }
        Assert.Null(RealStore().LoadNpc("nobody-here"));
    }

    [Fact]
    public void LoadCurrentSession_ReadsThePointerFile()
    {
        // data/saves/current.txt exists in the repo; loading must normalize it
        var session = new SaveStore(RealConfig()).LoadCurrentSession();
        Assert.NotNull(session);
        Assert.Contains(session!.Status, new[] { "lobby", "playing", "ended" });
    }

    private static AppConfig RealConfig()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
            dir = Directory.GetParent(dir)?.FullName;
        return new AppConfig(dir!);
    }
}