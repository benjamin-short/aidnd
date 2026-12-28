namespace Aidnd.Core;

/// <summary>
/// Port of src/server/items.ts — static item catalog. Inventories store
/// display names; lookup is case-insensitive so legacy saves keep working.
/// Prices are in gold; selling pays half (min 1g).
/// </summary>
public enum WeaponProperty { Finesse, Light, Versatile, Thrown, Ranged, Heavy }

public enum ItemType { Weapon, Armor, Shield, Consumable, Trinket, Gear }

public sealed record ItemDef(
    string Id,
    string Name,
    ItemType Type,
    int Price,
    (int Num, int Sides)? DamageDice = null,
    (int Num, int Sides)? VersatileDice = null,
    string? DamageType = null,
    WeaponProperty[]? Properties = null,
    int? RangeFt = null,
    int? LongRangeFt = null,
    int? AcBase = null,
    int? DexCap = null,
    string? Spell = null,
    int? AcBonus = null,
    (int Dice, int Sides, int Bonus)? Heal = null)
{
    public bool HasProperty(WeaponProperty property) => Properties?.Contains(property) ?? false;
}

public static class Items
{
    public static readonly ItemDef[] Catalog =
    [
        // weapons
        new("dagger", "Dagger", ItemType.Weapon, 2, (1, 4), null, "piercing", [WeaponProperty.Finesse, WeaponProperty.Light, WeaponProperty.Thrown], 20, 60),
        new("handaxe", "Handaxe", ItemType.Weapon, 5, (1, 6), null, "slashing", [WeaponProperty.Light, WeaponProperty.Thrown], 20, 60),
        new("shortsword", "Shortsword", ItemType.Weapon, 10, (1, 6), null, "piercing", [WeaponProperty.Finesse, WeaponProperty.Light]),
        new("longsword", "Longsword", ItemType.Weapon, 15, (1, 8), (1, 10), "slashing", [WeaponProperty.Versatile]),
        new("quarterstaff", "Quarterstaff", ItemType.Weapon, 2, (1, 6), (1, 8), "bludgeoning", [WeaponProperty.Versatile]),
        new("mace", "Mace", ItemType.Weapon, 4, (1, 6), null, "bludgeoning"),
        new("shortbow", "Shortbow", ItemType.Weapon, 25, (1, 6), null, "piercing", [WeaponProperty.Ranged], 80, 240),
        new("longbow", "Longbow", ItemType.Weapon, 50, (1, 8), null, "piercing", [WeaponProperty.Ranged, WeaponProperty.Heavy], 150, 600),
        // armor & shields
        new("leather", "Leather Armor", ItemType.Armor, 10, AcBase: 11),
        new("chain-shirt", "Chain Shirt", ItemType.Armor, 50, AcBase: 13),
        new("chain-mail", "Chain Mail", ItemType.Armor, 75, AcBase: 16, DexCap: 0),
        new("shield", "Shield", ItemType.Shield, 10, AcBonus: 2),
        // consumables & goods
        new("health-potion", "Health Potion", ItemType.Consumable, 50, Heal: (2, 4, 2)),
        new("oil-flask", "Oil Flask", ItemType.Consumable, 5),
        new("scroll-fireball", "Scroll of Fireball", ItemType.Consumable, 150, Spell: "fireball"),
        new("scroll-cure-wounds", "Scroll of Cure Wounds", ItemType.Consumable, 40, Spell: "cure-wounds"),
        new("scroll-bless", "Scroll of Bless", ItemType.Consumable, 60, Spell: "bless"),
        new("scroll-hold-person", "Scroll of Hold Person", ItemType.Consumable, 80, Spell: "hold-person"),
        new("travelers-pack", "Traveler's Pack", ItemType.Gear, 5),
        new("rope-coil", "Rope Coil", ItemType.Gear, 2),
        new("painted-suns", "Painted Suns", ItemType.Trinket, 1),
        new("wooden-coins", "Wooden Coins", ItemType.Trinket, 0),
        new("coin-purse", "Coin Purse", ItemType.Trinket, 10),
        new("shadow-sigil", "Shadow Sigil", ItemType.Trinket, 25),
        new("lockknife", "Lockknife", ItemType.Trinket, 15),
        new("watch-token", "Watch Token", ItemType.Trinket, 2),
        new("room-keys", "Room Keys", ItemType.Trinket, 0),
    ];

    private static readonly Dictionary<string, ItemDef> ById = Catalog.ToDictionary(i => i.Id, StringComparer.Ordinal);
    private static readonly Dictionary<string, ItemDef> ByName = Catalog.ToDictionary(i => i.Name.ToLowerInvariant(), StringComparer.Ordinal);

    /// <summary>Look up an item by id or (case-insensitive) display name.</summary>
    public static ItemDef? FindItem(string nameOrId)
    {
        var key = nameOrId.Trim().ToLowerInvariant();
        return ById.GetValueOrDefault(key) ?? ByName.GetValueOrDefault(key);
    }

    public static int ItemPrice(string nameOrId) => FindItem(nameOrId)?.Price ?? 5;

    public static int SellPrice(string nameOrId) => Math.Max(1, ItemPrice(nameOrId) / 2);

    public static bool IsWeapon(ItemDef? item) => item is { Type: ItemType.Weapon, DamageDice: not null };

    public static bool IsArmor(ItemDef? item) => item is { Type: ItemType.Armor };

    public static bool IsShield(ItemDef? item) => item is { Type: ItemType.Shield };

    /// <summary>Can this item be equipped right now?</summary>
    public static string? EquipSlot(ItemDef? item) => item?.Type switch
    {
        ItemType.Weapon => "weapon",
        ItemType.Armor => "armor",
        ItemType.Shield => "shield",
        _ => null,
    };
}
