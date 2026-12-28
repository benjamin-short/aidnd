namespace Aidnd.Core.Tests;

/// <summary>Parity tests for the XP curve and level-up rule (sessions.ts pure helpers).
/// Includes the exact assertions test-combat.ts makes.</summary>
public class XpTests
{
    [Theory]
    [InlineData(0, 1)]
    [InlineData(99, 1)]
    [InlineData(100, 2)]
    [InlineData(300, 3)]
    [InlineData(1500, 6)]
    [InlineData(9999, 6)] // capped at max level
    public void LevelForXp_MatchesTsAssertions(int xp, int expected) =>
        Assert.Equal(expected, Xp.LevelForXp(xp));

    [Theory]
    [InlineData(1, 0)]
    [InlineData(2, 100)] // test-combat.ts: xpForLevel(2) === 100
    [InlineData(6, 1500)]
    [InlineData(0, 0)]   // clamped below
    [InlineData(99, 1500)] // clamped above
    public void XpForLevel_ClampsAndMatches(int level, int expected) =>
        Assert.Equal(expected, Xp.XpForLevel(level));

    [Fact]
    public void AwardXp_LevelUpGainsConScaledHp()
    {
        var sheet = new Character
        {
            Level = 1,
            Xp = 0,
            Hp = 10,
            MaxHp = 12,
            Stats = new AbilityScores { Con = 16 }, // conMod +3 → gain 8 per level
        };
        var gained = Xp.AwardXp(sheet, 100); // crosses into level 2
        Assert.Equal(1, gained);
        Assert.Equal(2, sheet.Level);
        Assert.Equal(100, sheet.Xp);
        Assert.Equal(20, sheet.MaxHp); // 12 + 8
        Assert.Equal(18, sheet.Hp); // 10 + 8, capped at max
    }

    [Fact]
    public void AwardXp_NoLevelUp_KeepsHp()
    {
        var sheet = new Character { Level = 1, Xp = 50, Hp = 10, MaxHp = 12 };
        Assert.Equal(0, Xp.AwardXp(sheet, 10));
        Assert.Equal(1, sheet.Level);
        Assert.Equal(60, sheet.Xp);
        Assert.Equal(10, sheet.Hp);
    }

    [Fact]
    public void AwardXp_NonPositiveIsIgnored()
    {
        var sheet = new Character { Level = 1, Xp = 0 };
        Assert.Equal(0, Xp.AwardXp(sheet, 0));
        Assert.Equal(0, sheet.Xp);
    }

    [Fact]
    public void AwardXp_RefreshesCasterSlotsOnLevelUp()
    {
        var cleric = new Character
        {
            CharClass = "Cleric",
            Level = 1,
            Xp = 0,
            Hp = 10,
            MaxHp = 10,
            SpellSlots = new Dictionary<string, int> { ["1"] = 0 },
        };
        Xp.AwardXp(cleric, 100);
        Assert.Equal(2, cleric.Level);
        Assert.Equal(3, cleric.SpellSlots!["1"]); // level-2 maxima
        Assert.Equal(2, cleric.SpellSlots!["2"]);
    }

    [Fact]
    public void AwardXp_NonCasterGetsNoSlots()
    {
        var fighter = new Character { CharClass = "Fighter", Level = 1, Xp = 0, Hp = 12, MaxHp = 12 };
        Xp.AwardXp(fighter, 100);
        Assert.Equal(2, fighter.Level);
        Assert.Null(fighter.SpellSlots);
    }

    [Fact]
    public void Thresholds_MatchTsTable() =>
        Assert.Equal(new[] { 0, 100, 300, 600, 1000, 1500 }, Xp.Thresholds);
}
