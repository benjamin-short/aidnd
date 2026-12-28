using Aidnd.Core;

namespace Aidnd.Core.Tests;

/// <summary>
/// Parity tests for the dice contract ported from src/server/dice.ts.
/// Every assertion mirrors a behavior the TS implementation guarantees.
/// </summary>
public class DiceTests
{
    [Theory]
    [InlineData(4)]
    [InlineData(6)]
    [InlineData(8)]
    [InlineData(10)]
    [InlineData(12)]
    [InlineData(20)]
    [InlineData(100)]
    public void Rolls_AreUniformWithinDieBounds(int sides)
    {
        var rng = new Random(1234);
        for (var i = 0; i < 500; i++)
        {
            var result = Dice.RollWithLabel(sides, 3, rng: rng);
            Assert.All(result.Rolls, roll =>
            {
                Assert.InRange(roll, 1, sides);
            });
        }
    }

    [Fact]
    public void Total_IsRollsPlusModifier()
    {
        var rng = new Random(42);
        for (var i = 0; i < 200; i++)
        {
            var modifier = rng.Next(-5, 11);
            var result = Dice.RollWithLabel(20, 4, modifier, rng);
            Assert.Equal(result.Rolls.Sum() + modifier, result.Total);
        }
    }

    [Fact]
    public void NegativeModifier_CanLowerTotalBelowLowestRoll()
    {
        // d4 with a -10 modifier: total can go negative — the TS original allows it
        var result = Dice.RollWithLabel(4, 1, -10, new Random(7));
        Assert.Equal(result.Rolls[0] - 10, result.Total);
    }

    [Fact]
    public void Defaults_SingleDieNoModifier()
    {
        var result = Dice.RollWithLabel(6);
        Assert.Single(result.Rolls);
        Assert.Equal(0, result.Modifier);
        Assert.Equal(result.Rolls[0], result.Total);
    }

    [Theory]
    [InlineData(6, 1, "1d6")]
    [InlineData(20, 2, "2d20")]
    [InlineData(100, 3, "3d100")]
    public void Label_MatchesTsFormat(int sides, int numDice, string expected)
    {
        Assert.Equal(expected, Dice.FormatLabel(sides, numDice));
        Assert.Equal(expected, Dice.RollWithLabel(sides, numDice).Label);
    }

    [Theory]
    [InlineData(4)]
    [InlineData(6)]
    [InlineData(8)]
    [InlineData(10)]
    [InlineData(12)]
    [InlineData(20)]
    [InlineData(100)]
    public void ValidateDiceType_AcceptsValidTypesAndReturnsThem(int sides)
    {
        Assert.Equal(sides, Dice.ValidateDiceType(sides));
    }

    [Theory]
    [InlineData(5)]
    [InlineData(0)]
    [InlineData(-6)]
    [InlineData(7)]
    [InlineData(1000)]
    public void ValidateDiceType_RejectsWithTheTsMessage(int sides)
    {
        var ex = Assert.Throws<ArgumentException>(() => Dice.ValidateDiceType(sides));
        Assert.Equal(
            $"Unsupported die type: d{sides}. Supported: d4, d6, d8, d10, d12, d20, d100",
            ex.Message);
    }

    [Fact]
    public void Timestamp_IsUnixMillisecondsNow()
    {
        var before = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var result = Dice.RollWithLabel(20);
        var after = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        Assert.InRange(result.Timestamp, before, after);
    }
}
