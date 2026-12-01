import { randomUUID } from "node:crypto";
import { getOrCreateHero, saveCharacter, type Character } from "./character.js";
import { loadRosterCharacter, updateRosterCharacter } from "./characterStore.js";
import { createMessageHistory, generateResponse } from "./dm.js";
import { formatLoreContext, retrieveLore } from "./lore.js";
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
import { getDifficulty, type DifficultyId } from "./difficulty.js";
import {
  createCombat,
  monsterAttack,
  monsterHpBar,
  playerAttack,
  type MonsterStats,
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

function characterBlock(character: Character): string {
  return `Player character: ${character.name}, ${character.race} ${character.charClass}. ${characterAbilitySummary(character)}. Stats: STR ${character.stats.str} DEX ${character.stats.dex} CON ${character.stats.con} INT ${character.stats.int} WIS ${character.stats.wis} CHA ${character.stats.cha}. Inventory: ${character.inventory.join(", ") || "none"}.`;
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
      notes: data.notes,
    };
  } catch {
    return null;
  }
}

export async function startSession(opts: {
  difficulty?: DifficultyId;
  name?: string;
  ownerId?: string | null;
  character?: Character;
  characterId?: string;
  resume?: SavedSession;
  /** "playing" = start the DM opening immediately; "lobby" = wait for players */
  status?: "lobby" | "playing";
} = {}): Promise<GameSession> {
  if (opts.resume) {
    remember(opts.resume);
    return opts.resume;
  }

  const difficulty = opts.difficulty ?? "neutral";
  const ownerId = opts.ownerId ?? null;
  // Characters travel with the player: load from the owner's roster by id
  let character = opts.character;
  if (!character && ownerId && opts.characterId) {
    character = await loadRosterCharacter(ownerId, opts.characterId) ?? undefined;
  }
  character = character ?? (await getOrCreateHero());
  const lore = await retrieveLore("story premise opening scene Marsa Vanily", 4);
  const loreBlock = formatLoreContext(lore);

  const openingPrompt = loreBlock
    ? `${characterBlock(character)}\n\nBegin the adventure with this premise and lore:\n${loreBlock}`
    : `${characterBlock(character)}\n\nBegin the adventure by describing the starting scene. Use the world of Odea and the Twisted Tea Kettle.`;

  const isLobby = opts.status === "lobby";

  let messages: GameSession["llmMessages"];
  let uiMessages: GameSession["uiMessages"];
  if (isLobby) {
    // No oMLX call yet — session waits in the lobby for players
    messages = createMessageHistory(difficulty);
    uiMessages = [];
  } else {
    const history = createMessageHistory(difficulty);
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
    status: isLobby ? "lobby" : "playing",
    players: ownerId ? [ownerId] : [],
    invited: [],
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

export async function beginSession(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status !== "lobby") throw new Error("Adventure already started.");

  const lore = await retrieveLore("story premise opening scene Marsa Vanily", 4);
  const loreBlock = formatLoreContext(lore);
  const openingPrompt = loreBlock
    ? `${characterBlock(characterFor(session, session.ownerId))}\n\nBegin the adventure with this premise and lore:\n${loreBlock}`
    : `${characterBlock(characterFor(session, session.ownerId))}\n\nBegin the adventure by describing the starting scene. Use the world of Odea and the Twisted Tea Kettle.`;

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
  const charCtx = characterBlock(characterFor(session, actorUserId));

  let augmented = `${charCtx}\n\n${actionLine}\n${chip}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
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
  const charCtx = characterBlock(characterFor(session, actorUserId));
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
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const stats = await loadMonsterStats(monsterName);
  if (!stats) throw new Error(`Monster "${monsterName}" not found in data/monsters/`);

  session.combat = createCombat(stats.name, stats);
  const chip = `Combat begins — ${session.combat.monster.name} HP ${session.combat.monster.hp}/${session.combat.monster.maxHp} · AC ${session.combat.monster.ac}`;
  const narrative = `The ${session.combat.monster.name} emerges! ${stats.notes ?? ""}`.trim();
  await narrateCombat(session, chip, narrative, actorUserId);
  return session;
}

export async function combatPlayerTurn(
  sessionId: string,
  actorUserId: string | null,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");
  if (!session.combat?.active) throw new Error("No combat is active.");

  const combat = session.combat;
  const actor = characterFor(session, actorUserId);
  const result = playerAttack(actor, combat);
  combat.monster.hp = result.monsterHpAfter;
  combat.lastAction = "player";

  const chip = `Attack: ${result.hit ? "HIT" : "MISS"} · ${result.attackRoll} vs AC ${combat.monster.ac} · damage ${result.damage} (${result.dmgBreakdown})`;
  let narrative = `You attack the ${combat.monster.name}.`;

  if (result.monsterDefeated) {
    combat.active = false;
    narrative += ` The ${combat.monster.name} falls!`;
  } else {
    // Monster retaliates
    combat.round += 1;
    const mResult = monsterAttack(actor, combat);
    actor.hp = mResult.characterHpAfter;
    setCharacter(session, actorUserId, actor);
    combat.lastAction = "monster";
    const mChip = `${combat.monster.name} attacks: ${mResult.hit ? "HIT" : "MISS"} · ${mResult.attackRoll} vs AC ${actor.ac} · damage ${mResult.damage} (${mResult.dmgBreakdown})`;
    narrative += ` ${mChip}`;
    // Persist combined chip as the UI chip for the whole exchange
    const combined = `${chip}\n${mChip}`;
    const charCtx = characterBlock(characterFor(session, actorUserId));
    const lore = await retrieveLore("combat", 2);
    const loreBlock = formatLoreContext(lore);
    let augmented = `${charCtx}\n\n${narrative}\n${combined}`;
    if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
    augmented += `\n\nNarrate the combat exchange vividly but concisely. Do not invent damage beyond the tool results.`;

    const { reply, messages } = await generateResponse(session.llmMessages, augmented);
    session.llmMessages = messages;
    session.uiMessages.push({ role: "assistant", content: reply, chip: combined });
    await persist(session);
    return session;
  }

  // Monster defeated — still narrate
  const charCtx = characterBlock(characterFor(session, actorUserId));
  let augmented = `${charCtx}\n\n${narrative}\n${chip}`;
  const lore = await retrieveLore("combat", 2);
  const loreBlock = formatLoreContext(lore);
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  augmented += `\n\nNarrate the combat outcome vividly but concisely.`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply, chip });
  await persist(session);
  return session;
}

export async function endCombat(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  session.combat = null;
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
  let augmented = `${characterBlock(actor)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(actor.stats.str);
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  if (session.combat?.active) {
    augmented += `\n[Combat is active: ${monsterHpBar(session.combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;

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
    status: session.status,
    players: session.players,
    invited: session.invited,
    dmName: getDifficulty(session.difficulty).dmName,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    character: session.character,
    characters: session.characters,
    messages: session.uiMessages,
    flags: session.flags ?? [],
    combat: session.combat
      ? {
          active: session.combat.active,
          monster: session.combat.monster,
          round: session.combat.round,
        }
      : null,
  };
}
