import { randomUUID, randomBytes } from "node:crypto";
import { getOrCreateHero, saveCharacter, type Character } from "./character.js";
import { loadRosterCharacter, updateRosterCharacter } from "./characterStore.js";
import { createMessageHistory, generateResponse, streamReply } from "./dm.js";
import { formatLoreContext, retrieveLore } from "./lore.js";
import { loadMystery, formatMysteryContext } from "./mystery.js";
import { loadWorld, formatLocationContext } from "./world.js";
import { rollWithLabel, validateDiceType } from "./dice.js";
import {
  applyHpDelta,
  characterAbilitySummary,
  saveSession,
  type SavedSession,
} from "./persistence.js";
import {
  attackAction,
  damageAction,
  formatActionResult,
  healAction,
  skillCheckAction,
  type ActionResult,
} from "./tools.js";
import { abilityMod } from "./tools.js";
import type { DifficultyId } from "./difficulty.js";
import { getAdventure, getDifficultyForAdventure, type AdventureId } from "./adventures.js";
import {
  createCombat,
  monsterAttack,
  monsterHpBar,
  playerAttack,
  MOVEMENT_PER_TURN,
  PX_PER_FT,
  REACH_PX,
  type MonsterStats,
  type PlayerCombatAction,
} from "./combat.js";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { getUserById } from "./auth.js";


export type UiMessage = {
  role: "user" | "assistant";
  content: string;
  chip?: string;
  /** userId of the sender for user messages */
  userId?: string | null;
};

export type GameSession = SavedSession;

const sessions = new Map<string, GameSession>();

export function getSession(id: string): GameSession | undefined {
  return sessions.get(id);
}

export function remember(session: GameSession): void {
  sessions.set(session.id, session);
}

/** Load from disk if not in memory, remember it, and return it. */
export async function findByShareCode(code: string): Promise<GameSession | undefined> {
  const { listSessions } = await import("./persistence.js");
  const sessionsList = await listSessions();
  for (const summary of sessionsList) {
    const session = await loadOrRemember(summary.id);
    if (session?.shareCode === code.trim().toUpperCase()) return session;
  }
  return undefined;
}

export async function loadOrRemember(id: string): Promise<GameSession | undefined> {
  const cached = sessions.get(id);
  if (cached) return cached;
  const { loadSession } = await import("./persistence.js");
  const loaded = await loadSession(id);
  if (loaded) {
    sessions.set(id, loaded);
  }
  return loaded ?? undefined;
}

async function persist(session: GameSession): Promise<void> {
  session.updatedAt = Date.now();
  await saveSession(session);
  // Characters travel with the player — write each player's sheet back to their roster
  for (const [uid, character] of Object.entries(session.characters)) {
    if (uid === "unowned" || !uid) continue;
    await updateRosterCharacter(character).catch(() => undefined);
  }
  // Keep a hero.json fallback only when there is a single player
  const ids = Object.keys(session.characters);
  if (ids.length === 1) {
    const single = session.characters[ids[0]!];
    if (single) await saveCharacter(single, "hero.json").catch(() => undefined);
  }
}

function characterFor(session: GameSession, userId: string | null | undefined): Character {
  if (userId && session.characters[userId]) return session.characters[userId];
  // Fallback: owner character, then any, then default
  if (session.ownerId && session.characters[session.ownerId]) return session.characters[session.ownerId];
  const first = Object.values(session.characters)[0];
  if (first) return first;
  return session.character;
}

function setCharacter(session: GameSession, userId: string | null | undefined, character: Character): void {
  if (userId) {
    session.characters[userId] = character;
  }
  // Keep the "character" field in sync for the owner for backward compat
  if (session.ownerId === userId || !userId) {
    session.character = character;
  }
}

function partyBlock(session: GameSession, actorUserId: string | null): string {
  const actors = Object.entries(session.characters);
  if (actors.length <= 1) return "";
  const lines = ["Party:"];
  for (const [uid, ch] of actors) {
    const marker = uid === actorUserId ? " (this action)" : "";
    lines.push(`  - ${ch.name} (${ch.race} ${ch.charClass}) — HP ${ch.hp}/${ch.maxHp}, AC ${ch.ac}${marker}`);
  }
  return lines.join("\n");
}

async function mysteryContext(session: GameSession): Promise<string> {
  const mystery = await loadMystery("marsa-vanily");
  if (!mystery) return "";
  const known = session.flags.filter((f) => f.startsWith("clue:")).map((f) => f.slice(5));
  return formatMysteryContext(mystery, known);
}

function characterBlock(character: Character, scene?: string | null): string {
  const base = `Player character: ${character.name}, ${character.race} ${character.charClass}. ${characterAbilitySummary(character)}. Stats: STR ${character.stats.str} DEX ${character.stats.dex} CON ${character.stats.con} INT ${character.stats.int} WIS ${character.stats.wis} CHA ${character.stats.cha}. Inventory: ${character.inventory.join(", ") || "none"}.`;
  const sceneLine = scene ? ` Scene: ${scene}.` : "";
  return base + sceneLine;
}

/** Scene importance + NPC knowledge for the current location — feeds the DM. */
async function locationContext(session: GameSession): Promise<string>;
async function locationContext(sceneId: string | null): Promise<string>;
async function locationContext(sessionOrSceneId: GameSession | string | null): Promise<string> {
  try {
    const sceneId = typeof sessionOrSceneId === "string" || sessionOrSceneId === null
      ? sessionOrSceneId
      : sessionOrSceneId.scene;
    const world = await loadWorld();
    const map = world.maps.find((m) => m.locations.some((l) => l.id === sceneId)) ?? world.maps[0] ?? null;
    return formatLocationContext(map, world.npcs, sceneId ?? null);
  } catch {
    return "";
  }
}

async function loadMonsterStats(name: string): Promise<MonsterStats | null> {
  const file = path.join(config.dataDir, "monsters", `${name.toLowerCase()}.json`);
  try {
    const raw = await fs.readFile(file, "utf8");
    const data = JSON.parse(raw) as {
      name?: string;
      hp?: number;
      maxHp?: number;
      ac?: number;
      attackBonus?: number;
      damageDice?: [number, number];
      dexMod?: number;
      notes?: string;
    };
    const hp = data.hp ?? 7;
    return {
      name: data.name ?? name,
      hp,
      maxHp: data.maxHp ?? hp,
      ac: data.ac ?? 15,
      attackBonus: data.attackBonus ?? 4,
      damageDice: data.damageDice ?? [1, 6],
      dexMod: data.dexMod,
      notes: data.notes,
    };
  } catch {
    return null;
  }
}

function generateShareCode(): string {
  return randomBytes(3).toString("hex").toUpperCase().replace(/(.{3})/g, "$1-").slice(0, -1);
}

export async function startSession(opts: {
  difficulty?: DifficultyId;
  adventure?: AdventureId;
  name?: string;
  ownerId?: string | null;
  character?: Character;
  characterId?: string;
  resume?: SavedSession;
  /** "playing" = start the DM opening immediately; "lobby" = wait for players */
  status?: "lobby" | "playing";
  /** Hide this lobby from the public lobby list (solo game) */
  solo?: boolean;
} = {}): Promise<GameSession> {
  if (opts.resume) {
    remember(opts.resume);
    return opts.resume;
  }

  const difficulty = opts.difficulty ?? "neutral";
  const adventure = opts.adventure ?? "murder";
  const adventureDef = getAdventure(adventure);
  const ownerId = opts.ownerId ?? null;
  // Characters travel with the player: load from the owner's roster by id
  let character = opts.character;
  if (!character && ownerId && opts.characterId) {
    character = await loadRosterCharacter(ownerId, opts.characterId) ?? undefined;
  }
  character = character ?? (await getOrCreateHero());
  const lore = await retrieveLore("story premise opening scene Marsa Vanily", 4);
  const loreBlock = formatLoreContext(lore);
  const themeScene = adventureDef.scene;
  const adventureLore = adventureDef.lore;

  const locationBlock = await locationContext(themeScene);
  const openingPrompt = loreBlock
    ? `${characterBlock(character, themeScene)}\n\n${locationBlock}\n\nBegin the adventure with this premise and lore:\n${loreBlock}\n\n${adventureLore}`
    : `${characterBlock(character, themeScene)}\n\n${locationBlock}\n\nBegin the adventure by describing the starting scene. Use the world of ${adventureDef.world}.\n\n${adventureLore}`;

  const isLobby = opts.status === "lobby";

  let messages: GameSession["llmMessages"];
  let uiMessages: GameSession["uiMessages"];
  if (isLobby) {
    // No oMLX call yet — session waits in the lobby for players
    messages = createMessageHistory(difficulty, adventure);
    uiMessages = [];
  } else {
    const history = createMessageHistory(difficulty, adventure);
    const { reply, messages: m } = await generateResponse(history, openingPrompt);
    messages = m;
    uiMessages = [{ role: "assistant", content: reply }];
  }

  const ownerKey = ownerId ?? "unowned";
  const session: GameSession = {
    id: randomUUID(),
    name: opts.name?.trim() || `${character.name}'s Adventure`,
    ownerId,
    difficulty,
    adventure,
    status: isLobby ? "lobby" : "playing",
    players: ownerId ? [ownerId] : [],
    invited: [],
    scene: themeScene,
    shareCode: generateShareCode(),
    solo: opts.solo,
    ready: [],
    diceHistory: [],
    characters: { [ownerKey]: character },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    character,
    llmMessages: messages,
    uiMessages,
    flags: [],
    combat: null,
  };
  remember(session);
  await persist(session);
  return session;
}

/**
 * Toggle a player's ready state in a lobby. The adventure starts as soon as
 * every joined player is ready — a solo lobby starts the moment its owner readies.
 */
export async function toggleReady(sessionId: string, userId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status !== "lobby") throw new Error("Adventure has already started.");
  const ready = new Set(session.ready ?? []);
  if (ready.has(userId)) ready.delete(userId);
  else ready.add(userId);
  session.ready = [...ready];
  if (session.players.length > 0 && session.players.every((p) => ready.has(p))) {
    return beginSession(sessionId);
  }
  await persist(session);
  return session;
}

export async function beginSession(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status !== "lobby") throw new Error("Adventure already started.");

  const lore = await retrieveLore("story premise opening scene Marsa Vanily", 4);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const adventureLore = getAdventure(session.adventure).lore;
  const locationBlock = await locationContext(session);
  const openingPrompt = loreBlock
    ? `${characterBlock(characterFor(session, session.ownerId), session.scene)}\n\n${locationBlock}\n\nBegin the adventure with this premise and lore:\n${loreBlock}\n\n${adventureLore}\n\n${mysteryBlock}`
    : `${characterBlock(characterFor(session, session.ownerId), session.scene)}\n\n${locationBlock}\n\nBegin the adventure by describing the starting scene. Use the world of ${getAdventure(session.adventure).world}.\n\n${adventureLore}\n\n${mysteryBlock}`;

  const { reply, messages } = await generateResponse(session.llmMessages, openingPrompt);
  session.llmMessages = messages;
  session.uiMessages = [{ role: "assistant", content: reply }];
  session.status = "playing";
  await persist(session);
  return session;
}

export async function joinLobby(
  sessionId: string,
  userId: string,
  character?: Character,
  characterId?: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status === "ended") throw new Error("Lobby has ended.");
  if (!session.players.includes(userId)) {
    session.players.push(userId);
    session.ready = [];
  }
  // Give the joiner their own sheet — loaded from their roster (character travels with the player)
  let resolved = character;
  if (characterId) {
    resolved = await loadRosterCharacter(userId, characterId) ?? resolved;
  }
  // Re-resolve on every join so the roster choice wins; fall back to an existing sheet
  session.characters[userId] = resolved ?? session.characters[userId] ?? (await getOrCreateHero());
  session.invited = session.invited.filter((id) => id !== userId);
  await persist(session);
  return session;
}

export async function inviteToLobby(
  sessionId: string,
  userId: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status === "ended") throw new Error("Lobby has ended.");
  if (!session.players.includes(userId) && !session.invited.includes(userId)) {
    session.invited.push(userId);
  }
  await persist(session);
  return session;
}

export async function discoverClue(
  sessionId: string,
  actorUserId: string | null,
  clueId: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");

  const mystery = await loadMystery("marsa-vanily");
  if (!mystery) throw new Error("Mystery not found.");
  const clue = mystery.clues.find((c) => c.id === clueId);
  if (!clue) throw new Error(`Unknown clue: ${clueId}`);

  const flag = `clue:${clue.id}`;
  if (!session.flags.includes(flag)) {
    session.flags.push(flag);
  }

  const known = session.flags.filter((f) => f.startsWith("clue:")).map((f) => f.slice(5));
  const actor = characterFor(session, actorUserId);
  const mysteryBlock = await mysteryContext(session);
  const charCtx = characterBlock(actor, session.scene);
  const lore = await retrieveLore(clue.name, 2);
  const loreBlock = formatLoreContext(lore);

  let augmented = `${charCtx}\n\nClue discovered: ${clue.name} — ${clue.description}\n\nThe player has now discovered ${known.length}/${mystery.clues.length} clues.\n${mysteryBlock}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  augmented += `\n\nNarrate the discovery vividly but concisely. Do not reveal secrets beyond what the player has discovered.`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;
  session.uiMessages.push({
    role: "assistant",
    content: reply,
    chip: `Clue: ${clue.name}`,
  });
  await persist(session);
  return session;
}

export async function endLobby(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  session.status = "ended";
  await persist(session);
  return session;
}

async function narrateAction(
  session: GameSession,
  actionResult: ActionResult,
  userText: string,
  actorUserId: string | null,
): Promise<GameSession> {
  const actor = characterFor(session, actorUserId);
  if (actionResult.hpDelta !== undefined) {
    setCharacter(session, actorUserId, applyHpDelta(actor, actionResult.hpDelta));
  }

  const chip = formatActionResult(actionResult);
  const actionLine = `Action: ${actionResult.label}. ${actionResult.detail}`;
  const lore = await retrieveLore(userText || actionLine, 3);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const charCtx = characterBlock(characterFor(session, actorUserId), session.scene);

  let augmented = `${charCtx}\n\n${actionLine}\n${chip}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  augmented += `\n\nNarrate the outcome vividly but concisely. Do not invent dice outcomes beyond the tool results.`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;

  session.uiMessages.push({ role: "assistant", content: reply, chip });
  await persist(session);
  return session;
}

async function narrateCombat(
  session: GameSession,
  chip: string,
  narrative: string,
  actorUserId: string | null,
): Promise<GameSession> {
  const charCtx = characterBlock(characterFor(session, actorUserId), session.scene);
  const lore = await retrieveLore("combat encounter goblin", 2);
  const loreBlock = formatLoreContext(lore);
  let augmented = `${charCtx}\n\n${narrative}\n${chip}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  augmented += `\n\nNarrate the combat outcome vividly but concisely. Do not invent damage beyond the tool results.`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply, chip });
  await persist(session);
  return session;
}

export async function performAction(
  sessionId: string,
  actorUserId: string | null,
  kind: "attack" | "check" | "damage" | "heal",
  opts: { skill?: string; dc?: number; amount?: number; userText?: string } = {},
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const char = characterFor(session, actorUserId);
  let result: ActionResult;

  switch (kind) {
    case "attack":
      result = attackAction(char);
      break;
    case "check":
      result = skillCheckAction(char, opts.skill ?? "str", opts.dc ?? 15);
      break;
    case "damage":
      result = damageAction(char, opts.amount ?? 5);
      break;
    case "heal":
      result = healAction(char, opts.amount ?? 5);
      break;
    default:
      throw new Error(`Unknown action: ${kind}`);
  }

  return narrateAction(session, result, opts.userText ?? result.label, actorUserId);
}

export async function startCombat(
  sessionId: string,
  actorUserId: string | null,
  monsterName = "goblin",
  source?: { scene: string; hotspotId: string } | null,
  monsterPos?: { x: number; y: number } | null,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");
  if (session.combat?.active) throw new Error("A fight is already in progress.");

  const stats = await loadMonsterStats(monsterName);
  if (!stats) throw new Error(`Monster "${monsterName}" not found in data/monsters/`);

  const actor0 = characterFor(session, actorUserId);
  // Initiative: d20 + DEX mod (see data/rules/combat.md)
  const playerInit = { roll: 1 + Math.floor(Math.random() * 20), mod: abilityMod(actor0.stats.dex) };
  session.combat = createCombat(stats.name, stats, playerInit, source, monsterPos);
  const combat = session.combat;
  const init = combat.initiative!;
  const chips: string[] = [];
  const lines: string[] = [`The ${combat.monster.name} emerges! ${stats.notes ?? ""}`.trim()];

  // Whoever rolled highest acts first — resolve monster initiative slots
  // before the player's first turn (a monster that won strikes now).
  let down = false;
  while (init.order[init.cursor] === "monster") {
    const mResult = monsterAttack(actor0, combat);
    actor0.hp = mResult.characterHpAfter;
    setCharacter(session, actorUserId, actor0);
    combat.lastAction = "monster";
    chips.push(
      `${combat.monster.name} strikes first: ${mResult.hit ? "HIT" : "MISS"} · ${mResult.attackRoll} vs AC ${actor0.ac} · damage ${mResult.damage} (${mResult.dmgBreakdown})`,
    );
    lines.push(`The ${combat.monster.name} is quicker — it strikes before you can act.`);
    init.cursor = (init.cursor + 1) % init.order.length;
    if (init.cursor === 0) combat.round += 1;
    down = actor0.hp <= 0;
    break; // one slot per round — the cursor now sits on the player
  }
  if (down) combat.active = false;

  const initLine = `Initiative: ${init.rolls.map((r) => `${r.who === "player" ? "you" : combat.monster.name} ${r.total}`).join(" · ")}`;
  const chip = [
    `Combat begins — ${monsterHpBar(combat)}`,
    initLine,
    ...chips,
  ].join("\n");
  await narrateCombat(session, chip, lines.join(" "), actorUserId);
  return session;
}

/**
 * BG3-style turn structure: one player action per call, one action per turn.
 * Initiative (rolled once at combat start) decides the order and stands for
 * the whole fight — the cursor indexes whose slot is next and the round
 * advances when it wraps. "end-turn" resolves reactions (the monster's
 * opportunity attack unless the player Disengaged), then walks the cursor
 * forward resolving any monster slots automatically, then refreshes the
 * player's turn resources.
 *
 * `movementUsed` is the distance the player walked this turn and `playerPos`
 * is where they stand — both reported by the client (the playfield enforces
 * the movement budget locally). Reach is measured against the monster's
 * position in the scene, which the monster updates as it closes distance.
 */
export async function combatPlayerAction(
  sessionId: string,
  actorUserId: string | null,
  action: PlayerCombatAction = "attack",
  movementUsed?: number,
  playerPos?: { x: number; y: number } | null,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");
  if (!session.combat?.active) throw new Error("No combat is active.");

  const combat = session.combat;
  const actor = characterFor(session, actorUserId);
  const lines: string[] = [];
  const chips: string[] = [];

  // Legacy saves predate the cursor — resume from the top of the order
  if (combat.initiative && combat.initiative.cursor == null) combat.initiative.cursor = 0;

  // Record how far the player walked this turn (clamped to the budget)
  if (typeof movementUsed === "number" && Number.isFinite(movementUsed)) {
    combat.movement = {
      used: Math.max(0, Math.min(combat.movement.max, Math.round(movementUsed))),
      max: combat.movement.max,
    };
  }

  /** The monster swings at the player; returns true if it brought her down. */
  const monsterStrike = (chipLabel: string, line: string): boolean => {
    const mResult = monsterAttack(actor, combat);
    actor.hp = mResult.characterHpAfter;
    setCharacter(session, actorUserId, actor);
    combat.lastAction = "monster";
    chips.push(
      `${combat.monster.name} ${chipLabel}: ${mResult.hit ? "HIT" : "MISS"} · ${mResult.attackRoll} vs AC ${actor.ac}${mResult.disadvantage ? " · disadvantage" : ""} · damage ${mResult.damage} (${mResult.dmgBreakdown})`,
    );
    lines.push(line);
    return mResult.defeated;
  };

  const finish = (narrative: string) => narrateCombat(session, chips.join("\n"), narrative, actorUserId);

  /** Distance between the player and the monster, when both positions are known. */
  const gap = (): number | null =>
    combat.monsterPos && playerPos
      ? Math.hypot(playerPos.x - combat.monsterPos.x, playerPos.y - combat.monsterPos.y)
      : null;

  // --- The player's action for this turn ---
  if (action !== "end-turn") {
    if (combat.actionUsed) {
      throw new Error("You have already used your action this turn — end your turn to keep fighting.");
    }
    if (action === "attack") {
      // Melee only connects within weapon reach — check before spending the action
      const d = gap();
      if (d != null && d > REACH_PX) {
        throw new Error(
          `Out of reach — you're ${Math.round(d / PX_PER_FT)} ft from the ${combat.monster.name}. Move closer or end your turn.`,
        );
      }
    }
    combat.actionUsed = true;
    if (action === "attack") {
      combat.lastAction = "player";
      const result = playerAttack(actor, combat);
      combat.monster.hp = result.monsterHpAfter;
      chips.push(`Attack: ${result.hit ? "HIT" : "MISS"} · ${result.attackRoll} vs AC ${combat.monster.ac} · damage ${result.damage} (${result.dmgBreakdown})`);
      lines.push(`You attack the ${combat.monster.name}.`);
      if (result.monsterDefeated) {
        combat.active = false;
        lines.push(`The ${combat.monster.name} falls!`);
        // World encounter won — the spot stays cleared for the rest of the session
        if (combat.source) {
          const slainFlag = `slain:${combat.source.scene}:${combat.source.hotspotId}`;
          if (!(session.flags ?? []).includes(slainFlag)) session.flags = [...(session.flags ?? []), slainFlag];
        }
        await finish(lines.join(" "));
        return session;
      }
    } else if (action === "dash") {
      // Dash doubles the turn's budget; ground already covered still counts
      combat.movement = { used: combat.movement.used, max: MOVEMENT_PER_TURN * 2 };
      chips.push("Dash — movement doubled this turn");
      lines.push("You press the advantage, ready to cover more ground.");
    } else if (action === "disengage") {
      combat.disengaged = true;
      chips.push("Disengage — your movement won't provoke opportunity attacks this turn");
      lines.push("You slip aside carefully, keeping your distance.");
    } else if (action === "dodge") {
      combat.dodging = true;
      chips.push("Dodge — attacks against you have disadvantage until your next turn");
      lines.push(`You duck into cover, tracking the ${combat.monster.name}'s every move.`);
    }
    await finish(lines.join(" "));
    return session;
  }

  // --- End turn: reactions first, then the initiative order takes over ---
  if (combat.monster.hp > 0) {
    const d = gap();
    if (combat.disengaged) {
      lines.push("You break away unhindered.");
    } else if (d != null && d > REACH_PX) {
      // Out of its reach — nothing to provoke
      lines.push(`You break away — the ${combat.monster.name} can't follow.`);
    } else if (
      monsterStrike("swings as you turn to leave (opportunity attack)", `You try to break away — the ${combat.monster.name} snaps at your back.`)
    ) {
      combat.active = false;
      await finish(`${lines.join(" ")} You are down.`);
      return session;
    }
  }

  // Advance the initiative cursor; monster slots resolve automatically and
  // the round advances whenever the cursor wraps past the end of the order.
  const init = combat.initiative;
  if (init?.order?.length) {
    const step = () => {
      init.cursor = (init.cursor + 1) % init.order.length;
      if (init.cursor === 0) combat.round += 1;
    };
    step();
    while (init.order[init.cursor] === "monster") {
      if (combat.monster.hp > 0) {
        // The monster closes distance up to its speed, then strikes if it
        // arrives within reach. Practice fights (no positions) just swing.
        if (combat.monsterPos && playerPos) {
          const dx = playerPos.x - combat.monsterPos.x;
          const dy = playerPos.y - combat.monsterPos.y;
          const dist = Math.hypot(dx, dy);
          if (dist > REACH_PX) {
            const stride = Math.min(MOVEMENT_PER_TURN, dist - REACH_PX);
            combat.monsterPos = {
              x: combat.monsterPos.x + (dx / dist) * stride,
              y: combat.monsterPos.y + (dy / dist) * stride,
            };
            lines.push(`The ${combat.monster.name} closes the distance.`);
          }
          const after = Math.hypot(playerPos.x - combat.monsterPos.x, playerPos.y - combat.monsterPos.y);
          if (after <= REACH_PX && monsterStrike("attacks", `The ${combat.monster.name} seizes its opening.`)) {
            combat.active = false;
            await finish(`${lines.join(" ")} You are down.`);
            return session;
          }
        } else if (monsterStrike("attacks", `The ${combat.monster.name} seizes its opening.`)) {
          combat.active = false;
          await finish(`${lines.join(" ")} You are down.`);
          return session;
        }
      }
      step();
    }
  } else {
    combat.round += 1;
  }

  // The player's next turn: resources refresh
  combat.actionUsed = false;
  combat.dodging = false;
  combat.disengaged = false;
  combat.movement = { used: 0, max: MOVEMENT_PER_TURN };

  await finish(lines.join(" "));
  return session;
}

export async function endCombat(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  session.combat = null;
  await persist(session);
  return session;
}


export async function restCharacter(
  sessionId: string,
  actorUserId: string | null,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  const actor = characterFor(session, actorUserId);
  const healed = Math.min(actor.maxHp - actor.hp, 10);
  actor.hp = Math.min(actor.maxHp, actor.hp + healed);
  setCharacter(session, actorUserId, actor);
  const chip = `Rest — +${healed} HP (${actor.hp}/${actor.maxHp})`;
  session.uiMessages.push({ role: "assistant", content: chip, chip });
  await persist(session);
  return session;
}

export async function rollDiceAction(
  sessionId: string,
  _actorUserId: string | null,
  sides: number,
  numDice = 1,
  modifier = 0,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");

  validateDiceType(sides);
  const result = rollWithLabel(sides, numDice, modifier);
  session.diceHistory = [...session.diceHistory, result].slice(-20);

  const chip = `${result.label} = ${result.total} (${result.rolls.join(", ")}${modifier !== 0 ? ` + ${modifier}` : ""})`;
  session.uiMessages.push({ role: "assistant", content: chip, chip });
  await persist(session);
  return session;
}

export async function setScene(
  sessionId: string,
  _actorUserId: string | null,
  sceneId: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  session.scene = sceneId;
  const chip = `Scene: ${sceneId}`;
  session.uiMessages.push({ role: "assistant", content: chip, chip });
  await persist(session);
  return session;
}

export async function sendPlayerMessageStream(
  sessionId: string,
  actorUserId: string | null,
  userInput: string,
  onChunk: (text: string) => void,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const trimmed = userInput.trim();
  if (!trimmed) throw new Error("Empty message.");

  let username: string | undefined;
  if (actorUserId) {
    const sender = await getUserById(actorUserId);
    username = sender?.username;
  }
  session.uiMessages.push({ role: "user", content: trimmed, userId: actorUserId, username });

  const actor = characterFor(session, actorUserId);
  const lower = trimmed.toLowerCase();
  let augmented = `${characterBlock(actor, session.scene)}\n\n${partyBlock(session, actorUserId)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(actor.stats.str);
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  if (session.combat?.active) {
    augmented += `\n[Combat is active: ${monsterHpBar(session.combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const locationBlock = await locationContext(session);
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  if (locationBlock) augmented += `\n\n${locationBlock}`;

  const { reply, messages } = await streamReply(session.llmMessages, augmented, onChunk);
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply });
  await persist(session);
  return session;
}

export async function sendPlayerMessage(
  sessionId: string,
  actorUserId: string | null,
  userInput: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const trimmed = userInput.trim();
  if (!trimmed) throw new Error("Empty message.");

  // Resolve display name for the sender
  let username: string | undefined;
  if (actorUserId) {
    const sender = await getUserById(actorUserId);
    username = sender?.username;
  }
  session.uiMessages.push({ role: "user", content: trimmed, userId: actorUserId, username });

  const actor = characterFor(session, actorUserId);
  const lower = trimmed.toLowerCase();
  let augmented = `${characterBlock(actor, session.scene)}\n\n${partyBlock(session, actorUserId)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(actor.stats.str);
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  if (session.combat?.active) {
    augmented += `\n[Combat is active: ${monsterHpBar(session.combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const locationBlock = await locationContext(session);
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  if (locationBlock) augmented += `\n\n${locationBlock}`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply });
  await persist(session);
  return session;
}

export function publicSession(session: GameSession) {
  return {
    id: session.id,
    name: session.name,
    ownerId: session.ownerId,
    difficulty: session.difficulty,
    adventure: session.adventure,
    status: session.status,
    players: session.players,
    invited: session.invited,
    dmName: getDifficultyForAdventure(session.adventure, session.difficulty).dmName,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    character: session.character,
    characters: session.characters,
    messages: session.uiMessages,
    flags: session.flags ?? [],
    scene: session.scene,
    shareCode: session.shareCode,
    solo: session.solo === true,
    ready: session.ready ?? [],
    diceHistory: session.diceHistory,
    knownClues: (session.flags ?? []).filter((f) => f.startsWith("clue:")).map((f) => f.slice(5)),
    // Monster hotspots defeated this session ("scene:hotspotId") — stay cleared
    slainSpots: (session.flags ?? []).filter((f) => f.startsWith("slain:")).map((f) => f.slice(6)),
    combat: session.combat
      ? {
          active: session.combat.active,
          monster: {
            name: session.combat.monster.name,
            hp: session.combat.monster.hp,
            maxHp: session.combat.monster.maxHp,
            ac: session.combat.monster.ac,
            attackBonus: session.combat.monster.attackBonus,
            damageDice: session.combat.monster.damageDice,
          },
          round: session.combat.round,
          initiative: session.combat.initiative,
          // legacy saves used "defending" (AC +2) before Dodge replaced it
          dodging: session.combat.dodging === true || session.combat.defending === true,
          disengaged: session.combat.disengaged === true,
          actionUsed: session.combat.actionUsed === true,
          movement: session.combat.movement ?? { used: 0, max: 300 },
          // where the monster stands (world encounters) + which spot it came from
          monsterPos: session.combat.monsterPos ?? null,
          source: session.combat.source ?? null,
        }
      : null,
  };
}
