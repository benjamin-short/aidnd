namespace Aidnd.Core.Tests;

/// <summary>Parity tests for spells.ts — slots, upcasting, DCs, known lists.</summary>
public class SpellsTests
{
    [Fact]
    public void KnownSpells_SplitByClass()
    {
        var mage = Spells.KnownSpells("Mage").Select(s => s.Id).ToArray();
        Assert.Contains("fire-bolt", mage);
        Assert.Contains("fireball", mage);
        Assert.Contains("burning-hands", mage);
        Assert.Contains("scorching-ray", mage);
        Assert.DoesNotContain("cure-wounds", mage);
        Assert.DoesNotContain("bless", mage);

        var cleric = Spells.KnownSpells("Cleric").Select(s => s.Id).ToArray();
        Assert.Contains("sacred-flame", cleric);
        Assert.Contains("bless", cleric);
        Assert.Contains("hold-person", cleric);
        Assert.DoesNotContain("fireball", cleric);
    }

    [Fact]
    public void Slots_SpendAndBest()
    {
        var c = new Character
        {
            SpellSlots = new Dictionary<string, int> { ["1"] = 2, ["2"] = 1 },
        };
        Assert.True(Spells.HasSlot(c, 1));
        Assert.True(Spells.HasSlot(c, 2));
        Assert.False(Spells.HasSlot(c, 3));
        Assert.Equal(2, Spells.BestSlot(c, 3)); // highest available

        Assert.True(Spells.SpendSlot(c, 2));
        Assert.False(Spells.HasSlot(c, 2));
        Assert.Equal(1, Spells.BestSlot(c, 3));

        Assert.True(Spells.SpendSlot(c, 1));
        Assert.True(Spells.SpendSlot(c, 1));
        Assert.False(Spells.SpendSlot(c, 1)); // nothing left
        Assert.Equal(0, Spells.BestSlot(c, 3));
    }

    [Fact]
    public void SpellAttackModAndDC_ClericUsesWis_OtherUsesInt()
    {
        var cleric = new Character
        {
            CharClass = "Cleric",
            Level = 1,
            Stats = new AbilityScores { Wis = 16 },
        };
        Assert.Equal(3, Spells.SpellcastingAbilityMod(cleric));
        Assert.Equal(5, Spells.SpellAttackMod(cleric)); // 3 + proficiency 2
        Assert.Equal(13, Spells.SpellSaveDC(cleric)); // 8 + 3 + 2

        var mage = new Character
        {
            CharClass = "Mage",
            Level = 5,
            Stats = new AbilityScores { Int = 16, Wis = 18 }, // WIS ignored
        };
        Assert.Equal(3, Spells.SpellcastingAbilityMod(mage));
        Assert.Equal(6, Spells.SpellAttackMod(mage)); // 3 + proficiency 3 at level 5
        Assert.Equal(14, Spells.SpellSaveDC(mage));
    }

    [Fact]
    public void SpellDamage_UpcastsBySlotLevel()
    {
        var fireball = Spells.ById["fireball"]; // level 3, 8d6, +1d6 per slot above
        Assert.Equal((8, 6), Spells.SpellDamage(fireball, 3, new FixedRandom(0.999)).Dice);
        var upcast = Spells.SpellDamage(fireball, 5, new FixedRandom(0.999));
        Assert.Equal((10, 6), upcast.Dice);
        Assert.Equal(60, upcast.Total); // 10 × 6

        // Burning Hands has no perSlotAbove — extra slots change nothing
        var burning = Spells.ById["burning-hands"];
        Assert.Equal((3, 6), Spells.SpellDamage(burning, 3, new FixedRandom(0)).Dice);
    }

    [Fact]
    public void SpellHeal_AddsDicePerSlotAndMod()
    {
        var cure = Spells.ById["cure-wounds"]; // 1d8 +1 per slot above, + WIS mod
        // FixedRandom(0.5): every d8 rolls 5
        var baseCast = Spells.SpellHeal(cure, 1, 3, new FixedRandom(0.5));
        Assert.Single(baseCast.Rolls);
        Assert.Equal(8, baseCast.Total); // 5 + 3

        var upcast = Spells.SpellHeal(cure, 3, 3, new FixedRandom(0.5));
        Assert.Equal(3, upcast.Rolls.Length);
        Assert.Equal(18, upcast.Total); // 15 + 3
    }

    [Fact]
    public void RestoreSlots_RefillsToLevelMaxima()
    {
        var mage = new Character
        {
            CharClass = "Mage",
            Level = 3,
            SpellSlots = new Dictionary<string, int> { ["1"] = 0, ["2"] = 0 },
        };
        Spells.RestoreSlots(mage);
        Assert.Equal(4, mage.SpellSlots!["1"]);
        Assert.Equal(3, mage.SpellSlots!["2"]);
        Assert.Equal(2, mage.SpellSlots!["3"]);
    }

    [Fact]
    public void RestoreSlots_NonCasterUntouched()
    {
        var fighter = new Character { CharClass = "Fighter" };
        Assert.Same(fighter, Spells.RestoreSlots(fighter));
        Assert.Null(fighter.SpellSlots);
    }

    [Fact]
    public void MaxSlots_TableAndUnknownClass()
    {
        Assert.Empty(Spells.MaxSlots("Fighter", 3));
        var cleric2 = Spells.MaxSlots("Cleric", 2);
        Assert.Equal(3, cleric2["1"]);
        Assert.Equal(2, cleric2["2"]);
        Assert.False(cleric2.ContainsKey("3"));
    }

    [Fact]
    public void Catalog_ShapeMatchesTs()
    {
        Assert.Equal(10, Spells.Catalog.Length);
        var bless = Spells.ById["bless"];
        Assert.True(bless.Concentration);
        Assert.Equal(SpellKind.Auto, bless.Kind);
        Assert.Equal("cleric", bless.Classes[0]);

        var holdPerson = Spells.ById["hold-person"];
        Assert.Equal(ConditionId.Grappled, holdPerson.Condition!.Id);
        Assert.Equal(3, holdPerson.Condition.Rounds);
        Assert.True(holdPerson.Concentration);
    }

    [Fact]
    public void SavingThrow_FoldsAdvantageIn()
    {
        var result = Spells.SavingThrow(2, advantage: true, rng: new SequenceRandom(0.05, 0.95));
        Assert.Equal(2, result.Rolls.Length);
        Assert.Equal(20, result.Natural); // keeps the higher die (1 + floor(0.95*20) = 20)
        Assert.Equal(22, result.Total);
    }
}
