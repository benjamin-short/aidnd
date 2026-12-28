namespace Aidnd.Server.Tests;

/// <summary>
/// The C# twin of the TS suite's live `Math.random = () => x` pinning: the
/// value can be switched mid-test exactly like the TS suite does (0.5 → d20
/// 11, 0 → nat 1, 0.999 → 20, 0.05 → 2).
/// </summary>
public sealed class MutableRandom(double value) : Random
{
    public double Value { get; set; } = value;

    public override double NextDouble() => Value;

    public override int Next(int maxValue) => maxValue <= 0 ? 0 : (int)(Value * maxValue);

    public override int Next(int minValue, int maxValue) => minValue + Next(maxValue - minValue);

    public override int Next() => (int)(Value * int.MaxValue);
}