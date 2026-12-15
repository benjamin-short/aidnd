import type { Character } from "./character.js";
import { abilityMod, rollDice } from "./tools.js";

/**
 * Combat engine — Baldur's Gate 3 / D&D 5e rules adapted for aidnd.
 * See data/rules/combat.md for the ruleset this implements.
 *
 * Fights involve multiple combatants: party members plus any number of
 * monsters (an encounter can bring a pack). Everyone rolls initiative once;
 * the order stands all fight and the cursor indexes whose slot is next.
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

/** One action per turn, BG3-style. "end-turn" advances initiative. */
export type PlayerCombatAction =
  | "attack"
  | "move"
  | "skip-offline"
  | "second-wind"
  | "dash"
  | "disengage"
  | "dodge"
  | "end-turn";

export type Initiative = { roll: number; mod: number; total: number };

export type PlayerCombatant = {
  id: string;
  userId?: string | null;
  pos?: { x: number; y: number } | null;
  dodging?: boolean;
  windUsed?: boolean;
  kind: "player";
  name: string;
  dexMod: number;
  initiative: Initiative;
};

export type MonsterCombatant = {
  id: string;
  kind: "monster";
  /** Monster data id (data/monsters/<id>.json) */
  refId: string;
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  dexMod: number;
  /**
   * Where it stands in the scene (world px); it moves toward the player on
   * its slot. Null for practice fights — a set piece with no reach checks.
   */
  pos: { x: number; y: number } | null;
  /** The hotspot this monster came from (the encounter's origin) */
  hotspotId?: string;
  alive: boolean;
  reacted?: boolean;
  initiative: Initiative;
};

export type Combatant = PlayerCombatant | MonsterCombatant;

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
  lastExchange?: string;
  active: boolean;
  /** The player plus every monster in the encounter, in spawn order */
  combatants: Combatant[];
  round: number;
  lastAction: "player" | "monster" | null;
  /**
   * Initiative order (combatant ids), highest total first, ties favoring the
   * player; rolled once at combat start. `cursor` indexes whose slot is next;
   * the round advances when the cursor wraps.
   */
  initiative: { order: string[]; cursor: number } | null;
  /** Dodge: attacks against the player have disadvantage until their next turn */
  dodging: boolean;
  /** Disengage: the player's movement doesn't provoke opportunity attacks this turn */
  disengaged: boolean;
  /** The player's one action for this turn is spent */
  actionUsed: boolean;
  /** Movement budget for this turn, in world px */
  movement: { used: number; max: number };
  /**
   * World encounter this fight came from — the scene + hotspot engaged.
   * Null for practice fights. On victory the spot is marked slain so the
   * monsters stay down for the session.
   */
  source?: { scene: string; hotspotId: string } | null;
};

const d20 = () => 1 + Math.floor(Math.random() * 20);

export function initiative(mod: number): Initiative {
  const roll = d20();
  return { roll, mod, total: roll + mod };
}

/** A monster to place into a fresh fight. */
export type MonsterSeed = {
  refId: string;
  stats: MonsterStats;
  pos: { x: number; y: number } | null;
  hotspotId?: string;
};

export const JOIN_RADIUS = 300;
export function compareInitiative(a: Combatant, b: Combatant) {
  return b.initiative.total - a.initiative.total || Number(b.kind === "player") - Number(a.kind === "player");
}

export function addHero(
  combat: CombatState,
  userId: string,
  actor: Character,
  pos: { x: number; y: number },
  opening = false,
) {
  const init = combat.initiative!;
  const current = init.order[init.cursor];
  const dexMod = abilityMod(actor.stats.dex);
  combat.combatants.push({
    id: `hero:${userId}`,
    kind: "player",
    userId,
    name: actor.name,
    dexMod,
    initiative: initiative(dexMod),
    pos: { x: pos.x, y: pos.y },
  });
  init.order = [...combat.combatants].sort(compareInitiative).map((c) => c.id);
  init.cursor = opening ? 0 : init.order.indexOf(current!);
}

export function createCombat(opts: {
  playerName: string;
  playerDexMod: number;
  monsters: MonsterSeed[];
  source?: { scene: string; hotspotId: string } | null;
}): CombatState {
  const player: PlayerCombatant = {
    id: "player",
    kind: "player",
    name: opts.playerName,
    dexMod: opts.playerDexMod,
    initiative: initiative(opts.playerDexMod),
  };
  // Duplicate monster names get numbered so cards/labels stay distinguishable
  const seen = new Map<string, number>();
  const monsters: MonsterCombatant[] = opts.monsters.map((seed, i) => {
    const base = seed.stats.name || seed.refId;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const stats = seed.stats;
    return {
      id: `${seed.refId}-${i + 1}`,
      kind: "monster" as const,
      refId: seed.refId,
      name: n > 1 ? `${base} ${n}` : base,
      hp: stats.hp,
      maxHp: stats.maxHp ?? stats.hp,
      ac: stats.ac,
      attackBonus: stats.attackBonus,
      damageDice: stats.damageDice,
      dexMod: stats.dexMod ?? 0,
      pos: seed.pos ? { x: seed.pos.x, y: seed.pos.y } : null,
      hotspotId: seed.hotspotId,
      alive: true,
      initiative: initiative(stats.dexMod ?? 0),
    };
  });

  // Highest initiative acts first; ties favor the player, then spawn order
  const all = [player, ...monsters];
  const ordered = [...all].sort(compareInitiative);

  return {
    active: true,
    combatants: all,
    round: 1,
    lastAction: null,
    initiative: { order: ordered.map((c) => c.id), cursor: 0 },
    dodging: false,
    disengaged: false,
    actionUsed: false,
    movement: { used: 0, max: MOVEMENT_PER_TURN },
    source: opts.source ?? null,
  };
}

export const livingMonsters = (combat: CombatState): MonsterCombatant[] =>
  combat.combatants.filter((c): c is MonsterCombatant => c.kind === "monster" && c.alive);

export const allMonstersDown = (combat: CombatState): boolean => livingMonsters(combat).length === 0;

/**
 * Best-effort migration of saves from before combatants existed (a single
 * `monster` field). Returns null when the shape is unrecognizable.
 */
export function migrateLegacyCombat(raw: unknown): CombatState | null {
  try {
    const r = raw as Record<string, any>;
    if (!r || !r.monster || Array.isArray(r.combatants)) return null;
    const m = r.monster;
    const legacyInit = r.initiative ?? {};
    const id = String(m.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const order: string[] =
      Array.isArray(legacyInit.order) && legacyInit.order.includes("player") && legacyInit.order.length === 2
        ? legacyInit.order.map((w: string) => (w === "monster" ? id : w))
        : legacyInit.playerWins === false
          ? [id, "player"]
          : ["player", id];
    const player: PlayerCombatant = {
      id: "player",
      kind: "player",
      name: "You",
      dexMod: 0,
      dodging: !!(r.dodging || r.defending),
      initiative: {
        roll: 0,
        mod: 0,
        total: legacyInit.rolls?.find((x: any) => x.who === "player")?.total ?? legacyInit.player ?? 10,
      },
    };
    const monster: MonsterCombatant = {
      id,
      kind: "monster",
      refId: String(m.name).toLowerCase(),
      name: m.name,
      hp: m.hp ?? 7,
      maxHp: m.maxHp ?? m.hp ?? 7,
      ac: m.ac ?? 15,
      attackBonus: m.attackBonus ?? 4,
      damageDice: m.damageDice ?? [1, 6],
      dexMod: m.dexMod ?? 0,
      pos: r.monsterPos ? { x: r.monsterPos.x, y: r.monsterPos.y } : null,
      alive: (m.hp ?? 0) > 0,
      initiative: {
        roll: 0,
        mod: 0,
        total: legacyInit.rolls?.find((x: any) => x.who === "monster")?.total ?? legacyInit.monster ?? 10,
      },
    };
    const cursor = order.indexOf("player");
    return {
      active: r.active === true,
      combatants: [player, monster],
      round: r.round ?? 1,
      lastAction: r.lastAction ?? null,
      initiative: { order, cursor },
      dodging: r.dodging === true || r.defending === true,
      disengaged: r.disengaged === true,
      actionUsed: r.actionUsed === true,
      movement: r.movement ?? { used: 0, max: MOVEMENT_PER_TURN },
      source: r.source ?? null,
    };
  } catch {
    return null;
  }
}

export function playerAttack(
  character: Character,
  combat: CombatState,
  target: MonsterCombatant,
): {
  hit: boolean;
  damage: number;
  attackRoll: number;
  damageRoll: number;
  dmgBreakdown: string;
  targetId: string;
  targetHpAfter: number;
  targetDefeated: boolean;
  allDown: boolean;
} {
  const atk = rollDice(20, 1, character.attackBonus);
  const crit = atk.rolls[0] === 20;
  const hit = crit || (atk.rolls[0] !== 1 && atk.total >= target.ac);
  const dmgMod = abilityMod(character.stats.str);
  const dmgRoll = rollDice(character.damageDice[1], character.damageDice[0] * (crit ? 2 : 1), dmgMod);
  const damage = hit ? Math.max(0, dmgRoll.total) : 0;
  target.hp = Math.max(0, target.hp - damage);
  target.alive = target.hp > 0;

  return {
    hit,
    damage,
    attackRoll: atk.total,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${character.damageDice[0] * (crit ? 2 : 1)}d${character.damageDice[1]}${dmgMod !== 0 ? ` ${dmgMod >= 0 ? "+" : ""}${dmgMod}` : ""}`,
    targetId: target.id,
    targetHpAfter: target.hp,
    targetDefeated: !target.alive,
    allDown: allMonstersDown(combat),
  };
}

export function monsterAttack(
  character: Character,
  monster: MonsterCombatant,
  dodging: boolean,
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
  let attackTotal: number;
  let rolls: number[];
  if (dodging) {
    // Disadvantage: two d20, use the lower (before the bonus)
    const a = rollDice(20, 1, 0).rolls[0]!;
    const b = rollDice(20, 1, 0).rolls[0]!;
    rolls = [a, b];
    attackTotal = Math.min(a, b) + monster.attackBonus;
  } else {
    const atk = rollDice(20, 1, monster.attackBonus);
    rolls = [atk.rolls[0]!];
    attackTotal = atk.total;
  }
  const ac = character.ac;
  const natural = Math.min(...rolls);
  const hit = natural === 20 || (natural !== 1 && attackTotal >= ac);
  const dmgRoll = rollDice(monster.damageDice[1], monster.damageDice[0] * (natural === 20 ? 2 : 1), 0);
  const damage = hit ? Math.max(0, dmgRoll.total) : 0;
  const characterHpAfter = Math.max(0, character.hp - damage);
  return {
    hit,
    damage,
    attackRoll: attackTotal,
    rolls,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${monster.damageDice[0] * (natural === 20 ? 2 : 1)}d${monster.damageDice[1]}`,
    disadvantage: dodging,
    characterHpAfter,
    defeated: characterHpAfter <= 0,
  };
}

export function monsterHpBar(combat: CombatState): string {
  const living = livingMonsters(combat);
  const parts = living.map((m) => `${m.name} HP ${m.hp}/${m.maxHp} · AC ${m.ac}`);
  return parts.length ? parts.join(" · ") : "no monsters left";
}
