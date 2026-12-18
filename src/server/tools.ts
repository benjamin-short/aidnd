import type { Character } from "./character.js";

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function rollDice(
  sides: number,
  numDice = 1,
  modifier = 0,
): { total: number; rolls: number[]; modifier: number; numDice: number; sides: number } {
  const rolls: number[] = [];
  for (let i = 0; i < numDice; i += 1) {
    rolls.push(1 + Math.floor(Math.random() * sides));
  }
  const total = rolls.reduce((a, b) => a + b, 0) + modifier;
  return { total, rolls, modifier, numDice, sides };
}

export type D20Result = {
  rolls: number[];
  /** The kept die (after advantage/disadvantage) */
  natural: number;
  total: number;
  advantage: boolean;
  disadvantage: boolean;
};

/** Roll a d20 with advantage/disadvantage cancellation (both = straight roll). */
export function rollD20(modifier = 0, opts: { advantage?: boolean; disadvantage?: boolean } = {}): D20Result {
  const adv = !!opts.advantage && !opts.disadvantage;
  const dis = !!opts.disadvantage && !opts.advantage;
  const a = 1 + Math.floor(Math.random() * 20);
  if (!adv && !dis) {
    return { rolls: [a], natural: a, total: a + modifier, advantage: false, disadvantage: false };
  }
  const b = 1 + Math.floor(Math.random() * 20);
  const natural = adv ? Math.max(a, b) : Math.min(a, b);
  return { rolls: [a, b], natural, total: natural + modifier, advantage: adv, disadvantage: dis };
}

export type ActionResult = {
  kind: "attack" | "check" | "damage" | "heal" | "roll";
  label: string;
  detail: string;
  /** Optional character HP delta applied by the session layer */
  hpDelta?: number;
  /** Structured payload for UI chips */
  meta?: Record<string, unknown>;
};

export function attackAction(character: Character): ActionResult {
  const atk = rollDice(20, 1, character.attackBonus);
  const dmg = rollDice(
    character.damageDice[1],
    character.damageDice[0],
    abilityMod(character.stats.str),
  );
  return {
    kind: "attack",
    label: `Attack (d20 +${character.attackBonus})`,
    detail: `Roll ${atk.total} (${atk.rolls[0]} + ${character.attackBonus}) · damage ${dmg.total} (${character.damageDice[0]}d${character.damageDice[1]}${abilityMod(character.stats.str) !== 0 ? ` + ${abilityMod(character.stats.str)} STR` : ""})`,
    meta: { attack: atk, damage: dmg },
  };
}

export function skillCheckAction(
  character: Character,
  skill: string,
  dc = 15,
): ActionResult {
  const key = skill.toLowerCase();
  const core = ["str", "dex", "con", "int", "wis", "cha"] as const;
  let modifier = 0;
  if ((core as readonly string[]).includes(key)) {
    modifier = abilityMod(character.stats[key as keyof Character["stats"]]);
  } else {
    modifier = character.skills[key] ?? abilityMod(character.stats.str);
  }
  const roll = rollDice(20, 1, modifier);
  const success = roll.total >= dc;
  return {
    kind: "check",
    label: `Check: ${skill} vs DC ${dc}`,
    detail: `Roll ${roll.total} (${roll.rolls[0]}${modifier >= 0 ? " +" : ""}${modifier}) · ${success ? "SUCCESS" : "FAILURE"}`,
    meta: { roll, success, dc, skill: key, modifier },
  };
}

export function damageAction(_character: Character, amount: number): ActionResult {
  const amt = Math.max(0, Math.round(amount));
  return {
    kind: "damage",
    label: "Take damage",
    detail: `-${amt} HP`,
    hpDelta: -amt,
    meta: { amount: amt },
  };
}

export function healAction(character: Character, amount: number): ActionResult {
  const room = Math.max(0, character.maxHp - character.hp);
  const amt = Math.min(Math.max(0, Math.round(amount)), room);
  return {
    kind: "heal",
    label: "Heal",
    detail: amt > 0 ? `+${amt} HP` : "Already at full HP",
    hpDelta: amt,
    meta: { amount: amt },
  };
}

export function formatActionResult(result: ActionResult): string {
  return `[${result.label}: ${result.detail}]`;
}
