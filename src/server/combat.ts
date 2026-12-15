import type { Character } from "./character.js";
import { abilityMod, rollDice } from "./tools.js";

/**
 * Combat engine — Baldur's Gate 3 / D&D 5e rules adapted for aidnd.
 * See data/rules/combat.md for the ruleset this implements.
 */

export type MonsterStats = {
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  /** DEX modifier for initiative rolls (from the monster file) */
  dexMod?: number;
  notes?: string;
};

export type CombatantId = "player" | "monster";

/** One action per turn, BG3-style. "end-turn" hands the fight to the monster. */
export type PlayerCombatAction = "attack" | "dash" | "disengage" | "dodge" | "end-turn";

export type InitiativeRoll = {
  who: CombatantId;
  /** The bare d20 */
  roll: number;
  /** DEX modifier */
  mod: number;
  /** roll + mod */
  total: number;
};

/** Speed 30 ft at 10 world px per ft (see data/rules/combat.md). */
export const COMBAT_SPEED_FT = 30;
export const PX_PER_FT = 10;
export const MOVEMENT_PER_TURN = COMBAT_SPEED_FT * PX_PER_FT;

/**
 * Melee reach: 6 ft at playfield scale. An attack (or an opportunity
 * attack) only connects when the attacker is within this many world px of
 * the target. The web client mirrors this as COMBAT_REACH_PX.
 */
export const MELEE_REACH_FT = 6;
export const REACH_PX = MELEE_REACH_FT * PX_PER_FT;

export type CombatState = {
  active: boolean;
  monster: MonsterStats;
  round: number;
  lastAction: "player" | "monster" | null;
  /**
   * d20 + DEX rolls made once at combat start, highest first (ties favor the
   * player). The order stands for the whole fight. `cursor` indexes whose
   * turn it is within `order`; the round advances when the cursor wraps.
   */
  initiative: {
    rolls: InitiativeRoll[];
    order: CombatantId[];
    cursor: number;
    /** Legacy shape from older saves — kept so old sessions keep loading. */
    monsterFirst?: boolean;
    player?: number;
    monster?: number;
    playerWins?: boolean;
  } | null;
  /** Dodge action: attacks against the player have disadvantage until her next turn */
  dodging: boolean;
  /** Disengage action: the player's movement doesn't provoke opportunity attacks this turn */
  disengaged: boolean;
  /** The player's one action for this turn is spent */
  actionUsed: boolean;
  /** Movement budget for this turn, in world px */
  movement: { used: number; max: number };
  /**
   * Where the monster stands in the scene (world px). World encounters seed
   * it from the hotspot; the monster moves toward the player on its turn.
   * Null for practice fights — the monster is a set piece there.
   */
  monsterPos?: { x: number; y: number } | null;
  /**
   * World encounter this fight came from — the scene + hotspot the monster
   * was placed at. Null for practice fights started from the menu. On victory
   * the spot is marked slain so the monster stays down for the session.
   */
  source?: { scene: string; hotspotId: string } | null;
  /** Legacy: older saves used "defending" (AC +2) before Dodge replaced it. */
  defending?: boolean;
};

const d20 = () => 1 + Math.floor(Math.random() * 20);

export function createCombat(
  name: string,
  stats: Partial<MonsterStats> = {},
  playerInitiative?: { roll: number; mod: number },
  source?: { scene: string; hotspotId: string } | null,
  monsterPos?: { x: number; y: number } | null,
): CombatState {
  const hp = stats.hp ?? 7;
  const p = playerInitiative ?? { roll: d20(), mod: 0 };
  const m = { roll: d20(), mod: stats.dexMod ?? 0 };
  const rolls: InitiativeRoll[] = [
    { who: "player", roll: p.roll, mod: p.mod, total: p.roll + p.mod },
    { who: "monster", roll: m.roll, mod: m.mod, total: m.roll + m.mod },
  ];
  // Highest initiative acts first; ties favor the player.
  rolls.sort((a, b) => (a.total !== b.total ? b.total - a.total : a.who === "player" ? -1 : 1));
  const order = rolls.map((r) => r.who);
  return {
    active: true,
    round: 1,
    lastAction: null,
    initiative: {
      rolls,
      order,
      // whoever rolled highest acts first — the cursor starts there
      cursor: 0,
      player: p.roll + p.mod,
      monster: m.roll + m.mod,
      playerWins: order[0] === "player",
    },
    dodging: false,
    disengaged: false,
    actionUsed: false,
    movement: { used: 0, max: MOVEMENT_PER_TURN },
    monsterPos: monsterPos ? { x: monsterPos.x, y: monsterPos.y } : null,
    monster: {
      name: name || stats.name || "Goblin",
      hp,
      maxHp: stats.maxHp ?? hp,
      ac: stats.ac ?? 15,
      attackBonus: stats.attackBonus ?? 4,
      damageDice: stats.damageDice ?? [1, 6],
      dexMod: stats.dexMod,
      notes: stats.notes,
    },
    source: source ?? null,
  };
}

export function playerAttack(
  character: Character,
  combat: CombatState,
): {
  hit: boolean;
  damage: number;
  attackRoll: number;
  damageRoll: number;
  dmgBreakdown: string;
  monsterHpAfter: number;
  monsterDefeated: boolean;
} {
  const atk = rollDice(20, 1, character.attackBonus);
  const hit = atk.total >= combat.monster.ac;
  const dmgMod = abilityMod(character.stats.str);
  const dmgRoll = rollDice(
    character.damageDice[1],
    character.damageDice[0],
    dmgMod,
  );
  const damage = hit ? dmgRoll.total : 0;
  const monsterHpAfter = Math.max(0, combat.monster.hp - damage);
  const monsterDefeated = monsterHpAfter <= 0;

  return {
    hit,
    damage,
    attackRoll: atk.total,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${character.damageDice[0]}d${character.damageDice[1]}${dmgMod !== 0 ? ` + ${dmgMod >= 0 ? "+" : ""}${dmgMod}` : ""}`,
    monsterHpAfter,
    monsterDefeated,
  };
}

export function monsterAttack(
  character: Character,
  combat: CombatState,
): {
  hit: boolean;
  damage: number;
  attackRoll: number;
  /** d20 results behind the attack roll (two when the target is dodging) */
  rolls: number[];
  damageRoll: number;
  dmgBreakdown: string;
  /** Attacks against a dodging target roll with disadvantage (2d20, lowest) */
  disadvantage: boolean;
  characterHpAfter: number;
  defeated: boolean;
} {
  const dodging = combat.dodging === true || combat.defending === true;
  let attackTotal: number;
  let rolls: number[];
  if (dodging) {
    // Disadvantage: two d20, use the lower (before the bonus)
    const a = rollDice(20, 1, 0).rolls[0]!;
    const b = rollDice(20, 1, 0).rolls[0]!;
    rolls = [a, b];
    attackTotal = Math.min(a, b) + combat.monster.attackBonus;
  } else {
    const atk = rollDice(20, 1, combat.monster.attackBonus);
    rolls = [atk.rolls[0]!];
    attackTotal = atk.total;
  }
  const ac = character.ac;
  const hit = attackTotal >= ac;
  const dmgRoll = rollDice(combat.monster.damageDice[1], combat.monster.damageDice[0], 0);
  const damage = hit ? Math.max(0, dmgRoll.total) : 0;
  const characterHpAfter = Math.max(0, character.hp - damage);
  return {
    hit,
    damage,
    attackRoll: attackTotal,
    rolls,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${combat.monster.damageDice[0]}d${combat.monster.damageDice[1]}`,
    disadvantage: dodging,
    characterHpAfter,
    defeated: characterHpAfter <= 0,
  };
}

export function monsterHpBar(combat: CombatState): string {
  return `${combat.monster.name} HP ${combat.monster.hp}/${combat.monster.maxHp} · AC ${combat.monster.ac}`;
}
