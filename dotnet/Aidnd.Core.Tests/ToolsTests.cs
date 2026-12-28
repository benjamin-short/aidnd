namespace Aidnd.Core.Tests;

/// <summary>Parity tests for tools.ts (abilityMod, rollDice, rollD20).</summary>
public class ToolsTests
{
    [Theory]
    [InlineData(20, 5)]
    [InlineData(10, 0)]
    [InlineData(9, -1)]   // floor(-0.5) = -1 (TS Math.floor semantics)
    [InlineData(8, -1)]
    [InlineData(7, -2)]
    [InlineData(1, -5)]   // floor(-4.5) = -5
    [InlineData(16, 3)]
    public void AbilityMod_FloorDivision(int score, int expected) =>
        Assert.Equal(expected, Tools.AbilityMod(score));

    [Fact]
    public void RollD20_StraightRoll_SingleDie()
    {
        var result = Tools.RollD20(3, rng: new FixedRandom(0.5));
        Assert.Single(result.Rolls);
        Assert.Equal(11, result.Natural); // 1 + floor(0.5 * 20)
        Assert.Equal(14, result.Total);
        Assert.False(result.Advantage);
        Assert.False(result.Disadvantage);
    }

    [Fact]
    public void RollD20_BothAdvantageAndDisadvantage_Cancel()
    {
        // TS: adv = advantage && !disadvantage — both set means a straight roll
        var result = Tools.RollD20(0, advantage: true, disadvantage: true, rng: new FixedRandom(0.999));
        Assert.Single(result.Rolls);
        Assert.Equal(20, result.Natural);
        Assert.False(result.Advantage);
        Assert.False(result.Disadvantage);
    }

    [Fact]
    public void RollD20_Advantage_KeepsHighest()
    {
        var rng = new SequenceRandom(0.1, 0.9); // rolls 3 and 19
        var result = Tools.RollD20(0, advantage: true, rng: rng);
        Assert.Equal([3, 19], result.Rolls);
        Assert.Equal(19, result.Natural);
        Assert.True(result.Advantage);
    }

    [Fact]
    public void RollD20_Disadvantage_KeepsLowest()
    {
        var rng = new SequenceRandom(0.9, 0.1);
        var result = Tools.RollD20(2, disadvantage: true, rng: rng);
        Assert.Equal(3, result.Natural);
        Assert.Equal(5, result.Total);
        Assert.True(result.Disadvantage);
    }

    [Fact]
    public void RollDice_TotalIsRollsPlusModifier()
    {
        var result = Tools.RollDice(6, 3, 2, new FixedRandom(0.5));
        Assert.Equal([4, 4, 4], result.Rolls); // 1 + floor(0.5 * 6)
        Assert.Equal(14, result.Total);
    }

    [Fact]
    public void DamageAndHealAction_ClampSensibly()
    {
        Assert.Equal(0, Tools.DamageAction(-10).HpDelta); // never positive damage
        Assert.Equal(-7, Tools.DamageAction(7.4).HpDelta); // Math.round semantics
        var heal = Tools.HealAction(new Character { Hp = 8, MaxHp = 10 }, 100);
        Assert.Equal(2, heal.HpDelta); // heals only the missing room
    }
}

/// <summary>Returns successive fixed values, then repeats the last.</summary>
public sealed class SequenceRandom(params double[] values) : Random
{
    private int _index;

    public override double NextDouble()
    {
        var value = values[Math.Min(_index, values.Length - 1)];
        _index++;
        return value;
    }

    public override int Next(int maxValue) => maxValue <= 0 ? 0 : (int)(NextDouble() * maxValue);

    public override int Next(int minValue, int maxValue) => minValue + Next(maxValue - minValue);

    public override int Next() => (int)(NextDouble() * int.MaxValue);
}
