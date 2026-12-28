namespace Aidnd.Core.Tests;

/// <summary>
/// Parity tests for mystery.ts — mirroring the mystery assertions of
/// test-projections.ts with synthetic data.
/// </summary>
public class MysteryProjectionsTests
{
    private static Mystery SyntheticMystery() => new()
    {
        Id = "marsa-vanily",
        Title = "The Murder of Marsa Vanily",
        Location = "aethrehaven",
        Status = "active",
        Summary = "A death in the Twisted Tea Kettle — no wound, only frost.",
        Clues =
        [
            new MysteryClue { Id = "frost", Name = "Crystalline Frost Residue", Description = "Frost magic killed her", Location = "kettle", Tags = ["frost", "magic"] },
            new MysteryClue { Id = "ledger", Name = "Missing Ledger Page", Description = "One page is missing", Location = "kettle", Tags = ["ledger"] },
            new MysteryClue { Id = "courier", Name = "Courier Sighting", Description = "A Shadow Clan courier was seen", Location = "docks", Tags = [] },
        ],
        Npcs =
        [
            new MysteryNpc { Id = "innkeeper", Name = "Rhea", Role = "innkeep", Location = "kettle", Description = "Saw everything.", Disposition = "friendly" },
        ],
        Secrets =
        [
            new MysterySecret { Id = "courier-suspect", Description = "the courier is the killer", RevealToPlayer = false },
            new MysterySecret { Id = "warden-captain", Description = "the ledger page names the Sky Warden captain", RevealToPlayer = true },
            new MysterySecret { Id = "frost-method", Description = "how the frost works", RevealToPlayer = false },
        ],
    };

    [Fact]
    public void PublicMystery_WithholdsUnrevealedSecrets()
    {
        var pub = MysteryProjections.PublicMystery(SyntheticMystery(), ["frost"]);
        // test-projections.ts: only revealToPlayer:true secrets survive
        Assert.Single(pub.Secrets);
        Assert.Equal("warden-captain", pub.Secrets[0].Id);
        Assert.DoesNotContain("courier-suspect", pub.Secrets.Select(s => s.Id));
        Assert.DoesNotContain("frost-method", pub.Secrets.Select(s => s.Id));
        // and the secret property itself is gone
        var json = System.Text.Json.JsonSerializer.Serialize(pub);
        Assert.DoesNotContain("revealToPlayer", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("courier is the killer", json, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void PublicMystery_ClueDescriptionsOnlyWhenFound()
    {
        var pub = MysteryProjections.PublicMystery(SyntheticMystery(), ["frost"]);
        var frost = pub.Clues.First(c => c.Id == "frost");
        Assert.True(frost.Found);
        Assert.Equal("Frost magic killed her", frost.Description);
        Assert.Equal(["frost", "magic"], frost.Tags);

        var ledger = pub.Clues.First(c => c.Id == "ledger");
        Assert.False(ledger.Found);
        Assert.Null(ledger.Description); // undiscovered clues carry no description
        Assert.Empty(ledger.Tags); // ...and no tags

        // fully-discovered case: everything present
        var all = MysteryProjections.PublicMystery(SyntheticMystery(), ["frost", "ledger", "courier"]);
        Assert.All(all.Clues, c =>
        {
            Assert.True(c.Found);
            Assert.NotNull(c.Description);
        });
    }

    [Fact]
    public void PublicMystery_CopiesNpcsAndHeader()
    {
        var pub = MysteryProjections.PublicMystery(SyntheticMystery(), []);
        Assert.Equal("The Murder of Marsa Vanily", pub.Title);
        Assert.Equal("active", pub.Status);
        Assert.Single(pub.Npcs);
        Assert.Equal("Rhea", pub.Npcs[0].Name);
        Assert.All(pub.Clues, c => Assert.False(c.Found));
    }

    [Fact]
    public void FormatMysteryContext_DmSeesEverything()
    {
        var mystery = SyntheticMystery();
        var context = MysteryRules.FormatMysteryContext(mystery, ["frost"]);
        Assert.Contains("Mystery: The Murder of Marsa Vanily", context);
        Assert.Contains("Known to the player:", context);
        Assert.Contains("Crystalline Frost Residue: Frost magic killed her", context);
        // unknown clues and secrets are present for the DM, marked SECRETS
        Assert.Contains("Missing Ledger Page: One page is missing", context);
        Assert.Contains("SECRETS", context);
        Assert.Contains("the courier is the killer", context);
        Assert.Contains("Rhea (innkeep, kettle): Saw everything. [friendly]", context);

        var none = MysteryRules.FormatMysteryContext(mystery, []);
        Assert.Contains("(no clues known yet)", none);
    }

    [Fact]
    public void FormatMysteryForPlayer_OnlyDiscovery()
    {
        var mystery = SyntheticMystery();
        var summary = MysteryRules.FormatMysteryForPlayer(mystery, ["frost", "courier"]);
        Assert.Contains("Clues known: 2/3", summary);
        Assert.Contains("Crystalline Frost Residue", summary);
        Assert.Contains("Courier Sighting", summary);
        Assert.DoesNotContain("Missing Ledger Page", summary); // unknown clue name withheld
        // revealed secret appears; unrevealed ones never do
        Assert.Contains("Known to you:", summary);
        Assert.Contains("the ledger page names the Sky Warden captain", summary);
        Assert.DoesNotContain("the courier is the killer", summary);
        Assert.DoesNotContain("how the frost works", summary);

        // no secrets revealed → no "Known to you" section
        var bare = MysteryRules.FormatMysteryForPlayer(
            new Mystery { Title = "T", Status = "s", Clues = [], Secrets = [] }, []);
        Assert.DoesNotContain("Known to you:", bare);
    }
}
