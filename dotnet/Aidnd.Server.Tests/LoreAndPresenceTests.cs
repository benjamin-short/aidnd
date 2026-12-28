namespace Aidnd.Server.Tests;

/// <summary>Port of the lore.ts + spritePresence.ts semantics.</summary>
public class LoreAndPresenceTests
{
    [Fact]
    public void RetrieveLore_RealDataDir_FindsStoryText()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
            dir = Directory.GetParent(dir)?.FullName;
        Assert.NotNull(dir);

        var chunks = LoreRetrieval.RetrieveLore(Path.Combine(dir!, "data"), "Marsa Vanily murder frost", topK: 2);
        Assert.NotEmpty(chunks);
        Assert.All(chunks, c => Assert.False(string.IsNullOrWhiteSpace(c.Text)));
        // sources are data-relative paths inside rules/story/lore
        Assert.All(chunks, c => Assert.DoesNotContain("..", c.Source));

        var context = LoreRetrieval.FormatLoreContext(chunks);
        Assert.Contains("---", context);
        Assert.All(chunks, c => Assert.Contains($"[{c.Source}]", context));
        Assert.Equal("", LoreRetrieval.FormatLoreContext([]));
    }

    [Fact]
    public void ScoreChunk_KeywordMatchCountsDistinctWords()
    {
        var dir = Path.Combine(Path.GetTempPath(), $"aidnd-lore-{Guid.NewGuid():N}");
        Directory.CreateDirectory(Path.Combine(dir, "lore"));
        try
        {
            File.WriteAllText(Path.Combine(dir, "lore", "a.md"), "The frost courier came at night.");
            var hits = LoreRetrieval.RetrieveLore(dir, "frost courier");
            Assert.Single(hits);
            // words <= 2 chars are filtered out entirely
            Assert.Empty(LoreRetrieval.RetrieveLore(dir, "at on"));
            Assert.Empty(LoreRetrieval.RetrieveLore(dir, "zebra"));
        }
        finally
        {
            Directory.Delete(dir, recursive: true);
        }
    }

    [Fact]
    public void SpritePresence_StaleEntriesExpire_SceneFilterWorks()
    {
        var now = 1_000_000L;
        var presence = new SpritePresence(() => now);
        presence.SetSpritePosition("s1", "u1", 10, 20);
        now += 1_000;
        presence.SetSpritePosition("s1", "u2", 30, 40, scene: "docks");

        Assert.Equal(2, presence.GetSpritePositions("s1").Count);
        Assert.Single(presence.GetSpritePositions("s1", "default"));
        Assert.Single(presence.GetSpritePositions("s1", "docks"));

        now += 6_000; // both stale (u1 last seen 7s ago)
        Assert.Empty(presence.GetSpritePositions("s1"));

        presence.SetSpritePosition("s1", "u1", 1, 1);
        presence.ClearSpritePosition("s1", "u1");
        Assert.Empty(presence.GetSpritePositions("s1"));
    }

    [Fact]
    public void SpritePresence_ClearUserSprites_CrossesSessions()
    {
        var presence = new SpritePresence();
        presence.SetSpritePosition("a", "u1", 0, 0);
        presence.SetSpritePosition("b", "u1", 0, 0);
        presence.SetSpritePosition("b", "u2", 0, 0);
        presence.ClearUserSprites("u1");
        Assert.Empty(presence.GetSpritePositions("a"));
        Assert.Single(presence.GetSpritePositions("b"));
    }
}