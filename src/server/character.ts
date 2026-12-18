import { appearance, type Appearance } from "./appearance.js";
import { deriveCombat } from "./derived.js";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export type AbilityScores = {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
};

export type Character = {
  appearance?: Appearance;
  id?: string;
  name: string;
  race: string;
  charClass: string;
  stats: AbilityScores;
  skills: Record<string, number>;
  inventory: string[];
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  /** [numDice, sides] e.g. [1, 8] for 1d8 */
  damageDice: [number, number];
  /** Creator profile — who made this character */
  ownerId?: string | null;
  creatorName?: string;
  createdAt?: number;
  bio?: string;
  /** Progression */
  level?: number;
  xp?: number;
  /** Equipped gear (item display names); inventory holds everything carried */
  equipped?: { weapon?: string; armor?: string; shield?: string };
  /** Spell slots remaining, keyed by level ("1".."3") — casters only */
  spellSlots?: Record<string, number>;
  /** Gold pieces */
  gold?: number;
};

export type CharacterInput = Partial<Character> & {
  class?: string;
  max_hp?: number;
  attack_bonus?: number;
  damage_dice?: [number, number];
  char_class?: string;
};

const defaultStats = (): AbilityScores => ({
  str: 10,
  dex: 10,
  con: 10,
  int: 10,
  wis: 10,
  cha: 10,
});

export function buildCharacter(input: CharacterInput = {}): Character {
  const hp = input.hp ?? 10;
  const withDefaults = {
    ...input,
    level: input.level ?? 1,
    xp: input.xp ?? 0,
    gold: input.gold ?? 25,
    equipped: input.equipped ?? defaultEquipped(input),
    spellSlots: input.spellSlots ?? defaultSpellSlots(input.charClass ?? input.class ?? input.char_class ?? "Fighter", input.level ?? 1),
  };
  input = withDefaults;
  const built: Character = {
    id: input.id,
    appearance: input.appearance ? appearance(input.appearance) : undefined,
    name: input.name ?? "Unnamed",
    race: input.race ?? "Human",
    charClass: input.charClass ?? input.char_class ?? input.class ?? "Fighter",
    stats: { ...defaultStats(), ...(input.stats ?? {}) },
    skills: input.skills ?? {},
    inventory: input.inventory ?? [],
    hp,
    maxHp: input.maxHp ?? input.max_hp ?? hp,
    ac: input.ac ?? 10,
    attackBonus: input.attackBonus ?? input.attack_bonus ?? 0,
    damageDice: input.damageDice ?? input.damage_dice ?? [1, 6],
    ownerId: input.ownerId ?? null,
    creatorName: input.creatorName,
    createdAt: input.createdAt,
    bio: input.bio,
    level: input.level ?? 1,
    xp: input.xp ?? 0,
    equipped: input.equipped,
    spellSlots: input.spellSlots,
    gold: input.gold ?? 25,
  };
  // Gear-driven stats: armor sets AC, weapons set attack/damage dice.
  const derived = deriveCombat(built);
  return { ...built, ac: derived.ac, attackBonus: derived.attackBonus, damageDice: derived.damageDice };
}

function defaultEquipped(input: CharacterInput): Character["equipped"] {
  const inv = input.inventory ?? [];
  const find = (name: string) => inv.find((i) => i.toLowerCase() === name.toLowerCase());
  const equipped = {
    weapon: find("Longsword") ?? find("Shortsword") ?? find("Quarterstaff") ?? find("Mace") ?? find("Dagger") ?? find("Handaxe"),
    armor: find("Chain Mail") ?? find("Chain Shirt") ?? find("Leather Armor"),
    shield: find("Shield"),
  };
  return equipped.weapon || equipped.armor || equipped.shield ? equipped : undefined;
}

/** Spell slots for a class at a level — 5e-ish, trimmed to levels 1-3. */
export function spellSlotsFor(charClass: string, level: number): Record<string, number> | undefined {
  const lvl = Math.max(1, Math.min(5, level));
  const table: Record<string, number[][]> = {
    // index 0 = level 1 slots, 1 = level 2, 2 = level 3
    mage: [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
    cleric: [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
  };
  const t = table[charClass.toLowerCase()];
  if (!t) return undefined;
  const out: Record<string, number> = {};
  for (let i = 0; i < 3; i++) {
    const n = t[i]![lvl - 1]!;
    if (n > 0) out[String(i + 1)] = n;
  }
  return out;
}

function defaultSpellSlots(charClass: string, level: number) {
  return spellSlotsFor(charClass, level);
}

export function defaultHero(): Character {
  return buildCharacter({
    name: "Hero",
    race: "Human",
    class: "Fighter",
    stats: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 },
    hp: 12,
    ac: 14,
    attackBonus: 3,
    damageDice: [1, 8],
    inventory: ["longsword", "shield", "traveler's pack"],
  });
}

function charactersDir(): string {
  return path.join(config.dataDir, "characters");
}

export async function loadCharacter(fileName: string): Promise<Character> {
  const filePath = path.join(charactersDir(), fileName);
  const raw = await fs.readFile(filePath, "utf8");
  return buildCharacter(JSON.parse(raw) as CharacterInput);
}

export async function saveCharacter(
  character: Character,
  fileName?: string,
): Promise<string> {
  const name = fileName ?? `${character.name.toLowerCase()}.json`;
  const dir = charactersDir();
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, name);
  await fs.writeFile(filePath, JSON.stringify(character, null, 2), "utf8");
  return name;
}

export async function getOrCreateHero(): Promise<Character> {
  try {
    return await loadCharacter("hero.json");
  } catch {
    const hero = defaultHero();
    await saveCharacter(hero, "hero.json");
    return hero;
  }
}

export const CLASS_BASE: Record<string, { maxHp: number; ac: number; damageDice: [number, number]; attackBonus: number; label: string }> = {
  Fighter: { maxHp: 12, ac: 14, damageDice: [1, 8], attackBonus: 3, label: "Fighter" },
  Rogue: { maxHp: 9, ac: 13, damageDice: [1, 6], attackBonus: 3, label: "Rogue" },
  Mage: { maxHp: 6, ac: 12, damageDice: [1, 6], attackBonus: 2, label: "Mage" },
  Cleric: { maxHp: 10, ac: 13, damageDice: [1, 8], attackBonus: 2, label: "Cleric" },
};

export const RACE_BASE: Record<
  string,
  { str?: number; dex?: number; con?: number; int?: number; wis?: number; cha?: number }
> = {
  Human: {},
  Elf: { dex: 2, int: 1 },
  Dwarf: { con: 2, str: 1 },
  Orc: { str: 2, con: 1 },
  Mystic: { int: 2, wis: 1 },
};

function roll4d6DropLowest(): number {
  const rolls = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 6));
  rolls.sort((a, b) => a - b);
  return rolls.slice(1).reduce((a, b) => a + b, 0);
}

export function rollStats(race = "Human"): AbilityScores {
  const raceBonus = RACE_BASE[race] ?? {};
  const out: AbilityScores = {
    str: roll4d6DropLowest(),
    dex: roll4d6DropLowest(),
    con: roll4d6DropLowest(),
    int: roll4d6DropLowest(),
    wis: roll4d6DropLowest(),
    cha: roll4d6DropLowest(),
  };
  if (raceBonus.str) out.str += raceBonus.str;
  if (raceBonus.dex) out.dex += raceBonus.dex;
  if (raceBonus.con) out.con += raceBonus.con;
  if (raceBonus.int) out.int += raceBonus.int;
  if (raceBonus.wis) out.wis += raceBonus.wis;
  if (raceBonus.cha) out.cha += raceBonus.cha;
  return out;
}

export function createCharacter(opts: {
  appearance?: Appearance;
  name: string;
  race?: string;
  charClass?: string;
  /** Partial stats are merged over the 10s — derived values need complete scores */
  stats?: Partial<AbilityScores>;
}): Character {
  const race = opts.race ?? "Human";
  const charClass = opts.charClass ?? "Fighter";
  const classDef = CLASS_BASE[charClass] ?? CLASS_BASE.Fighter!;
  // Merge partial stats over the defaults BEFORE deriving HP/attack bonus,
  // so { dex: 16 } doesn't poison con/str-derived numbers with NaN.
  const stats: AbilityScores = opts.stats ? { ...defaultStats(), ...opts.stats } : rollStats(race);
  const conMod = Math.floor((stats.con - 10) / 2);
  const maxHp = Math.max(1, classDef.maxHp + conMod * 2);
  const kits: Record<string, string[]> = {
    Fighter: ["Longsword", "Shield", "Chain Shirt", "Traveler's Pack"],
    Rogue: ["Shortsword", "Dagger", "Leather Armor", "Traveler's Pack"],
    Mage: ["Quarterstaff", "Traveler's Pack"],
    Cleric: ["Mace", "Shield", "Chain Shirt", "Traveler's Pack"],
  };
  return buildCharacter({
    appearance: opts.appearance,
    name: opts.name.trim() || "Wanderer",
    race,
    class: charClass,
    stats,
    hp: maxHp,
    ac: classDef.ac,
    attackBonus: classDef.attackBonus + Math.floor((stats.str - 10) / 2),
    damageDice: classDef.damageDice,
    inventory: kits[charClass] ?? ["Traveler's Pack"],
  });
}
