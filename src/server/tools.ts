import fs from "node:fs/promises";
import path from "node:path";
import type { Character } from "./character.js";
import { config } from "./config.js";

export function rollDice(
  sides: number,
  numDice = 1,
  modifier = 0,
): { total: number; rolls: number[]; modifier: number } {
  const rolls: number[] = [];
  for (let i = 0; i < numDice; i += 1) {
    rolls.push(1 + Math.floor(Math.random() * sides));
  }
  const total = rolls.reduce((a, b) => a + b, 0) + modifier;
  return { total, rolls, modifier };
}

export function skillCheck(
  character: Character,
  skill: string,
  dc: number,
): { success: boolean; roll: number; bonus: number; dc: number } {
  const key = skill.toLowerCase() as keyof Character["stats"];
  const bonus =
    character.stats[key] ??
    character.skills[skill.toLowerCase()] ??
    0;
  // crude: treat raw ability score as bonus if it's a core stat name;
  // otherwise use skill map. Ability mods would be (score-10)/2 later.
  const modifier =
    key in character.stats
      ? Math.floor((((character.stats[key] as number) ?? 10) - 10) / 2)
      : bonus;
  const { total } = rollDice(20, 1, modifier);
  return { success: total >= dc, roll: total, bonus: modifier, dc };
}

export async function lookupMonsterStats(
  monsterName: string,
): Promise<Record<string, unknown> | null> {
  const filePath = path.join(
    config.dataDir,
    "monsters",
    `${monsterName.toLowerCase()}.json`,
  );
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Lightweight keyword triggers — hard mechanics stay code-side. */
export function applyMechanicsHints(
  userInput: string,
  character: Character,
): string {
  const lower = userInput.toLowerCase();
  let extra = "";

  if (/\b(roll|check|d20)\b/.test(lower)) {
    const mod = Math.floor((character.stats.str - 10) / 2);
    const result = rollDice(20, 1, mod);
    extra += `\n[Tool Result: d20 + STR mod (${mod}) = ${result.total} (dice ${result.rolls.join(", ")})]`;
  }

  if (/\battack\b/.test(lower)) {
    const atk = rollDice(20, 1, character.attackBonus);
    const dmg = rollDice(character.damageDice[1], character.damageDice[0], 0);
    extra += `\n[Combat stub: attack ${atk.total}, damage ${dmg.total} (${character.damageDice[0]}d${character.damageDice[1]})]`;
  }

  return userInput + extra;
}
