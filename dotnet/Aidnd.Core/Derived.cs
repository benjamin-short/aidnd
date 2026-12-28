namespace Aidnd.Core;

/// <summary>
/// Port of src/server/derived.ts — effective combat stats from the base sheet
/// plus equipped gear. Falls back to stored attackBonus/ac when the character
/// carries no recognizable gear, so legacy sheets keep working.
/// </summary>
public sealed record Derived(
    int Ac,
    int AttackBonus,
    /// <summary>(numDice, sides) of the equipped weapon (or fists).</summary>
    (int Num, int Sides) DamageDice,
    /// <summary>Ability mod added to damage rolls.</summary>
    int DamageMod,
    /// <summary>Ability mod used for attacks ("str" or "dex"; finesse/ranged aware).</summary>
    string AttackAbility,
    /// <summary>Weapon damage type, for surfaces/resistances.</summary>
    string DamageType,
    string WeaponName,
    int Proficiency,
    /// <summary>Attack mode — melee weapons can't swing from across the room.</summary>
    bool Ranged,
    int? WeaponRangeFt,
    bool Versatile);

public static class DerivedStats
{
    public static int ProficiencyFor(int? level) => 2 + (Math.Max(1, level ?? 1) - 1) / 4;

    private static ItemDef? EquippedWeapon(Character c)
    {
        var name = c.Equipped?.Weapon ?? c.Inventory.Find(i => Items.FindItem(i) is { Type: ItemType.Weapon });
        return name is not null ? Items.FindItem(name) : null;
    }

    public static ItemDef? EquippedArmor(Character c) =>
        c.Equipped?.Armor is { } name ? Items.FindItem(name) : null;

    public static ItemDef? EquippedShield(Character c) =>
        c.Equipped?.Shield is { } name ? Items.FindItem(name) : null;

    public static Derived DeriveCombat(Character c)
    {
        var level = c.Level;
        var proficiency = ProficiencyFor(level);
        var weapon = EquippedWeapon(c);
        var armor = EquippedArmor(c);
        var shield = EquippedShield(c);

        var dexMod = Tools.AbilityMod(c.Stats.Dex);
        var strMod = Tools.AbilityMod(c.Stats.Str);

        // --- AC ---
        int ac;
        if (armor?.AcBase is int acBase)
        {
            var dexCap = armor.DexCap ?? 99;
            ac = acBase + Math.Min(dexMod, dexCap);
        }
        else
        {
            ac = 10 + dexMod;
        }
        if (shield?.AcBonus is int acBonus) ac += acBonus;
        // Legacy sheets with no recognized armor keep their stored AC
        if (armor is null && shield is null && c.Ac != 0 && c.Equipped is null) ac = c.Ac;

        // --- attack ---
        var props = weapon?.Properties ?? [];
        var finesse = weapon?.HasProperty(WeaponProperty.Finesse) ?? false;
        var ranged = weapon?.HasProperty(WeaponProperty.Ranged) ?? false;
        var attackAbility = ranged ? "dex" : finesse ? (dexMod >= strMod ? "dex" : "str") : "str";
        var atkMod = Tools.AbilityMod(c.Stats.Get(attackAbility));

        // Legacy sheets with no gear at all keep their stored attack/damage values.
        var anyEquipped = c.Equipped is { } eq && eq.AnySet;
        (int Num, int Sides) damageDice;
        var versatile = false;
        if (weapon?.DamageDice is { } weaponDice)
        {
            damageDice = weaponDice;
            if (weapon.VersatileDice is { } versatileDice && c.Equipped?.Shield is null)
            {
                damageDice = versatileDice;
                versatile = true;
            }
        }
        else if (!anyEquipped)
        {
            damageDice = c.DamageDice;
        }
        else
        {
            damageDice = (1, 4); // improvised / fists
        }

        var attackBonus = weapon is not null || anyEquipped ? proficiency + atkMod : c.AttackBonus;

        return new Derived(
            ac,
            attackBonus,
            damageDice,
            weapon is not null ? atkMod : Tools.AbilityMod(c.Stats.Str),
            attackAbility,
            weapon?.DamageType ?? "bludgeoning",
            weapon?.Name ?? "Fists",
            proficiency,
            ranged,
            weapon?.RangeFt,
            versatile);
    }

    /// <summary>Recompute sheet-facing fields (ac, attackBonus, damageDice) from
    /// gear. Deviation from TS: mutates and returns the same instance (the C#
    /// model is mutable by design; the TS original returned a fresh object).</summary>
    public static Character RefreshDerived(Character c)
    {
        var d = DeriveCombat(c);
        c.Ac = d.Ac;
        c.AttackBonus = d.AttackBonus;
        c.DamageDice = d.DamageDice;
        return c;
    }
}
