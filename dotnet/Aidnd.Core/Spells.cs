namespace Aidnd.Core;

/// <summary>
/// Port of src/server/spells.ts — BG3-style prepared spells, slots and
/// concentration. Damage and healing are resolved here; conditions live in
/// Combat (Combat.cs).
/// </summary>
public enum SpellSchool { Evocation, Abjuration, Necromancy, Illusion, Enchantment, Conjuration }

/// <summary>"attack" = spell attack roll, "save" = target saves, "auto" = auto-hit.</summary>
public enum SpellKind { Attack, Save, Auto }

public sealed record SpellDamageSpec(int Num, int Sides, int? PerSlotAbove, string Type);

public sealed record SpellHealSpec(int Num, int Sides, int? PerSlotAbove);

public sealed record SpellConditionSpec(ConditionId Id, int Rounds);

public sealed record SpellDef(
    string Id,
    string Name,
    /// <summary>0 = cantrip.</summary>
    int Level,
    SpellSchool School,
    SpellKind Kind,
    /// <summary>Save ability ("dex"/"wis"/"con"/"str"/"cha") for Save spells.</summary>
    string? Save,
    int RangeFt,
    SpellDamageSpec? Damage,
    SpellHealSpec? Heal,
    SpellConditionSpec? Condition,
    bool Concentration,
    string Description,
    /// <summary>Lowercase class ids that know this spell ("mage"/"cleric").</summary>
    string[] Classes);

public static class Spells
{
    public static readonly SpellDef[] Catalog =
    [
        new("fire-bolt", "Fire Bolt", 0, SpellSchool.Evocation, SpellKind.Attack, null, 120,
            new SpellDamageSpec(1, 10, null, "fire"), null, null, false,
            "A mote of fire hurls at one creature. On a hit, it burns.", ["mage"]),
        new("sacred-flame", "Sacred Flame", 0, SpellSchool.Evocation, SpellKind.Save, "dex", 60,
            new SpellDamageSpec(1, 8, null, "radiant"), null, null, false,
            "Radiance sears one creature. DEX save or take radiant damage.", ["cleric"]),
        new("cure-wounds", "Cure Wounds", 1, SpellSchool.Abjuration, SpellKind.Auto, null, 5,
            null, new SpellHealSpec(1, 8, 1), null, false,
            "Touch a creature; it regains 1d8 + WIS. Higher slots add 1d8 each.", ["cleric"]),
        new("healing-word", "Healing Word", 1, SpellSchool.Abjuration, SpellKind.Auto, null, 60,
            null, new SpellHealSpec(1, 4, 1), null, false,
            "A word of mending. A wounded ally regains 1d4 + WIS.", ["cleric"]),
        new("fireball", "Fireball", 3, SpellSchool.Evocation, SpellKind.Save, "dex", 150,
            new SpellDamageSpec(8, 6, 1, "fire"), null, null, false,
            "A burst of flame. DEX save or 8d6 fire (half on save). Ignites oil and alcohol.", ["mage"]),
        new("burning-hands", "Burning Hands", 1, SpellSchool.Evocation, SpellKind.Save, "dex", 15,
            new SpellDamageSpec(3, 6, null, "fire"), null, null, false,
            "Flames sheet from your fingertips. DEX save or 3d6 fire (half on save).", ["mage"]),
        new("hold-person", "Hold Person", 2, SpellSchool.Enchantment, SpellKind.Save, "wis", 60,
            null, null, new SpellConditionSpec(ConditionId.Grappled, 3), true,
            "Humanoid paralyzed in place. WIS save each round or it cannot act.", ["cleric"]),
        new("bless", "Bless", 1, SpellSchool.Enchantment, SpellKind.Auto, null, 30,
            null, null, null, true,
            "Up to three creatures add +1d4 to attack rolls and saves while you concentrate.", ["cleric"]),
        new("inflict-wounds", "Inflict Wounds", 1, SpellSchool.Necromancy, SpellKind.Attack, null, 5,
            new SpellDamageSpec(3, 10, null, "necrotic"), null, null, false,
            "A melee spell attack; on a hit, necrotic energy tears at the target.", ["cleric"]),
        new("scorching-ray", "Scorching Ray", 2, SpellSchool.Evocation, SpellKind.Attack, null, 120,
            new SpellDamageSpec(2, 6, 1, "fire"), null, null, false,
            "A searing ray. Spell attack; on a hit, 2d6 fire (+1d6 per slot above 2nd).", ["mage"]),
    ];

    public static readonly Dictionary<string, SpellDef> ById =
        Catalog.ToDictionary(s => s.Id, StringComparer.Ordinal);

    public static SpellDef[] KnownSpells(string charClass)
    {
        var cls = charClass.ToLowerInvariant();
        return Catalog.Where(s => s.Classes.Contains(cls)).ToArray();
    }

    /// <summary>Max slot level the caster can use right now.</summary>
    public static bool HasSlot(Character c, int level) =>
        (c.SpellSlots?.GetValueOrDefault(level.ToString()) ?? 0) > 0;

    public static bool SpendSlot(Character c, int level)
    {
        var key = level.ToString();
        var left = c.SpellSlots?.GetValueOrDefault(key) ?? 0;
        if (left <= 0) return false;
        c.SpellSlots ??= [];
        c.SpellSlots[key] = left - 1;
        return true;
    }

    /// <summary>Highest slot level available, for auto-upcasting. 0 = cantrip only.</summary>
    public static int BestSlot(Character c, int maxLevel)
    {
        for (var l = maxLevel; l >= 1; l--)
        {
            if ((c.SpellSlots?.GetValueOrDefault(l.ToString()) ?? 0) > 0) return l;
        }
        return 0;
    }

    /// <summary>Clerics cast with WIS; everyone else with INT. + proficiency.</summary>
    public static int SpellcastingAbilityMod(Character c) =>
        Tools.AbilityMod(c.CharClass.ToLowerInvariant() == "cleric" ? c.Stats.Wis : c.Stats.Int);

    public static int SpellAttackMod(Character c) =>
        SpellcastingAbilityMod(c) + (2 + (Math.Max(1, c.Level) - 1) / 4);

    public static int SpellSaveDC(Character c) =>
        8 + SpellcastingAbilityMod(c) + (2 + (Math.Max(1, c.Level) - 1) / 4);

    /// <summary>A spell attack roll with advantage/disadvantage folded in.</summary>
    public static D20Result SpellAttackRoll(Character c, bool advantage = false, bool disadvantage = false, Random? rng = null) =>
        Tools.RollD20(SpellAttackMod(c), advantage, disadvantage, rng);

    /// <summary>Save roll for a target: d20 + ability mod (advantage/disadvantage supported).</summary>
    public static D20Result SavingThrow(int mod, bool advantage = false, bool disadvantage = false, Random? rng = null) =>
        Tools.RollD20(mod, advantage, disadvantage, rng);

    /// <summary>Upcast: each slot level above the spell's adds PerSlotAbove dice.</summary>
    public static SpellDamageRoll SpellDamage(SpellDef spell, int slotLevel, Random? rng = null)
    {
        var baseSpec = spell.Damage!;
        var extra = Math.Max(0, slotLevel - spell.Level) * (baseSpec.PerSlotAbove ?? 0);
        var num = baseSpec.Num + extra;
        var r = Tools.RollDice(baseSpec.Sides, num, 0, rng);
        return new SpellDamageRoll((num, baseSpec.Sides), r.Rolls, r.Total);
    }

    public static SpellHealRoll SpellHeal(SpellDef spell, int slotLevel, int mod, Random? rng = null)
    {
        var baseSpec = spell.Heal!;
        var extra = Math.Max(0, slotLevel - spell.Level) * (baseSpec.PerSlotAbove ?? 0);
        var r = Tools.RollDice(baseSpec.Sides, baseSpec.Num + extra, mod, rng);
        return new SpellHealRoll(r.Rolls, r.Total);
    }

    /// <summary>Restore all slots (long rest / level up).</summary>
    public static Character RestoreSlots(Character c)
    {
        if (c.SpellSlots is null) return c;
        var fresh = MaxSlots(c.CharClass, c.Level);
        c.SpellSlots = fresh;
        return c;
    }

    public static Dictionary<string, int> MaxSlots(string charClass, int level)
    {
        var lvl = Math.Max(1, Math.Min(5, level));
        var table = new Dictionary<string, int[][]>(StringComparer.OrdinalIgnoreCase)
        {
            ["mage"] = [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
            ["cleric"] = [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
        };
        var output = new Dictionary<string, int>();
        if (!table.TryGetValue(charClass, out var t)) return output;
        for (var i = 0; i < 3; i++)
        {
            var n = t[i][lvl - 1];
            if (n > 0) output[(i + 1).ToString()] = n;
        }
        return output;
    }
}

public sealed record SpellDamageRoll((int Num, int Sides) Dice, int[] Rolls, int Total);

public sealed record SpellHealRoll(int[] Rolls, int Total);
