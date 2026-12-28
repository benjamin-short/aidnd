namespace Aidnd.Core;

/// <summary>
/// Port of src/server/dice.ts (aidnd TS reference implementation).
/// The dice contract is shared by both stacks: same die types, same label
/// format, same "1 + floor(random * sides)" roll semantics, same error text.
/// </summary>
public static class Dice
{
    /// <summary>Valid die types — DICE_TYPES in the TS original.</summary>
    public static readonly IReadOnlyList<int> Types = [4, 6, 8, 10, 12, 20, 100];

    public static string FormatLabel(int sides, int numDice) => $"{numDice}d{sides}";

    /// <summary>
    /// Roll <paramref name="numDice"/> dice of <paramref name="sides"/> faces
    /// plus a modifier. Rolls are uniform in [1, sides].
    /// </summary>
    /// <param name="rng">Injectable RNG for deterministic tests; defaults to <see cref="Random.Shared"/>.</param>
    public static DiceResult RollWithLabel(int sides, int numDice = 1, int modifier = 0, Random? rng = null)
    {
        rng ??= Random.Shared;
        var rolls = new int[numDice];
        for (var i = 0; i < numDice; i++)
        {
            rolls[i] = 1 + rng.Next(sides);
        }
        var total = modifier;
        foreach (var roll in rolls)
        {
            total += roll;
        }
        return new DiceResult(
            sides,
            numDice,
            rolls,
            modifier,
            total,
            FormatLabel(sides, numDice),
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
    }

    /// <summary>Throws with the TS original's exact message for unsupported die types.</summary>
    public static int ValidateDiceType(int sides)
    {
        if (!Types.Contains(sides))
        {
            var supported = string.Join(", ", Types.Select(d => $"d{d}"));
            throw new ArgumentException($"Unsupported die type: d{sides}. Supported: {supported}");
        }
        return sides;
    }
}

/// <summary>Port of the TS DiceResult type.</summary>
public sealed record DiceResult(
    int Sides,
    int NumDice,
    int[] Rolls,
    int Modifier,
    int Total,
    string Label,
    long Timestamp);
