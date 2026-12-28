namespace Aidnd.Core.Tests;

/// <summary>
/// Test twin of the TS suite's `Math.random = () => x` trick: every roll
/// derives from one fixed value, exactly like the pinned Math.random.
/// TS rolls are 1 + floor(random * sides); C# mirrors via Next(max) = floor(value*max).
/// </summary>
public sealed class FixedRandom(double value) : Random
{
    public override double NextDouble() => value;

    public override int Next(int maxValue) => maxValue <= 0 ? 0 : (int)(value * maxValue);

    public override int Next(int minValue, int maxValue) => minValue + Next(maxValue - minValue);

    public override int Next() => (int)(value * int.MaxValue);
}
