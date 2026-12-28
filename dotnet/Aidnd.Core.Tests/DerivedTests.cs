namespace Aidnd.Core.Tests;

/// <summary>Parity tests for derived.ts — gear-driven combat stats.</summary>
public class DerivedTests
{
    private static Character Sheet(Action<Character> setup)
    {
        var c = new Character();
        setup(c);
        return c;
    }

    [Theory]
    [InlineData(null, 2)]
    [InlineData(1, 2)]
    [InlineData(4, 2)]
    [InlineData(5, 3)]
    [InlineData(9, 4)]
    [InlineData(13, 5)]
    public void ProficiencyFor_ScalesEveryFourLevels(int? level, int expected) =>
        Assert.Equal(expected, DerivedStats.ProficiencyFor(level));

    [Fact]
    public void Ac_ArmorWithDexCap()
    {
        // Chain Mail: base 16, dex cap 0 — even dex 16 adds nothing
        var c = Sheet(s =>
        {
            s.Stats.Dex = 16;
            s.Equipped = new EquippedGear { Armor = "Chain Mail" };
        });
        Assert.Equal(16, DerivedStats.DeriveCombat(c).Ac);
    }

    [Fact]
    public void Ac_LeatherArmorPlusShield()
    {
        var c = Sheet(s =>
        {
            s.Stats.Dex = 16;
            s.Equipped = new EquippedGear { Armor = "Leather Armor", Shield = "Shield" };
        });
        Assert.Equal(16, DerivedStats.DeriveCombat(c).Ac); // 11 + 3 + 2
    }

    [Fact]
    public void Ac_LegacySheetKeepsStoredAc()
    {
        // No gear at all and no Equipped object: the stored AC wins
        var legacy = Sheet(s =>
        {
            s.Stats.Dex = 16;
            s.Ac = 14;
        });
        Assert.Equal(14, DerivedStats.DeriveCombat(legacy).Ac);

        // An (empty) Equipped object disables the legacy fallback
        var equipped = Sheet(s =>
        {
            s.Stats.Dex = 16;
            s.Ac = 14;
            s.Equipped = new EquippedGear();
        });
        Assert.Equal(13, DerivedStats.DeriveCombat(equipped).Ac); // 10 + dexMod 3
    }

    [Theory]
    [InlineData("Dagger", 16, 10, "dex")]   // finesse prefers the better mod
    [InlineData("Dagger", 10, 16, "str")]   // ...str when it's the better mod
    [InlineData("Longsword", 10, 16, "str")] // melee, no finesse → str
    [InlineData("Shortbow", 18, 10, "dex")]  // ranged always dex
    public void AttackAbility_FinesseAndRangedRules(string weapon, int dex, int str, string expected)
    {
        var c = Sheet(s =>
        {
            s.Stats.Dex = dex;
            s.Stats.Str = str;
            s.Equipped = new EquippedGear { Weapon = weapon };
        });
        Assert.Equal(expected, DerivedStats.DeriveCombat(c).AttackAbility);
    }

    [Fact]
    public void AttackAbility_FinesseTieGoesToDex()
    {
        var c = Sheet(s =>
        {
            s.Stats.Dex = 14;
            s.Stats.Str = 14;
            s.Equipped = new EquippedGear { Weapon = "Dagger" };
        });
        Assert.Equal("dex", DerivedStats.DeriveCombat(c).AttackAbility); // >= comparison
    }

    [Fact]
    public void DamageMod_WeaponUsesAttackAbility_FistsUseStr()
    {
        var withWeapon = Sheet(s =>
        {
            s.Stats.Str = 15;
            s.Equipped = new EquippedGear { Weapon = "Longsword" };
        });
        Assert.Equal(2, DerivedStats.DeriveCombat(withWeapon).DamageMod);

        var fists = Sheet(s => s.Stats.Str = 13);
        Assert.Equal(1, DerivedStats.DeriveCombat(fists).DamageMod);
    }

    [Fact]
    public void FistsWhenGearCarriedButNoWeapon()
    {
        var c = Sheet(s =>
        {
            s.Stats.Str = 10;
            s.Equipped = new EquippedGear { Armor = "Leather Armor" };
        });
        var d = DerivedStats.DeriveCombat(c);
        Assert.Equal((1, 4), d.DamageDice); // improvised / fists
        Assert.Equal("Fists", d.WeaponName);
        Assert.Equal("bludgeoning", d.DamageType);
        Assert.Equal(2, d.AttackBonus); // proficiency 2 + strMod 0
    }

    [Fact]
    public void LegacySheetWithoutGearKeepsStoredAttackValues()
    {
        // The test-combat.ts "a" character: attackBonus 20, damageDice [1,20], no gear
        var c = Sheet(s =>
        {
            s.AttackBonus = 20;
            s.DamageDice = (1, 20);
        });
        var d = DerivedStats.DeriveCombat(c);
        Assert.Equal(20, d.AttackBonus);
        Assert.Equal((1, 20), d.DamageDice);
        Assert.Equal("Fists", d.WeaponName);
    }

    [Fact]
    public void VersatileDice_OnlyWithoutShield()
    {
        var twoHanded = Sheet(s => s.Equipped = new EquippedGear { Weapon = "Longsword" });
        var withShield = Sheet(s => s.Equipped = new EquippedGear { Weapon = "Longsword", Shield = "Shield" });
        Assert.True(DerivedStats.DeriveCombat(twoHanded).Versatile);
        Assert.Equal((1, 10), DerivedStats.DeriveCombat(twoHanded).DamageDice);
        Assert.False(DerivedStats.DeriveCombat(withShield).Versatile);
        Assert.Equal((1, 8), DerivedStats.DeriveCombat(withShield).DamageDice);
    }

    [Fact]
    public void RangedWeaponReportsRange()
    {
        var c = Sheet(s => s.Equipped = new EquippedGear { Weapon = "Shortbow" });
        var d = DerivedStats.DeriveCombat(c);
        Assert.True(d.Ranged);
        Assert.Equal(80, d.WeaponRangeFt);
    }

    [Fact]
    public void RefreshDerived_UpdatesSheetFields()
    {
        var c = Sheet(s =>
        {
            s.Stats.Dex = 16;
            s.Equipped = new EquippedGear { Armor = "Chain Mail", Weapon = "Mace" };
        });
        DerivedStats.RefreshDerived(c);
        Assert.Equal(16, c.Ac); // 16 + dexCap 0
        Assert.Equal(2, c.AttackBonus); // proficiency 2 + strMod 0
        Assert.Equal((1, 6), c.DamageDice);
    }
}
