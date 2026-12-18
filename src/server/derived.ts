import { abilityMod } from "./tools.js";
import { findItem, type ItemDef } from "./items.js";
import type { Character } from "./character.js";

export type Derived = {
  ac: number;
  attackBonus: number;
  /** [numDice, sides] of the equipped weapon (or fists) */
  damageDice: [number, number];
  /** Ability mod added to damage rolls */
  damageMod: number;
  /** Ability mod used for attacks (finesse/ranged aware) */
  attackAbility: "str" | "dex";
  /** Weapon damage type, for surfaces/resistances */
  damageType: string;
  weaponName: string;
  proficiency: number;
  /** Attack mode — melee weapons can't swing from across the room */
  ranged: boolean;
  weaponRangeFt?: number;
  versatile: boolean;
};

export function proficiencyFor(level: number | undefined): number {
  return 2 + Math.floor((Math.max(1, level ?? 1) - 1) / 4);
}

function equippedWeapon(c: Character): ItemDef | undefined {
  const name = c.equipped?.weapon ?? c.inventory.find((i) => findItem(i)?.type === "weapon");
  return name ? findItem(name) : undefined;
}

export function equippedArmor(c: Character): ItemDef | undefined {
  const name = c.equipped?.armor;
  return name ? findItem(name) : undefined;
}

export function equippedShield(c: Character): ItemDef | undefined {
  const name = c.equipped?.shield;
  return name ? findItem(name) : undefined;
}

/**
 * Effective combat stats from base sheet + equipped gear. Falls back to the
 * stored attackBonus/ac when the character carries no recognizable gear, so
 * legacy sheets keep working.
 */
export function deriveCombat(c: Character): Derived {
  const level = c.level ?? 1;
  const proficiency = proficiencyFor(level);
  const weapon = equippedWeapon(c);
  const armor = equippedArmor(c);
  const shield = equippedShield(c);

  const dexMod = abilityMod(c.stats.dex);
  const strMod = abilityMod(c.stats.str);

  // --- AC ---
  let ac: number;
  if (armor?.acBase != null) {
    const dexCap = armor.dexCap ?? 99;
    ac = armor.acBase + Math.min(dexMod, dexCap);
  } else {
    ac = 10 + dexMod;
  }
  if (shield?.acBonus) ac += shield.acBonus;
  // Legacy sheets with no recognized armor keep their stored AC
  if (!armor && !shield && c.ac && !c.equipped) ac = c.ac;

  // --- attack ---
  const props = weapon?.properties ?? [];
  const finesse = props.includes("finesse");
  const ranged = props.includes("ranged");
  const attackAbility: "str" | "dex" = ranged ? "dex" : finesse ? (dexMod >= strMod ? "dex" : "str") : "str";
  const atkMod = abilityMod(c.stats[attackAbility]);

  // Legacy sheets with no gear at all keep their stored attack/damage values.
  const anyEquipped = !!(c.equipped && (c.equipped.weapon || c.equipped.armor || c.equipped.shield));
  let damageDice: [number, number];
  let versatile = false;
  if (weapon?.damageDice) {
    damageDice = [...weapon.damageDice] as [number, number];
    if (weapon.versatileDice && !c.equipped?.shield) {
      damageDice = [...weapon.versatileDice] as [number, number];
      versatile = true;
    }
  } else if (!anyEquipped && c.damageDice) {
    damageDice = c.damageDice;
  } else {
    damageDice = [1, 4]; // improvised / fists
  }

  const attackBonus = weapon || anyEquipped ? proficiency + atkMod : c.attackBonus;

  return {
    ac,
    attackBonus,
    damageDice,
    damageMod: weapon ? atkMod : Math.floor((c.stats.str - 10) / 2),
    attackAbility,
    damageType: weapon?.damageType ?? "bludgeoning",
    weaponName: weapon?.name ?? "Fists",
    proficiency,
    ranged,
    weaponRangeFt: weapon?.rangeFt,
    versatile,
  };
}

/** Recompute sheet-facing fields (ac, attackBonus, damageDice) from gear. */
export function refreshDerived(c: Character): Character {
  const d = deriveCombat(c);
  return { ...c, ac: d.ac, attackBonus: d.attackBonus, damageDice: d.damageDice };
}
