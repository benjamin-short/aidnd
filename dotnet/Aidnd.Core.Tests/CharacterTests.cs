namespace Aidnd.Core.Tests;

/// <summary>Parity tests for the pure parts of character.ts.</summary>
public class CharacterTests
{
    [Fact]
    public void Build_FillsEveryDefault()
    {
        var c = CharacterFactory.Build(new CharacterInput());
        Assert.Equal("Unnamed", c.Name);
        Assert.Equal("Human", c.Race);
        Assert.Equal("Fighter", c.CharClass);
        Assert.Equal(10, c.Hp);
        Assert.Equal(10, c.MaxHp);
        Assert.Equal(10, c.Ac); // no gear: legacy sheet AC kept
        Assert.Equal(0, c.AttackBonus);
        Assert.Equal((1, 6), c.DamageDice);
        Assert.Equal(1, c.Level);
        Assert.Equal(0, c.Xp);
        Assert.Equal(25, c.Gold);
        Assert.Null(c.SpellSlots); // Fighter is no caster
        Assert.Empty(c.Skills);
        Assert.Empty(c.Inventory);
        Assert.Null(c.Equipped);
    }

    [Fact]
    public void Build_AutoEquipsRecognizableInventory()
    {
        var c = CharacterFactory.Build(new CharacterInput
        {
            Inventory = ["longsword", "Shield", "traveler's pack"],
        });
        Assert.Equal("longsword", c.Equipped!.Weapon);
        Assert.Equal("Shield", c.Equipped.Shield);
        Assert.Null(c.Equipped.Armor);
        // Gear-driven: no armor → 10 + dexMod(0) + shield 2
        Assert.Equal(12, c.Ac);
        // proficiency 2 + strMod 0
        Assert.Equal(2, c.AttackBonus);
        Assert.Equal((1, 8), c.DamageDice);
    }

    [Fact]
    public void Build_VersatileWeaponUsesTwoHandedDiceWithoutShield()
    {
        var withShield = CharacterFactory.Build(new CharacterInput { Inventory = ["Longsword", "Shield"] });
        Assert.Equal((1, 8), withShield.DamageDice);

        var twoHanded = CharacterFactory.Build(new CharacterInput { Inventory = ["Longsword"] });
        Assert.Equal((1, 10), twoHanded.DamageDice);
    }

    [Fact]
    public void Build_MergesPartialStatsOverTens()
    {
        var c = CharacterFactory.Build(new CharacterInput { Stats = new AbilityScores { Dex = 18 } });
        Assert.Equal(18, c.Stats.Dex);
        Assert.Equal(10, c.Stats.Str);
        Assert.Equal(10, c.Stats.Con);
    }

    [Theory]
    [InlineData("Mage", 1, new[] { "1" })]
    [InlineData("Mage", 3, new[] { "1", "2", "3" })]
    [InlineData("Cleric", 2, new[] { "1", "2" })]
    [InlineData("Fighter", 3, new string[0])]
    public void SpellSlotsFor_TableShape(string charClass, int level, string[] expectedKeys)
    {
        var slots = CharacterFactory.SpellSlotsFor(charClass, level);
        if (expectedKeys.Length == 0)
        {
            Assert.Null(slots); // non-casters get none
            return;
        }
        Assert.NotNull(slots);
        Assert.Equal(expectedKeys.OrderBy(x => x), slots.Keys.OrderBy(x => x));
    }

    [Fact]
    public void SpellSlotsFor_ClampsLevelAndIsCaseInsensitive()
    {
        var lvl3 = CharacterFactory.SpellSlotsFor("Mage", 3)!;
        Assert.Equal(4, lvl3["1"]);
        Assert.Equal(3, lvl3["2"]);
        Assert.Equal(2, lvl3["3"]);

        // level clamped to 1..5
        var lvl9 = CharacterFactory.SpellSlotsFor("mage", 9)!;
        Assert.Equal(4, lvl9["1"]);
        Assert.Equal(3, lvl9["2"]);
        Assert.Equal(3, lvl9["3"]); // level-5 column

        var lvl0 = CharacterFactory.SpellSlotsFor("MAGE", 0)!;
        Assert.Equal(2, lvl0["1"]); // level-1 column
    }

    [Fact]
    public void CreateCharacter_DwarfFighter_RollsAndDerives()
    {
        // FixedRandom(0.5): every d6 rolls 4 → 4d6 drop lowest = 12 per ability
        var c = CharacterFactory.CreateCharacter("  ", "Dwarf", "Fighter", rng: new FixedRandom(0.5));
        Assert.Equal("Wanderer", c.Name); // blank name falls back
        Assert.Equal(13, c.Stats.Str); // 12 + dwarf 1
        Assert.Equal(14, c.Stats.Con); // 12 + dwarf 2
        Assert.Equal(16, c.Hp); // 12 + conMod(2) * 2
        Assert.Equal(16, c.MaxHp);
        // Fighter kit: Longsword, Shield, Chain Shirt → gear-driven AC 13 + dex(1) + 2
        Assert.Equal(16, c.Ac);
        Assert.Equal(3, c.AttackBonus); // proficiency 2 + strMod 1
        Assert.Equal((1, 8), c.DamageDice);
        Assert.Contains("Chain Shirt", c.Inventory);
    }

    [Fact]
    public void CreateCharacter_PartialStatsDoNotPoisonDerived()
    {
        // TS comment: { dex: 16 } must not poison con/str-derived numbers
        var c = CharacterFactory.CreateCharacter("Ada", "Human", "Mage",
            stats: new AbilityScores { Dex = 16 });
        Assert.Equal(6, c.MaxHp); // mage base 6 + conMod(0) * 2
        Assert.Equal(13, c.Ac); // no armor: 10 + dexMod 3
        Assert.Equal("Ada", c.Name);
    }

    [Fact]
    public void CreateCharacter_TrimsName()
    {
        Assert.Equal("Ada", CharacterFactory.CreateCharacter("  Ada  ").Name);
        Assert.Equal("Wanderer", CharacterFactory.CreateCharacter("   ").Name);
    }

    [Fact]
    public void RollStats_FixedHighRollsPlusRaceBonus()
    {
        // FixedRandom(0.999): every d6 rolls 6 → 4d6 drop lowest = 18
        var elf = CharacterFactory.RollStats("Elf", new FixedRandom(0.999));
        Assert.Equal(18, elf.Str);
        Assert.Equal(20, elf.Dex); // +2
        Assert.Equal(19, elf.Int); // +1
        Assert.Equal(18, elf.Con);

        var human = CharacterFactory.RollStats("Human", new FixedRandom(0.999));
        Assert.Equal(18, human.Dex); // no bonus
    }

    [Fact]
    public void RollStats_StayInBounds()
    {
        var rng = new Random(99);
        for (var i = 0; i < 200; i++)
        {
            var stats = CharacterFactory.RollStats("Orc", rng);
            Assert.InRange(stats.Str, 3, 20); // 4d6 drop lowest (3-18) + orc 2
            Assert.InRange(stats.Con, 3, 19);
            Assert.InRange(stats.Dex, 3, 18);
        }
    }

    [Fact]
    public void DefaultHero_MatchesTsFixture()
    {
        var hero = CharacterFactory.DefaultHero();
        Assert.Equal("Hero", hero.Name);
        Assert.Equal("Human", hero.Race);
        Assert.Equal("Fighter", hero.CharClass);
        Assert.Equal(12, hero.Hp);
        Assert.Equal(12, hero.MaxHp);
        // longsword + shield, no armor: 10 + dexMod(14 → 2) + 2
        Assert.Equal(14, hero.Ac);
        // proficiency 2 + strMod(15 → 2) — gear-derived, overrides the stored 3
        Assert.Equal(4, hero.AttackBonus);
        Assert.Equal((1, 8), hero.DamageDice);
        Assert.Equal(25, hero.Gold);
    }

    [Fact]
    public void ClassBase_MatchesTsTable()
    {
        Assert.Equal(new ClassBase(12, 14, (1, 8), 3, "Fighter"), CharacterFactory.ClassBase["Fighter"]);
        Assert.Equal(new ClassBase(9, 13, (1, 6), 3, "Rogue"), CharacterFactory.ClassBase["Rogue"]);
        Assert.Equal(new ClassBase(6, 12, (1, 6), 2, "Mage"), CharacterFactory.ClassBase["Mage"]);
        Assert.Equal(new ClassBase(10, 13, (1, 8), 2, "Cleric"), CharacterFactory.ClassBase["Cleric"]);
    }

    [Fact]
    public void RaceBase_MatchesTsTable()
    {
        Assert.Empty(CharacterFactory.RaceBase["Human"]);
        Assert.Equal(2, CharacterFactory.RaceBase["Elf"]["dex"]);
        Assert.Equal(1, CharacterFactory.RaceBase["Elf"]["int"]);
        Assert.Equal(2, CharacterFactory.RaceBase["Dwarf"]["con"]);
        Assert.Equal(1, CharacterFactory.RaceBase["Dwarf"]["str"]);
        Assert.Equal(2, CharacterFactory.RaceBase["Orc"]["str"]);
        Assert.Equal(1, CharacterFactory.RaceBase["Orc"]["con"]);
        Assert.Equal(2, CharacterFactory.RaceBase["Mystic"]["int"]);
        Assert.Equal(1, CharacterFactory.RaceBase["Mystic"]["wis"]);
    }

    [Fact]
    public void Clone_IsIndependent()
    {
        var original = CharacterFactory.DefaultHero();
        var copy = original.Clone();
        copy.Stats.Str = 8;
        copy.Inventory.Add("rope");
        copy.SpellSlots = null;
        Assert.Equal(15, original.Stats.Str);
        Assert.DoesNotContain("rope", original.Inventory);
    }
}
