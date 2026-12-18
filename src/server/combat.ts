import type { Character } from "./character.js";
import { abilityMod, rollDice, rollD20 } from "./tools.js";
import { deriveCombat } from "./derived.js";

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
  /** XP awarded per monster of this type when the fight is won */
  xp?: number;
  /** Damage type of the monster's basic attack */
  damageType?: string;
};

/** Conditions that change how a creature rolls or acts. */
export type ConditionId =
  | "prone"
  | "grappled"
  | "poisoned"
  | "frightened"
  | "paralyzed"
  | "burning";

export type Condition = { id: ConditionId; /** rounds remaining; -1 = until removed */ rounds: number };

/** BG3-style combat surface: oil ignites, fire burns and spreads. */
export type Surface = {
  id: string;
  kind: "oil" | "fire";
  x: number;
  y: number;
  r: number;
  /** rounds until the surface burns out (fire only) */
  rounds: number;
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
  | "end-turn"
  | "cast"
  | "oil"
  | "use-item";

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
  conditions?: Condition[];
  /** spell id being concentrated on, if any */
  concentrating?: string | null;
  /** bonus action spent this turn (Second Wind / item use) */
  bonusUsed?: boolean;
  /** reaction spent this round (opportunity attack) */
  reactionUsed?: boolean;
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
  damageType?: string;
  xp?: number;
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
  conditions?: Condition[];
  concentrating?: string | null;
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
  /** Oil and fire on the ground (world px coordinates) */
  surfaces?: Surface[];
  /** Bless: attack/save bonus dice for the party until concentration drops */
  bless?: { by: string; rounds: number } | null;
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

export function hasCondition(c: Combatant, id: ConditionId): boolean {
  return !!c.conditions?.some((c2) => c2.id === id && c2.rounds !== 0);
}

export function addCondition(c: Combatant, id: ConditionId, rounds: number) {
  c.conditions = c.conditions ?? [];
  const existing = c.conditions.find((x) => x.id === id);
  if (existing) existing.rounds = Math.max(existing.rounds, rounds);
  else c.conditions.push({ id, rounds });
}

export function removeCondition(c: Combatant, id: ConditionId) {
  if (c.conditions) c.conditions = c.conditions.filter((x) => x.id !== id);
}

/** Tick condition durations at the start of a combatant's turn; returns expired ids. */
export function tickConditions(c: Combatant): ConditionId[] {
  const expired: ConditionId[] = [];
  if (!c.conditions) return expired;
  for (const cond of c.conditions) {
    if (cond.rounds > 0) cond.rounds -= 1;
    if (cond.rounds === 0) expired.push(cond.id);
  }
  c.conditions = c.conditions.filter((x) => x.rounds !== 0);
  return expired;
}

/** Advantage/disadvantage for an attack roll from conditions + dodge. */
export function attackAdvantage(
  attacker: Combatant,
  target: Combatant,
  opts: { targetDodging?: boolean; melee: boolean },
): { advantage: boolean; disadvantage: boolean; reasons: string[] } {
  const reasons: string[] = [];
  let adv = 0;
  let dis = 0;
  if (hasCondition(attacker, "prone")) { dis += 1; reasons.push("prone"); }
  if (hasCondition(attacker, "poisoned")) { dis += 1; reasons.push("poisoned"); }
  if (hasCondition(attacker, "frightened")) { dis += 1; reasons.push("frightened"); }
  if (hasCondition(target, "prone")) {
    if (opts.melee) { adv += 1; reasons.push("target prone"); }
    else { dis += 1; reasons.push("target prone (ranged)"); }
  }
  if (hasCondition(target, "paralyzed")) { adv += 1; reasons.push("target paralyzed"); }
  if (hasCondition(target, "grappled")) { adv += 1; reasons.push("target grappled"); }
  if (opts.targetDodging) { dis += 1; reasons.push("dodging"); }
  // Invisible/hidden attackers: caller passes via attacker.conditions? hidden is session-level;
  // hidden attackers get advantage via opts from the caller (see playerAttack opts).
  return { advantage: adv > dis, disadvantage: dis > adv, reasons };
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
    conditions: [],
    concentrating: null,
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
    conditions: [],
    concentrating: null,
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
      damageType: stats.damageType,
      xp: stats.xp,
      pos: seed.pos ? { x: seed.pos.x, y: seed.pos.y } : null,
      hotspotId: seed.hotspotId,
      alive: true,
      initiative: initiative(stats.dexMod ?? 0),
      conditions: [],
      concentrating: null,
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
    surfaces: [],
    bless: null,
  };
}

export const livingMonsters = (combat: CombatState): MonsterCombatant[] =>
  combat.combatants.filter((c): c is MonsterCombatant => c.kind === "monster" && c.alive);

export const allMonstersDown = (combat: CombatState): boolean => livingMonsters(combat).length === 0;

/** Total XP carried by living (and dead) monsters in this fight — awarded on victory. */
export function combatXp(combat: CombatState): number {
  return combat.combatants.reduce((sum, c) => (c.kind === "monster" ? sum + (c.xp ?? 50) : sum), 0);
}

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
      conditions: [],
      concentrating: null,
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
      conditions: [],
      concentrating: null,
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
      surfaces: [],
      bless: null,
    };
  } catch {
    return null;
  }
}

export type AttackRollInfo = {
  rolls: number[];
  natural: number;
  total: number;
  advantage: boolean;
  disadvantage: boolean;
  reasons: string[];
};

export function playerAttack(
  character: Character,
  combat: CombatState,
  target: MonsterCombatant,
  opts: { hidden?: boolean; melee?: boolean; attacker?: Combatant } = {},
): {
  hit: boolean;
  damage: number;
  attackRoll: number;
  rolls: number[];
  damageRoll: number;
  dmgBreakdown: string;
  targetId: string;
  targetHpAfter: number;
  targetDefeated: boolean;
  allDown: boolean;
  advantage: boolean;
  disadvantage: boolean;
  crit: boolean;
  weapon: string;
  damageType: string;
} {
  const derived = deriveCombat(character);
  const attacker: Combatant = opts.attacker ?? {
    id: "player", kind: "player", name: character.name, dexMod: abilityMod(character.stats.dex),
    initiative: { roll: 0, mod: 0, total: 0 }, conditions: [],
  };
  const adv = attackAdvantage(attacker, target, { targetDodging: false, melee: opts.melee ?? !derived.ranged });
  let advantage = adv.advantage || !!opts.hidden;
  let disadvantage = adv.disadvantage;
  if (opts.hidden) adv.reasons.push("hidden");
  // Bless: +1d4 to attack rolls
  const blessDie = combat.bless ? rollDice(4, 1, 0) : null;
  const roll = rollD20(derived.attackBonus + (blessDie?.total ?? 0), { advantage, disadvantage });
  const crit = roll.natural === 20 || (hasCondition(target, "paralyzed") && (opts.melee ?? !derived.ranged) && roll.total >= target.ac);
  const hit = crit || (roll.natural !== 1 && roll.total >= target.ac);
  const dmgMod = derived.damageMod;
  const diceCount = derived.damageDice[0] * (crit ? 2 : 1);
  const dmgRoll = rollDice(derived.damageDice[1], diceCount, dmgMod);
  const damage = hit ? Math.max(0, dmgRoll.total) : 0;
  target.hp = Math.max(0, target.hp - damage);
  target.alive = target.hp > 0;

  return {
    hit,
    damage,
    attackRoll: roll.total,
    rolls: roll.rolls,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${diceCount}d${derived.damageDice[1]}${dmgMod !== 0 ? ` ${dmgMod >= 0 ? "+" : ""}${dmgMod}` : ""}${blessDie ? ` +bless ${blessDie.total}` : ""}`,
    targetId: target.id,
    targetHpAfter: target.hp,
    targetDefeated: !target.alive,
    allDown: allMonstersDown(combat),
    advantage,
    disadvantage,
    crit,
    weapon: derived.weaponName,
    damageType: derived.damageType,
  };
}

export function monsterAttack(
  character: Character,
  monster: MonsterCombatant,
  dodging: boolean,
  attacker?: MonsterCombatant,
  defenderConditions?: Condition[],
): {
  hit: boolean;
  damage: number;
  attackRoll: number;
  /** d20 results behind the attack roll (two when advantage/disadvantage applies) */
  rolls: number[];
  damageRoll: number;
  dmgBreakdown: string;
  /** Attacks against a dodging target roll with disadvantage (2d20, lowest) */
  disadvantage: boolean;
  advantage: boolean;
  characterHpAfter: number;
  defeated: boolean;
  crit: boolean;
} {
  const defender: Combatant = {
    id: "player", kind: "player", name: character.name, dexMod: abilityMod(character.stats.dex),
    initiative: { roll: 0, mod: 0, total: 0 },
    conditions: defenderConditions ?? [],
  };
  const src = attacker ?? monster;
  const adv = attackAdvantage(src, defender, { targetDodging: dodging, melee: true });
  // dodging folds into disadvantage via attackAdvantage
  const roll = rollD20(monster.attackBonus, { advantage: adv.advantage, disadvantage: adv.disadvantage });
  const paralyzed = hasCondition(defender, "paralyzed");
  const crit = roll.natural === 20 || (paralyzed && roll.total >= deriveCombat(character).ac);
  const ac = deriveCombat(character).ac;
  const hit = crit || (roll.natural !== 1 && roll.total >= ac);
  const dmgRoll = rollDice(monster.damageDice[1], monster.damageDice[0] * (crit ? 2 : 1), 0);
  const damage = hit ? Math.max(0, dmgRoll.total) : 0;
  const characterHpAfter = Math.max(0, character.hp - damage);
  return {
    hit,
    damage,
    attackRoll: roll.total,
    rolls: roll.rolls,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${monster.damageDice[0] * (crit ? 2 : 1)}d${monster.damageDice[1]}`,
    disadvantage: adv.disadvantage,
    advantage: adv.advantage,
    characterHpAfter,
    defeated: characterHpAfter <= 0,
    crit,
  };
}

export function monsterHpBar(combat: CombatState): string {
  const living = livingMonsters(combat);
  const parts = living.map((m) => `${m.name} HP ${m.hp}/${m.maxHp} · AC ${m.ac}`);
  return parts.length ? parts.join(" · ") : "no monsters left";
}
