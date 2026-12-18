/**
 * Spellcasting — BG3-style prepared spells, slots and concentration.
 * Damage and healing are resolved here; conditions live in combat.ts.
 */
import { abilityMod, rollD20, rollDice } from "./tools.js";
import type { Character } from "./character.js";

export type SpellSchool = "evocation" | "abjuration" | "necromancy" | "illusion" | "enchantment" | "conjuration";

export type SpellDef = {
  id: string;
  name: string;
  level: number; // 0 = cantrip
  school: SpellSchool;
  /** "attack" = spell attack roll, "save" = target saves, "auto" = auto-hit */
  kind: "attack" | "save" | "auto";
  /** save ability for "save" spells */
  save?: "dex" | "wis" | "con" | "str" | "cha";
  rangeFt: number;
  /** dice expression for damage (rolls scale with slot level for leveled spells) */
  damage?: { dice: [number, number]; perSlotAbove?: number; type: string };
  heal?: { dice: [number, number]; perSlotAbove?: number };
  /** condition applied on a failed save / hit (save-spells) */
  condition?: { id: "prone" | "poisoned" | "frightened" | "grappled"; rounds: number };
  concentration?: boolean;
  description: string;
  classes: Array<"mage" | "cleric">;
};

export const SPELLS: SpellDef[] = [
  {
    id: "fire-bolt", name: "Fire Bolt", level: 0, school: "evocation", kind: "attack",
    rangeFt: 120, damage: { dice: [1, 10], type: "fire" },
    description: "A mote of fire hurls at one creature. On a hit, it burns.",
    classes: ["mage"],
  },
  {
    id: "sacred-flame", name: "Sacred Flame", level: 0, school: "evocation", kind: "save", save: "dex",
    rangeFt: 60, damage: { dice: [1, 8], type: "radiant" },
    description: "Radiance sears one creature. DEX save or take radiant damage.",
    classes: ["cleric"],
  },
  {
    id: "cure-wounds", name: "Cure Wounds", level: 1, school: "abjuration", kind: "auto",
    rangeFt: 5, heal: { dice: [1, 8], perSlotAbove: 1 },
    description: "Touch a creature; it regains 1d8 + WIS. Higher slots add 1d8 each.",
    classes: ["cleric"],
  },
  {
    id: "healing-word", name: "Healing Word", level: 1, school: "abjuration", kind: "auto",
    rangeFt: 60, heal: { dice: [1, 4], perSlotAbove: 1 },
    description: "A word of mending. A wounded ally regains 1d4 + WIS.",
    classes: ["cleric"],
  },
  {
    id: "fireball", name: "Fireball", level: 3, school: "evocation", kind: "save", save: "dex",
    rangeFt: 150, damage: { dice: [8, 6], perSlotAbove: 1, type: "fire" },
    description: "A burst of flame. DEX save or 8d6 fire (half on save). Ignites oil and alcohol.",
    classes: ["mage"],
  },
  {
    id: "burning-hands", name: "Burning Hands", level: 1, school: "evocation", kind: "save", save: "dex",
    rangeFt: 15, damage: { dice: [3, 6], type: "fire" },
    description: "Flames sheet from your fingertips. DEX save or 3d6 fire (half on save).",
    classes: ["mage"],
  },
  {
    id: "hold-person", name: "Hold Person", level: 2, school: "enchantment", kind: "save", save: "wis",
    rangeFt: 60, condition: { id: "grappled", rounds: 3 }, concentration: true,
    description: "Humanoid paralyzed in place. WIS save each round or it cannot act.",
    classes: ["cleric"],
  },
  {
    id: "bless", name: "Bless", level: 1, school: "enchantment", kind: "auto",
    rangeFt: 30, concentration: true,
    description: "Up to three creatures add +1d4 to attack rolls and saves while you concentrate.",
    classes: ["cleric"],
  },
  {
    id: "inflict-wounds", name: "Inflict Wounds", level: 1, school: "necromancy", kind: "attack",
    rangeFt: 5, damage: { dice: [3, 10], type: "necrotic" },
    description: "A melee spell attack; on a hit, necrotic energy tears at the target.",
    classes: ["cleric"],
  },
  {
    id: "scorching-ray", name: "Scorching Ray", level: 2, school: "evocation", kind: "attack",
    rangeFt: 120, damage: { dice: [2, 6], perSlotAbove: 1, type: "fire" },
    description: "A searing ray. Spell attack; on a hit, 2d6 fire (+1d6 per slot above 2nd).",
    classes: ["mage"],
  },
];

export const SPELL_BY_ID = new Map(SPELLS.map((s) => [s.id, s]));

export function knownSpells(charClass: string): SpellDef[] {
  const cls = charClass.toLowerCase() as "mage" | "cleric";
  return SPELLS.filter((s) => s.classes.includes(cls) && true);
}

/** Max slot level the caster can use right now (null if none known/left). */
export function hasSlot(c: Character, level: number): boolean {
  return (c.spellSlots?.[String(level)] ?? 0) > 0;
}

export function spendSlot(c: Character, level: number): boolean {
  const key = String(level);
  const left = c.spellSlots?.[key] ?? 0;
  if (left <= 0) return false;
  c.spellSlots = { ...c.spellSlots, [key]: left - 1 };
  return true;
}

/** Highest slot level available, for auto-upcasting. 0 = cantrip only. */
export function bestSlot(c: Character, maxLevel: number): number {
  for (let l = maxLevel; l >= 1; l--) if ((c.spellSlots?.[String(l)] ?? 0) > 0) return l;
  return 0;
}

export function spellAttackMod(c: Character): number {
  const mod = c.charClass.toLowerCase() === "cleric" ? abilityMod(c.stats.wis) : abilityMod(c.stats.int);
  return mod + (2 + Math.floor(((c.level ?? 1) - 1) / 4));
}

export function spellSaveDC(c: Character): number {
  const mod = c.charClass.toLowerCase() === "cleric" ? abilityMod(c.stats.wis) : abilityMod(c.stats.int);
  return 8 + mod + (2 + Math.floor(((c.level ?? 1) - 1) / 4));
}

export function spellcastingAbilityMod(c: Character): number {
  return c.charClass.toLowerCase() === "cleric" ? abilityMod(c.stats.wis) : abilityMod(c.stats.int);
}

/** A spell attack roll with advantage/disadvantage folded in. */
export function spellAttackRoll(c: Character, opts: { advantage?: boolean; disadvantage?: boolean } = {}) {
  return rollD20(spellAttackMod(c), opts);
}

/** Save roll for a target: d20 + ability mod (advantage/disadvantage supported). */
export function savingThrow(mod: number, opts: { advantage?: boolean; disadvantage?: boolean } = {}) {
  return rollD20(mod, opts);
}

export function spellDamage(spell: SpellDef, slotLevel: number): { dice: [number, number]; rolls: number[]; total: number } {
  const base = spell.damage!;
  const extra = Math.max(0, slotLevel - spell.level) * (base.perSlotAbove ?? 0);
  const dice: [number, number] = [base.dice[0] + extra, base.dice[1]];
  const r = rollDice(dice[1], dice[0], 0);
  return { dice, rolls: r.rolls, total: r.total };
}

export function spellHeal(spell: SpellDef, slotLevel: number, mod: number) {
  const base = spell.heal!;
  const extra = Math.max(0, slotLevel - spell.level) * (base.perSlotAbove ?? 0);
  const r = rollDice(base.dice[1], base.dice[0] + extra, mod);
  return { rolls: r.rolls, total: r.total };
}

/** Restore all slots (long rest / level up). */
export function restoreSlots(c: Character): Character {
  if (!c.spellSlots) return c;
  const fresh: Record<string, number> = {};
  for (const [lvl, max] of Object.entries(maxSlots(c.charClass, c.level ?? 1))) fresh[lvl] = max;
  return { ...c, spellSlots: fresh };
}

export function maxSlots(charClass: string, level: number): Record<string, number> {
  const lvl = Math.max(1, Math.min(5, level));
  const table: Record<string, number[][]> = {
    mage: [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
    cleric: [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
  };
  const t = table[charClass.toLowerCase()];
  if (!t) return {};
  const out: Record<string, number> = {};
  for (let i = 0; i < 3; i++) {
    const n = t[i]![lvl - 1]!;
    if (n > 0) out[String(i + 1)] = n;
  }
  return out;
}
