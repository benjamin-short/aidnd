/**
 * Item catalog: weapons, armor, shields and goods. Character inventories store
 * display names; lookup is case-insensitive so legacy saves keep working.
 * Prices are in gold; selling pays half (min 1g).
 */

export type WeaponProperty = "finesse" | "light" | "versatile" | "thrown" | "ranged" | "heavy";

export type ItemDef = {
  id: string;
  name: string;
  type: "weapon" | "armor" | "shield" | "consumable" | "trinket" | "gear";
  price: number;
  /** weapons */
  damageDice?: [number, number];
  /** versatile: one-handed die; two-handed die is this value +2 sides */
  versatileDice?: [number, number];
  damageType?: "slashing" | "piercing" | "bludgeoning" | "fire" | "radiant" | "cold" | "force";
  properties?: WeaponProperty[];
  /** range in feet for ranged/thrown weapons */
  rangeFt?: number;
  longRangeFt?: number;
  /** armor: base AC before dex */
  acBase?: number;
  /** armor: max dex bonus (undefined = unlimited) */
  dexCap?: number;
  /** consumable: casts this spell id when used (no slot required) */
  spell?: string;
  /** shield: flat AC bonus */
  acBonus?: number;
  heal?: [number, number, number]; // dice, sides, bonus — consumables that heal
};

export const ITEMS: ItemDef[] = [
  // weapons
  { id: "dagger", name: "Dagger", type: "weapon", price: 2, damageDice: [1, 4], damageType: "piercing", properties: ["finesse", "light", "thrown"], rangeFt: 20, longRangeFt: 60 },
  { id: "handaxe", name: "Handaxe", type: "weapon", price: 5, damageDice: [1, 6], damageType: "slashing", properties: ["light", "thrown"], rangeFt: 20, longRangeFt: 60 },
  { id: "shortsword", name: "Shortsword", type: "weapon", price: 10, damageDice: [1, 6], damageType: "piercing", properties: ["finesse", "light"] },
  { id: "longsword", name: "Longsword", type: "weapon", price: 15, damageDice: [1, 8], versatileDice: [1, 10], damageType: "slashing", properties: ["versatile"] },
  { id: "quarterstaff", name: "Quarterstaff", type: "weapon", price: 2, damageDice: [1, 6], versatileDice: [1, 8], damageType: "bludgeoning", properties: ["versatile"] },
  { id: "mace", name: "Mace", type: "weapon", price: 4, damageDice: [1, 6], damageType: "bludgeoning" },
  { id: "shortbow", name: "Shortbow", type: "weapon", price: 25, damageDice: [1, 6], damageType: "piercing", properties: ["ranged"], rangeFt: 80, longRangeFt: 240 },
  { id: "longbow", name: "Longbow", type: "weapon", price: 50, damageDice: [1, 8], damageType: "piercing", properties: ["ranged", "heavy"], rangeFt: 150, longRangeFt: 600 },
  // armor & shields
  { id: "leather", name: "Leather Armor", type: "armor", price: 10, acBase: 11 },
  { id: "chain-shirt", name: "Chain Shirt", type: "armor", price: 50, acBase: 13 },
  { id: "chain-mail", name: "Chain Mail", type: "armor", price: 75, acBase: 16, dexCap: 0 },
  { id: "shield", name: "Shield", type: "shield", price: 10, acBonus: 2 },
  // consumables & goods
  { id: "health-potion", name: "Health Potion", type: "consumable", price: 50, heal: [2, 4, 2] },
  { id: "oil-flask", name: "Oil Flask", type: "consumable", price: 5 },
  { id: "scroll-fireball", name: "Scroll of Fireball", type: "consumable", price: 150, spell: "fireball" },
  { id: "scroll-cure-wounds", name: "Scroll of Cure Wounds", type: "consumable", price: 40, spell: "cure-wounds" },
  { id: "scroll-bless", name: "Scroll of Bless", type: "consumable", price: 60, spell: "bless" },
  { id: "scroll-hold-person", name: "Scroll of Hold Person", type: "consumable", price: 80, spell: "hold-person" },
  { id: "travelers-pack", name: "Traveler's Pack", type: "gear", price: 5 },
  { id: "rope-coil", name: "Rope Coil", type: "gear", price: 2 },
  { id: "painted-suns", name: "Painted Suns", type: "trinket", price: 1 },
  { id: "wooden-coins", name: "Wooden Coins", type: "trinket", price: 0 },
  { id: "coin-purse", name: "Coin Purse", type: "trinket", price: 10 },
  { id: "shadow-sigil", name: "Shadow Sigil", type: "trinket", price: 25 },
  { id: "lockknife", name: "Lockknife", type: "trinket", price: 15 },
  { id: "watch-token", name: "Watch Token", type: "trinket", price: 2 },
  { id: "room-keys", name: "Room Keys", type: "trinket", price: 0 },
];

const byId = new Map(ITEMS.map((i) => [i.id, i]));
const byName = new Map(ITEMS.map((i) => [i.name.toLowerCase(), i]));

/** Look up an item by id or (case-insensitive) display name. */
export function findItem(nameOrId: string): ItemDef | undefined {
  const key = nameOrId.trim().toLowerCase();
  return byId.get(key) ?? byName.get(key);
}

export function itemPrice(nameOrId: string): number {
  return findItem(nameOrId)?.price ?? 5;
}

export function sellPrice(nameOrId: string): number {
  return Math.max(1, Math.floor(itemPrice(nameOrId) / 2));
}

export function isWeapon(item: ItemDef | undefined): item is ItemDef & { damageDice: [number, number] } {
  return !!item && item.type === "weapon" && !!item.damageDice;
}
export function isArmor(item: ItemDef | undefined): item is ItemDef {
  return !!item && item.type === "armor";
}
export function isShield(item: ItemDef | undefined): boolean {
  return !!item && item.type === "shield";
}

/** Can this item be equipped right now? */
export function equipSlot(item: ItemDef | undefined): "weapon" | "armor" | "shield" | null {
  if (!item) return null;
  if (item.type === "weapon") return "weapon";
  if (item.type === "armor") return "armor";
  if (item.type === "shield") return "shield";
  return null;
}
