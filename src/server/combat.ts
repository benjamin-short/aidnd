import type { Character } from "./character.js";
import { abilityMod, rollDice } from "./tools.js";

export type MonsterStats = {
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  notes?: string;
};

export type CombatState = {
  active: boolean;
  monster: MonsterStats;
  round: number;
  lastAction: "player" | "monster" | null;
  /** d20 initiative rolls, computed once at combat start */
  initiative: {
    player: number;
    monster: number;
    playerWins: boolean;
  } | null;
  /** "defending" = player takes less damage next round */
  defending: boolean;
  /**
   * World encounter this fight came from — the scene + hotspot the monster
   * was placed at. Null for practice fights started from the menu. On victory
   * the spot is marked slain so the monster stays down for the session.
   */
  source?: { scene: string; hotspotId: string } | null;
};

export function createCombat(
  name: string,
  stats: Partial<MonsterStats> = {},
  playerInitiative?: number,
  source?: { scene: string; hotspotId: string } | null,
): CombatState {
  const hp = stats.hp ?? 7;
  const monsterInitiative = 1 + Math.floor(Math.random() * 20);
  const player = playerInitiative ?? 1 + Math.floor(Math.random() * 20);
  return {
    active: true,
    round: 1,
    lastAction: null,
    initiative: {
      player,
      monster: monsterInitiative,
      playerWins: player >= monsterInitiative,
    },
    defending: false,
    monster: {
      name: name || stats.name || "Goblin",
      hp,
      maxHp: stats.maxHp ?? hp,
      ac: stats.ac ?? 15,
      attackBonus: stats.attackBonus ?? 4,
      damageDice: stats.damageDice ?? [1, 6],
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
  damageRoll: number;
  dmgBreakdown: string;
  characterHpAfter: number;
  defeated: boolean;
} {
  const atk = rollDice(20, 1, combat.monster.attackBonus);
  const ac = combat.defending ? character.ac + 2 : character.ac;
  const hit = atk.total >= ac;
  const dmgRoll = rollDice(combat.monster.damageDice[1], combat.monster.damageDice[0], 0);
  const damage = hit ? Math.max(0, dmgRoll.total - (combat.defending ? 2 : 0)) : 0;
  const characterHpAfter = Math.max(0, character.hp - damage);
  return {
    hit,
    damage,
    attackRoll: atk.total,
    damageRoll: dmgRoll.total,
    dmgBreakdown: `${combat.monster.damageDice[0]}d${combat.monster.damageDice[1]}`,
    characterHpAfter,
    defeated: characterHpAfter <= 0,
  };
}

export function monsterHpBar(combat: CombatState): string {
  return `${combat.monster.name} HP ${combat.monster.hp}/${combat.monster.maxHp} · AC ${combat.monster.ac}`;
}
