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
  return {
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
  };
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
