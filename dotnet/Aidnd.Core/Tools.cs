namespace Aidnd.Core;

/// <summary>
/// Port of src/server/tools.ts — shared roll helpers and action results.
/// RNG is injectable everywhere: the TS original uses Math.random and the TS
/// test suite pins it (Math.random = () => x); C# tests use FixedRandom.
/// </summary>
public static class Tools
{
    /// <summary>5e ability modifier: floor((score - 10) / 2) — correct below 10 too.</summary>
    public static int AbilityMod(int score)
    {
        var m = score - 10;
        return m >= 0 ? m / 2 : (m + 1) / 2 - 1;
    }

    public static DiceRoll RollDice(int sides, int numDice = 1, int modifier = 0, Random? rng = null)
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
        return new DiceRoll(total, rolls, modifier, numDice, sides);
    }

    /// <summary>Roll a d20 with advantage/disadvantage cancellation (both = straight roll).</summary>
    public static D20Result RollD20(int modifier = 0, bool advantage = false, bool disadvantage = false, Random? rng = null)
    {
        rng ??= Random.Shared;
        var adv = advantage && !disadvantage;
        var dis = disadvantage && !advantage;
        var a = 1 + rng.Next(20);
        if (!adv && !dis)
        {
            return new D20Result([a], a, a + modifier, false, false);
        }
        var b = 1 + rng.Next(20);
        var natural = adv ? Math.Max(a, b) : Math.Min(a, b);
        return new D20Result([a, b], natural, natural + modifier, adv, dis);
    }

    public static ActionResult AttackAction(Character character, Random? rng = null)
    {
        rng ??= Random.Shared;
        var atk = RollDice(20, 1, character.AttackBonus, rng);
        var strMod = AbilityMod(character.Stats.Str);
        var dmg = RollDice(character.DamageDice.Sides, character.DamageDice.Num, strMod, rng);
        var strPart = strMod != 0 ? $" + {strMod} STR" : "";
        return new ActionResult(
            ActionResultKind.Attack,
            $"Attack (d20 +{character.AttackBonus})",
            $"Roll {atk.Total} ({atk.Rolls[0]} + {character.AttackBonus}) · damage {dmg.Total} ({character.DamageDice.Num}d{character.DamageDice.Sides}{strPart})",
            null,
            new Dictionary<string, object?> { ["attack"] = atk, ["damage"] = dmg });
    }

    public static ActionResult SkillCheckAction(Character character, string skill, int dc = 15, Random? rng = null)
    {
        rng ??= Random.Shared;
        var key = skill.ToLowerInvariant();
        var core = new[] { "str", "dex", "con", "int", "wis", "cha" };
        var modifier = core.Contains(key)
            ? AbilityMod(character.Stats.Get(key))
            : character.Skills.TryGetValue(key, out var v) ? v : AbilityMod(character.Stats.Str);
        var roll = RollDice(20, 1, modifier, rng);
        var success = roll.Total >= dc;
        return new ActionResult(
            ActionResultKind.Check,
            $"Check: {skill} vs DC {dc}",
            $"Roll {roll.Total} ({roll.Rolls[0]}{(modifier >= 0 ? " +" : "")}{modifier}) · {(success ? "SUCCESS" : "FAILURE")}",
            null,
            new Dictionary<string, object?> { ["roll"] = roll, ["success"] = success, ["dc"] = dc, ["skill"] = key, ["modifier"] = modifier });
    }

    public static ActionResult DamageAction(double amount)
    {
        var amt = Math.Max(0, (int)Math.Round(amount, MidpointRounding.AwayFromZero));
        return new ActionResult(ActionResultKind.Damage, "Take damage", $"-{amt} HP", -amt,
            new Dictionary<string, object?> { ["amount"] = amt });
    }

    public static ActionResult HealAction(Character character, double amount)
    {
        var room = Math.Max(0, character.MaxHp - character.Hp);
        var amt = Math.Min(Math.Max(0, (int)Math.Round(amount, MidpointRounding.AwayFromZero)), room);
        return new ActionResult(ActionResultKind.Heal, "Heal", amt > 0 ? $"+{amt} HP" : "Already at full HP", amt,
            new Dictionary<string, object?> { ["amount"] = amt });
    }

    public static string FormatActionResult(ActionResult result) => $"[{result.Label}: {result.Detail}]";
}

public sealed record DiceRoll(int Total, int[] Rolls, int Modifier, int NumDice, int Sides);

public sealed record D20Result(int[] Rolls, int Natural, int Total, bool Advantage, bool Disadvantage);

public enum ActionResultKind { Attack, Check, Damage, Heal, Roll }

public sealed record ActionResult(
    ActionResultKind Kind,
    string Label,
    string Detail,
    int? HpDelta,
    Dictionary<string, object?>? Meta);
