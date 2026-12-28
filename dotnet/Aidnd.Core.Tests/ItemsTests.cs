namespace Aidnd.Core.Tests;

/// <summary>Parity tests for items.ts — including the two assertions
/// test-combat.ts makes against the catalog (sell price, heal dice).</summary>
public class ItemsTests
{
    [Theory]
    [InlineData("dagger")]
    [InlineData("Dagger")]
    [InlineData("  DAGGER  ")]
    public void FindItem_IsCaseInsensitiveById(string query) =>
        Assert.Equal("dagger", Items.FindItem(query)!.Id);

    [Theory]
    [InlineData("Longsword")]
    [InlineData("longsword")]
    [InlineData("LONGSWORD")]
    public void FindItem_MatchesDisplayName(string query) =>
        Assert.Equal("longsword", Items.FindItem(query)!.Id);

    [Fact]
    public void FindItem_UnknownReturnsNull() => Assert.Null(Items.FindItem("runt-snit"));

    [Fact]
    public void SellPrice_PaysHalfMinimumOne()
    {
        // test-combat.ts: sellPrice("Dagger") === 1 (2g dagger → half → min 1)
        Assert.Equal(1, Items.SellPrice("Dagger"));
        Assert.Equal(7, Items.SellPrice("Longsword")); // 15 → 7
        Assert.Equal(25, Items.SellPrice("Health Potion")); // 50 → 25
    }

    [Fact]
    public void ItemPrice_UnknownDefaultsToFive() => Assert.Equal(5, Items.ItemPrice("mystery"));

    [Fact]
    public void HealthPotion_HealsTwoDice()
    {
        // test-combat.ts: findItem("Health Potion")?.heal?.[0] === 2
        Assert.Equal(2, Items.FindItem("Health Potion")!.Heal!.Value.Dice);
        Assert.Equal(4, Items.FindItem("Health Potion")!.Heal!.Value.Sides);
        Assert.Equal(2, Items.FindItem("Health Potion")!.Heal!.Value.Bonus);
    }

    [Fact]
    public void EquipSlot_MapsItemTypes()
    {
        Assert.Equal("weapon", Items.EquipSlot(Items.FindItem("longsword")));
        Assert.Equal("armor", Items.EquipSlot(Items.FindItem("chain-mail")));
        Assert.Equal("shield", Items.EquipSlot(Items.FindItem("shield")));
        Assert.Null(Items.EquipSlot(Items.FindItem("rope-coil")));
        Assert.Null(Items.EquipSlot(null));
    }

    [Fact]
    public void TypePredicates()
    {
        Assert.True(Items.IsWeapon(Items.FindItem("dagger")));
        Assert.False(Items.IsWeapon(Items.FindItem("shield")));
        Assert.True(Items.IsArmor(Items.FindItem("leather")));
        Assert.True(Items.IsShield(Items.FindItem("shield")));
    }

    [Fact]
    public void ChainMail_HasNoDexCapBonus()
    {
        var chain = Items.FindItem("chain-mail")!;
        Assert.Equal(16, chain.AcBase);
        Assert.Equal(0, chain.DexCap); // max dex bonus 0
    }

    [Fact]
    public void CatalogCount_MatchesTsOriginal() =>
        // 8 weapons + 4 armor/shields + 6 consumables + 2 gear + 7 trinkets
        Assert.Equal(27, Items.Catalog.Length);
}
