import { loadSceneLayout } from "./sceneLayout.js";
import {appearance,type Appearance} from "./appearance.js";
import { setTimeout as pause } from "node:timers/promises";
import { clearSpritePosition, getSpritePositions } from "./spritePresence.js";
import { randomUUID, randomBytes } from "node:crypto";
import { getOrCreateHero, saveCharacter, type Character } from "./character.js";
import { playerDefault, loadRosterCharacter, updateRosterCharacter } from "./characterStore.js";
import { createMessageHistory, generateResponse, streamReply } from "./dm.js";
import { formatLoreContext, retrieveLore } from "./lore.js";
import { loadMystery, formatMysteryContext } from "./mystery.js";
import { loadWorld, formatLocationContext } from "./world.js";
import { rollWithLabel, validateDiceType } from "./dice.js";
import {
  applyHpDelta,
  characterAbilitySummary,
  saveSession,
  type NpcTalk,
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
import { abilityMod, rollDice } from "./tools.js";
import type { DifficultyId } from "./difficulty.js";
import { getAdventure, getDifficultyForAdventure, type AdventureId } from "./adventures.js";
import {
  addHero, JOIN_RADIUS, type PlayerCombatant,
  createCombat,
  livingMonsters,
  monsterAttack,
  monsterHpBar,
  playerAttack,
  MOVEMENT_PER_TURN,
  REACH_PX,
  type CombatState,
  type MonsterCombatant,
  type MonsterSeed,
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

// A join or scene change may arrive during monster playback. The turn handler
// saves the whole session at the next hero boundary, never midway through a slot.
const playingSlots = new WeakSet<GameSession>();
const writes = new WeakMap<GameSession, Promise<void>>();
function persist(session:GameSession) {
  const write = (writes.get(session) ?? Promise.resolve()).then(()=>writeSession(session));
  writes.set(session,write.catch(()=>{}));
  return write;
}
async function writeSession(session: GameSession): Promise<void> {
  if (playingSlots.has(session)) return;
  session.updatedAt = Date.now();
  await saveSession(session);
  // Characters travel with the player — write each player's sheet back to their roster
  for (const [uid, character] of Object.entries(session.characters)) {
    if (uid === "unowned" || !uid || character.ownerId !== uid) continue;
    await updateRosterCharacter(character).catch(() => undefined);
  }
  // hero.json is only the anonymous single-player fallback.
  const ids = Object.keys(session.characters);
  if (!session.ownerId && ids.length === 1) {
    const single = session.characters[ids[0]!];
    if (single) await saveCharacter(single, "hero.json").catch(() => undefined);
  }
}

export function sceneFor(session: GameSession, userId: string | null) {
  return (userId && session.playerScenes?.[userId]) || session.scene;
}

function participating(session: GameSession, uid: string | null) {
  const fight = session.combat;
  return fight?.active && heroes(fight).some(h => owner(session,h) === uid);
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
    const marker = ` in ${sceneFor(session,uid)}${uid === actorUserId ? " (this action)" : ""}`;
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
  character = character ?? (ownerId ? await playerDefault(ownerId) : await getOrCreateHero());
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

  const reply = await askNarrator(session,openingPrompt);
  session.uiMessages.push({ role:"assistant", content:reply });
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
  // Reconnecting cannot swap a combatant's sheet mid-fight.
  if (session.combat?.active && heroes(session.combat).some(h => owner(session,h) === userId)) return session;
  // Give the joiner their own sheet — loaded from their roster (character travels with the player)
  let resolved = character;
  if (characterId) {
    resolved = await loadRosterCharacter(userId, characterId) ?? resolved;
  }
  // Re-resolve on every join so the roster choice wins; fall back to an existing sheet
  session.characters[userId] = resolved ?? session.characters[userId] ?? (await playerDefault(userId));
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
  const charCtx = characterBlock(actor, sceneFor(session,actorUserId));
  const lore = await retrieveLore(clue.name, 2);
  const loreBlock = formatLoreContext(lore);

  let augmented = `${charCtx}\n\nClue discovered: ${clue.name} — ${clue.description}\n\nThe player has now discovered ${known.length}/${mystery.clues.length} clues.\n${mysteryBlock}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  augmented += `\n\nNarrate the discovery vividly but concisely. Do not reveal secrets beyond what the player has discovered.`;

  const reply = await askNarrator(session, augmented);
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
  const charCtx = characterBlock(characterFor(session, actorUserId), sceneFor(session,actorUserId));

  let augmented = `${charCtx}\n\n${actionLine}\n${chip}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  augmented += `\n\nNarrate the outcome vividly but concisely. Do not invent dice outcomes beyond the tool results.`;

  const reply = await askNarrator(session, augmented);

  session.uiMessages.push({ role: "assistant", content: reply, chip });
  await persist(session);
  return session;
}

const resolving = new WeakSet<GameSession>();

// One history per party. Serializing model calls prevents simultaneous prompts
// from replacing each other's context; the initiative engine never waits for it.
const narratorQueues = new WeakMap<GameSession, Promise<void>>();
const revisions = new WeakMap<GameSession, number>();
const liveText = new WeakMap<GameSession, string>();
export function narratorState(session: GameSession, seen?: string) {
  const revision = `${session.uiMessages.length}:${revisions.get(session) ?? 0}`;
  return {
    revision,
    liveText: liveText.get(session) ?? "",
    messages: seen === revision ? undefined : session.uiMessages,
  };
}
function askNarrator(session: GameSession, prompt: string, onChunk?: (text: string) => void) {
  const job = (narratorQueues.get(session) ?? Promise.resolve()).then(async () => {
    try {
      const result = onChunk
        ? await streamReply(session.llmMessages, prompt, (text) => {
            liveText.set(session, (liveText.get(session) ?? "") + text);
            onChunk(text);
          })
        : await generateResponse(session.llmMessages, prompt);
      session.llmMessages = result.messages;
      return result.reply;
    } finally {
      liveText.delete(session);
    }
  });
  narratorQueues.set(
    session,
    job.then(
      () => {},
      () => {},
    ),
  );
  return job;
}

async function narrateCombat(session: GameSession, chip: string, narrative: string, actorUserId: string | null) {
  const actor = characterFor(session, actorUserId);
  // Publish the roll immediately, but open the dialog only once the prose is ready.
  const line: GameSession["uiMessages"][number] = {
    role: "assistant", content: `${actor.name} · ${narrative}`, chip,
    narrationId: config.omlx.apiKey ? undefined : randomUUID(),
  };
  session.uiMessages.push(line);
  if (session.combat) session.combat.lastExchange = chip || narrative;
  const prompt = `${characterBlock(actor, sceneFor(session, actorUserId))}\n${narrative}\n${chip}\nNarrate this exchange briefly for the whole party. Name the actors. Do not invent rolls or damage.`;
  await persist(session);
  if (config.omlx.apiKey) {
    void askNarrator(session, prompt)
      .catch(() => line.content)
      .then(async (reply) => {
        if (sessions.get(session.id) !== session) return;
        line.content = reply || line.content;
        line.narrationId = randomUUID();
        revisions.set(session, (revisions.get(session) ?? 0) + 1);
        await persist(session);
      })
      .catch((error) => console.error("Could not save combat narration", error));
  }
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
  if (participating(session,actorUserId)) throw new Error("Use combat actions during combat.");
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

// Transient visual cues are shared through snapshots, never replayed from a save.
type Cue = {actor:string; kind:"dagger"|"sword"|"second-wind"|"dash"|"dodge"|"disengage"; target?:Point|null; amount?:number};
const effects = new WeakMap<CombatState,(Cue & {at:number; id:string})[]>();
function animate(fight:CombatState,cue:Cue) {
  effects.set(fight,[...(effects.get(fight)??[]).slice(-7),{...cue,at:Date.now(),id:randomUUID()}]);
}
function recentEffects(fight:CombatState) {
  const now=Date.now();
  return (effects.get(fight)??[]).map(({at,...cue})=>({...cue,age:now-at})).filter(cue=>cue.age<650);
}

type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const heroes = (combat: CombatState) => combat.combatants.filter((c): c is PlayerCombatant => c.kind === "player");
const owner = (session: GameSession, hero: PlayerCombatant) => hero.userId ?? session.ownerId;

function offlineTurn(session: GameSession) {
  const fight = session.combat;
  if (!fight?.active || !fight.source || !fight.initiative) return false;
  const { order, cursor } = fight.initiative;
  const actor = heroes(fight).find((h) => h.id === order[cursor]);
  return !!actor && !getSpritePositions(session.id, fight.source.scene).some((p) => p.userId === owner(session, actor));
}

export async function recruitNearby(session: GameSession, opening = false) {
  const fight = session.combat;
  if (!fight?.active || !fight.source || playingSlots.has(session)) return;
  let changed = false;
  for (const point of getSpritePositions(session.id, fight.source.scene)) {
    const id = point.userId;
    const sheet = session.characters[id];
    if (
      sceneFor(session, id) !== fight.source.scene ||
      !session.players.includes(id) ||
      !sheet ||
      sheet.hp <= 0 ||
      heroes(fight).some((h) => owner(session, h) === id)
    )
      continue;
    if (!livingMonsters(fight).some((m) => m.pos && distance(m.pos, point) <= JOIN_RADIUS)) continue;
    addHero(fight, id, sheet, point, opening);
    changed = true;
  }
  if (changed && !opening) await persist(session);
}

/** Resolve automatic slots, stopping at the next conscious hero. */
async function advance(session: GameSession, fight: CombatState, chips: string[], lines: string[], opening = false) {
  resolving.add(session);
  playingSlots.add(session);
  try {
    await resolveSlots(session, fight, chips, lines, opening);
  } finally {
    playingSlots.delete(session);
    resolving.delete(session);
  }
}

async function resolveSlots(
  session: GameSession,
  fight: CombatState,
  chips: string[],
  lines: string[],
  opening: boolean,
) {
  const init = fight.initiative!;
  const step = () => {
    init.cursor = (init.cursor + 1) % init.order.length;
    if (!init.cursor) fight.round++;
  };
  if (!opening) step();
  while (true) {
    const living = heroes(fight).filter((h) => characterFor(session, owner(session, h)).hp > 0);
    if (!living.length) {
      fight.active = false;
      lines.push("The party is down.");
      return;
    }
    const c = fight.combatants.find((c) => c.id === init.order[init.cursor])!;
    if (c.kind === "player" && living.includes(c)) {
      c.dodging = fight.dodging = fight.disengaged = fight.actionUsed = false;
      fight.movement = { used: 0, max: MOVEMENT_PER_TURN };
      return;
    }
    if (c.kind === "monster" && c.alive) {
      c.reacted = false;
      const gap = (h: PlayerCombatant) => (c.pos && h.pos ? distance(c.pos, h.pos) : 0);
      const target = living.sort((a, b) => gap(a) - gap(b))[0]!;
      const uid = owner(session, target);
      const start = c.pos;
      if (target.pos) closeDistance(fight, c, target.pos, lines);
      const stride = start && c.pos ? distance(start, c.pos) : 0;
      fight.lastExchange = `${c.name} → ${target.name} · ${Math.round(stride / 10)} ft moved`;
      // Keep this initiative card active long enough to see the approach and its own result.
      await pause(Math.max(180, (stride / 240) * 1000));
      if (gap(target) <= REACH_PX) {
        monsterSlotStrike(session, uid, fight, characterFor(session, uid), c, chips, lines);
        fight.lastExchange = chips.at(-1);
      } else {
        fight.lastExchange += " · out of reach";
        chips.push(fight.lastExchange);
      }
      await pause(550);
    }
    step();
  }
}

function closeDistance(combat: CombatState, monster: MonsterCombatant, playerPos: Point, lines: string[]) {
  if (monster.pos) {
    const dx = playerPos.x - monster.pos.x;
    const dy = playerPos.y - monster.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > REACH_PX) {
      const stride = Math.min(MOVEMENT_PER_TURN, dist - (REACH_PX - 1));
      monster.pos = {
        x: monster.pos.x + (dx / dist) * stride,
        y: monster.pos.y + (dy / dist) * stride,
      };
      // Fan out around the target rather than stacking on a single pixel.
      const others = livingMonsters(combat).filter((m) => m !== monster);
      const clear = (point: Point) => others.every((m) => !m.pos || distance(m.pos, point) >= 38);
      if (!clear(monster.pos) && dist - stride <= REACH_PX) {
        const angle = Math.atan2(-dy, -dx);
        for (const offset of [1, -1, 2, -2, 3]) {
          const candidate = {
            x: playerPos.x + (REACH_PX - 1) * Math.cos(angle + offset),
            y: playerPos.y + (REACH_PX - 1) * Math.sin(angle + offset),
          };
          if (
            clear(candidate) &&
            distance(candidate, { x: playerPos.x - dx, y: playerPos.y - dy }) <= MOVEMENT_PER_TURN
          ) {
            monster.pos = candidate;
            break;
          }
        }
      }
      lines.push(`The ${monster.name} closes the distance.`);
    }
  }
}

function monsterSlotStrike(
  session: GameSession,
  actorUserId: string | null,
  combat: CombatState,
  actor: Character,
  monster: MonsterCombatant,
  chips: string[],
  lines: string[],
  opts: { chipLabel?: string; line?: string } = {},
): boolean {
  const mResult = monsterAttack(
    actor,
    monster,
    !!heroes(combat).find((h) => owner(session, h) === actorUserId)?.dodging,
  );
  animate(combat,{actor:monster.id,kind:"dagger",target:heroes(combat).find(h=>owner(session,h)===actorUserId)?.pos,amount:mResult.damage});
  actor.hp = mResult.characterHpAfter;
  setCharacter(session, actorUserId, actor);
  combat.lastAction = "monster";
  chips.push(
    `${monster.name} vs ${actor.name} ${opts.chipLabel ?? "attacks"}: ${mResult.hit ? "HIT" : "MISS"} · ${mResult.attackRoll} vs AC ${actor.ac}${mResult.disadvantage ? " · disadvantage" : ""} · damage ${mResult.damage} (${mResult.dmgBreakdown})`,
  );
  lines.push(opts.line ?? `The ${monster.name} seizes its opening.`);
  return mResult.defeated;
}

export async function startCombat(
  sessionId: string,
  actorUserId: string | null,
  monsterName = "goblin",
  source?: { scene: string; hotspotId: string } | null,
  monsterPos?: { x: number; y: number } | null,
  group: string[] = [],
  startPos?: Point,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");
  if (resolving.has(session) || session.combat?.active) throw new Error("A fight is already in progress.");

  if (source?.scene === "kettle-cellar" && !session.flags.includes("cellar:open")) throw new Error("The brewer’s gate is locked.");
  if (source && session.flags.includes(`slain:${source.scene}:${source.hotspotId}`))
    throw new Error("Encounter already cleared.");
  const actor0 = characterFor(session, actorUserId);
  if (actor0.hp <= 0) throw new Error("Rest before starting another encounter.");
  const sprite = source && getSpritePositions(session.id, source.scene).find((p) => p.userId === actorUserId);
  // The engaged monster leads; any `group` members join, spread around it
  const refIds = [monsterName, ...(group ?? [])];
  const seeds: MonsterSeed[] = [];
  for (let i = 0; i < refIds.length; i++) {
    const stats = await loadMonsterStats(refIds[i]!);
    if (!stats) throw new Error(`Monster "${refIds[i]}" not found in data/monsters/`);
    let pos: { x: number; y: number } | null = null;
    if (monsterPos) {
      if (i === 0) pos = { ...monsterPos };
      else {
        const angle = i * 2.1; // ring around the origin
        pos = { x: monsterPos.x + Math.cos(angle) * 42, y: monsterPos.y + Math.sin(angle) * 42 };
      }
    }
    seeds.push({ refId: refIds[i]!, stats, pos, hotspotId: source?.hotspotId });
  }

  // Initiative: d20 + DEX mod per combatant (see data/rules/combat.md)
  if (resolving.has(session) || session.combat?.active) throw new Error("A fight is already in progress.");
  session.combat = createCombat({
    playerName: actor0.name,
    playerDexMod: abilityMod(actor0.stats.dex),
    monsters: seeds,
    source,
  });
  const combat = session.combat;
  const init = combat.initiative!;
  const chips: string[] = [];
  const monsterNames = livingMonsters(combat).map((m) => m.name);
  const lines: string[] = [
    `${monsterNames.join(", ")} ${monsterNames.length > 1 ? "emerge" : "emerges"} from the shadows! ${seeds[0]!.stats.notes ?? ""}`.trim(),
  ];

  const leader = heroes(combat)[0]!;
  leader.userId = actorUserId;
  leader.pos = startPos ?? (sprite ? { x: sprite.x, y: sprite.y } : monsterPos);
  await recruitNearby(session, true);
  await advance(session, combat, chips, lines, true);

  const initLine = `Initiative: ${[...combat.combatants]
    .sort((a, b) => init.order.indexOf(a.id) - init.order.indexOf(b.id))
    .map((c) => `${c.name} ${c.initiative.total}`)
    .join(" · ")}`;
  const chip = [`Combat begins — ${monsterHpBar(combat)}`, initLine, ...chips].join("\n");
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
 * the movement budget locally). `targetId` picks which monster the attack
 * swings at; a pack requires an explicit target.
 */
export async function combatPlayerAction(
  sessionId: string,
  actorUserId: string | null,
  action: PlayerCombatAction = "attack",
  movementUsed?: number,
  playerPos?: { x: number; y: number } | null,
  targetId?: string | null,
  path: Point[] = [],
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");
  if (resolving.has(session)) throw new Error("The previous turn is resolving.");
  if (!session.combat?.active) throw new Error("No combat is active.");

  const combat = session.combat;
  const actor = characterFor(session, actorUserId);
  const lines: string[] = [];
  const chips: string[] = [];

  const init = combat.initiative!;
  const hero = heroes(combat).find((h) => h.id === init.order[init.cursor]);
  if (action === "skip-offline") {
    const participant = heroes(combat).some((h) => owner(session, h) === actorUserId && h !== hero);
    if (!hero || !participant || !offlineTurn(session)) throw new Error("That turn cannot be skipped.");
    lines.push(`${hero.name} is offline and passes their turn.`);
    await advance(session, combat, chips, lines);
    return narrateCombat(session, chips.join("\n"), lines.join(" "), actorUserId);
  }
  if (!hero || owner(session, hero) !== actorUserId || actor.hp <= 0) throw new Error("It is not your turn.");
  const finish = (narrative: string) =>
    narrateCombat(session, `${actor.name} · ${chips.join("\n") || narrative}`, narrative, actorUserId);
  const before = hero.pos;
  if (before && (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.y)))
    throw new Error("Position required.");
  const route = before && playerPos ? [before, ...path, playerPos] : [];
  let moved = 0;
  for (let i = 1; i < route.length; i++) moved += distance(route[i - 1]!, route[i]!);
  const used = Math.max(movementUsed ?? 0, combat.movement.used + moved);
  if (!Number.isFinite(used) || used > combat.movement.max + 0.01) throw new Error("Movement budget exceeded.");
  if (
    action === "second-wind" &&
    (hero.windUsed || actor.charClass.toLowerCase() !== "fighter" || actor.hp >= actor.maxHp)
  )
    throw new Error("Second Wind unavailable.");
  if (action !== "move" && action !== "end-turn" && action !== "second-wind" && combat.actionUsed) throw new Error("Action already spent.");
  const foes = livingMonsters(combat);
  const target = foes.find((m) => m.id === targetId) ?? (!targetId && foes.length === 1 ? foes[0] : null);
  if (action === "attack") {
    if (!target) throw new Error("Select a living enemy.");
    if (target.pos && (!playerPos || distance(target.pos, playerPos) > REACH_PX))
      throw new Error("Out of reach — move closer.");
  }
  combat.movement.used = Math.min(used, combat.movement.max);
  if (playerPos && combat.source) hero.pos = { x: playerPos.x, y: playerPos.y };
  // Resolve exits before the requested action (including Disengage).
  if (before && playerPos && !combat.disengaged) {
    for (const m of foes) {
      const pos = m.pos;
      if (
        !pos ||
        m.reacted ||
        !route.some((pt, i) => i > 0 && distance(route[i - 1]!, pos) <= REACH_PX && distance(pt, pos) > REACH_PX)
      )
        continue;
      m.reacted = true;
      if (
        monsterSlotStrike(session, actorUserId, combat, actor, m, chips, lines, {
          chipLabel: "opportunity attack",
        })
      ) {
        await advance(session, combat, chips, lines);
        return finish(`${actor.name} falls while moving. ${lines.join(" ")}`);
      }
    }
  }
  // A reach crossing is submitted immediately, even after spending the action.
  if (action === "move") {
    if (chips.length) {
      combat.lastExchange = chips.join("\n");
      session.uiMessages.push({role:"assistant",content:lines.join(" "),chip:combat.lastExchange});
    }
    await persist(session);
    return session;
  }
  if (action === "second-wind") {
    hero.windUsed = true;
    const healed = Math.min(actor.maxHp - actor.hp, 2 + Math.floor(Math.random() * 10));
    animate(combat,{actor:actorUserId??"",kind:"second-wind",amount:healed});
    actor.hp += healed;
    setCharacter(session, actorUserId, actor);
    chips.push(`Second Wind · +${healed} HP`);
    return finish(`${actor.name} uses Second Wind for ${healed} HP. ${lines.join(" ")}`);
  }

  // --- The player's action for this turn ---
  if (action !== "end-turn") {
    combat.actionUsed = true;
    if(action !== "attack") animate(combat,{actor:actorUserId??"",kind:action});
    if (action === "attack" && target) {
      combat.lastAction = "player";
      const result = playerAttack(actor, combat, target);
      animate(combat,{actor:actorUserId??"",kind:actor.charClass === "Rogue"?"dagger":"sword",target:target.pos,amount:result.damage});
      chips.push(
        `Attack vs ${target.name}: ${result.hit ? "HIT" : "MISS"} · ${result.attackRoll} vs AC ${target.ac} · damage ${result.damage} (${result.dmgBreakdown})`,
      );
      lines.push(`You attack the ${target.name}.`);
      if (result.targetDefeated) {
        lines.push(`The ${target.name} falls!`);
      }
      if (result.allDown) {
        combat.active = false;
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
      hero.dodging = combat.dodging = true;
      chips.push("Dodge — attacks against you have disadvantage until your next turn");
      lines.push("You duck into cover, tracking every move in the brawl.");
    }
    await finish(lines.join(" "));
    return session;
  }

  lines.push(`${actor.name} ends their turn.`);
  await advance(session, combat, chips, lines);
  await finish(lines.join(" "));
  return session;
}

export async function endCombat(sessionId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (resolving.has(session)) throw new Error("Wait for the current action.");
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
  if (participating(session,actorUserId)) throw new Error("Cannot rest during combat.");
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

const brewerSeals = ["rain", "barley", "flame"];
const potion = "Health potion";

/** A conversation older than this (no new exchange) is no longer "live". */
const NPC_TALK_TTL = 180_000;

/** Live NPC conversations for the poll payload — dropped once they go stale. */
export function activeNpcTalks(session: GameSession): Record<string, NpcTalk> {
  const out: Record<string, NpcTalk> = {};
  for (const [id, talk] of Object.entries(session.npcTalks ?? {})) {
    if (Date.now() - talk.updatedAt < NPC_TALK_TTL) out[id] = talk;
  }
  return out;
}

/** Append one exchange to an NPC's live conversation (a new speaker starts a new record). */
export async function recordNpcTalk(
  sessionId: string | undefined,
  talk: { npcId: string; npcName: string; userId: string; username: string; playerText: string; reply: string },
) {
  const session = sessionId ? sessions.get(sessionId) : null;
  if (!session) return;
  const now = Date.now();
  const prev = session.npcTalks?.[talk.npcId];
  const sameSpeaker = prev?.userId === talk.userId;
  const lines = sameSpeaker ? prev!.lines : [];
  lines.push({ speaker: "player", text: talk.playerText }, { speaker: "npc", text: talk.reply });
  if (lines.length > 40) lines.splice(0, lines.length - 40);
  (session.npcTalks ??= {})[talk.npcId] = {
    npcId: talk.npcId,
    npcName: talk.npcName,
    userId: talk.userId,
    username: talk.username,
    lines,
    startedAt: sameSpeaker ? prev!.startedAt : now,
    updatedAt: now,
  };
  await persist(session);
}

/** The speaker closed the dialog — the conversation is over for everyone listening. */
export async function endNpcTalk(sessionId: string, npcId: string) {
  const session = sessions.get(sessionId);
  if (!session?.npcTalks?.[npcId]) return;
  delete session.npcTalks[npcId];
  await persist(session);
}

/**
 * Trade with or pickpocket an NPC. Deterministic — the engine resolves it and
 * the result is written straight to the shared feed.
 */
export async function npcAction(
  session: GameSession,
  uid: string | null,
  input: { npcId: string; action: string; item?: string },
) {
  if (participating(session, uid)) throw new Error("Finish the encounter first.");
  const actor = characterFor(session, uid);
  const world = await loadWorld();
  const npc = world.npcs.find((n) => n.id === input.npcId);
  if (!npc) throw new Error("Unknown NPC.");
  if (sceneFor(session, uid) !== npc.location) throw new Error(`You need to be where ${npc.name} is.`);
  const dc = npc.passivePerception ?? 10;
  const state = (session.npcState ??= {});
  const npcInv = state[npc.id]?.inventory ?? [...(npc.inventory ?? [])];
  const unseen = (id: string) => session.hidden && !session.hidden.seenBy.includes(id);
  let text: string;
  let chip: string;
  if (input.action === "steal") {
    // A pickpocket needs a steady hand AND close quarters.
    const scene = sceneFor(session, uid) ?? "";
    const layout = await loadSceneLayout(scene);
    const spot = layout?.hotspots.find((h) => h.kind === "npc" && h.refId === npc.id);
    if (spot) {
      const sprite = getSpritePositions(session.id, scene).find((s) => s.userId === uid);
      if (!sprite || Math.hypot(sprite.x - spot.x, sprite.y - spot.y) > 90) {
        throw new Error(`Move closer to ${npc.name} to pickpocket.`);
      }
    }
    const item = String(input.item ?? "");
    const index = npcInv.indexOf(item);
    if (index < 0) throw new Error(`${npc.name} isn't carrying a ${item}.`);
    const bonus = unseen(npc.id) ? 5 : 0;
    const roll = rollDice(20, 1, abilityMod(actor.stats.dex) + bonus);
    const ok = roll.total >= dc;
    if (ok) {
      npcInv.splice(index, 1);
      state[npc.id] = { inventory: [...npcInv] };
      actor.inventory.push(item);
      chip = `Pickpocket · ${roll.total} vs PP ${dc}${bonus ? " (+5 hidden)" : ""} · LIFTED`;
      text = `${actor.name} lifts the ${item} off ${npc.name} — clean as a whistle.`;
    } else {
      // Spotted in the act: this NPC is wary from now on, but you are not unhidden.
      session.hidden ??= { roll: -1, seenBy: [] };
      if (!session.hidden.seenBy.includes(npc.id)) session.hidden.seenBy.push(npc.id);
      chip = `Pickpocket · ${roll.total} vs PP ${dc} · CAUGHT`;
      text = `${npc.name} catches ${actor.name}'s wrist. “Hands off.” The ${item} stays put.`;
    }
  } else if (input.action === "trade") {
    const item = String(input.item ?? "");
    if (!actor.inventory.includes(item)) throw new Error(`${actor.name} isn't carrying a ${item}.`);
    if (!(npc.wants ?? []).includes(item)) throw new Error(`${npc.name} has no use for a ${item}.`);
    const give = npcInv[0];
    if (!give) throw new Error(`${npc.name} has nothing left to trade.`);
    actor.inventory.splice(actor.inventory.indexOf(item), 1);
    npcInv.shift();
    state[npc.id] = { inventory: [...npcInv] };
    actor.inventory.push(give);
    chip = `Trade · ${item} → ${give}`;
    text = `${actor.name} passes over the ${item}. ${npc.name} slides a ${give} across in return, no questions asked.`;
  } else {
    throw new Error("Unknown action.");
  }
  setCharacter(session, uid, actor);
  session.uiMessages.push({ role: "assistant", content: text, chip });
  await persist(session);
  return session;
}

/** Hide (or step back out). The stealth total is rolled once and beats NPC perception. */
export async function hideCharacter(session: GameSession, uid: string | null, hide: boolean) {
  const actor = characterFor(session, uid);
  if (!hide) {
    session.hidden = undefined;
    await persist(session);
    return session;
  }
  const roll = rollDice(20, 1, abilityMod(actor.stats.dex)).total;
  session.hidden = { roll, seenBy: [] };
  session.uiMessages.push({
    role: "assistant",
    content: `${actor.name} slips into the shadows, back against the wall, breathing slow.`,
    chip: `Hide · ${roll} to beat Perception`,
  });
  await persist(session);
  return session;
}

/**
 * The local player walked into an NPC's view cone while hidden — the NPC's
 * perception rolls against the stored stealth total. Driven by the client's
 * cone detection; unseen checks stay silent, being spotted is public.
 */
export async function npcPerception(session: GameSession, uid: string | null, npcId: string) {
  if (!session.hidden || session.hidden.seenBy.includes(npcId)) return;
  const world = await loadWorld();
  const npc = world.npcs.find((n) => n.id === npcId);
  if (!npc || sceneFor(session, uid) !== npc.location) return;
  const dc = npc.passivePerception ?? 10;
  const roll = session.hidden.roll;
  if (roll >= dc) return; // unseen — nothing to report
  const actor = characterFor(session, uid);
  session.hidden = undefined;
  session.uiMessages.push({
    role: "assistant",
    content: `${npc.name}${npc.type ? ` the ${npc.type}` : ""} clocks ${actor.name} slipping along the wall. “I see you.”`,
    chip: `Perception ${dc} vs Hide ${roll} · SPOTTED`,
  });
  await persist(session);
}

/** One shared vault per campaign. Read geometry before testing flags, then apply each interaction atomically. */
export async function explore(session: GameSession, uid: string | null, id: string, pos?: Point) {
  const cellar = id === "drink" ? null : await loadSceneLayout("kettle-cellar");
  if (participating(session, uid)) throw new Error("Finish the encounter first.");
  const actor = characterFor(session, uid);
  const flags = session.flags;
  const has = (key: string) => flags.includes(`cellar:${key}`);
  let text: string;
  let chip: string;
  if (id === "drink") {
    const index = actor.inventory.indexOf(potion);
    if (index < 0 || actor.hp >= actor.maxHp) throw new Error("No potion needed or available.");
    const healed = Math.min(actor.maxHp - actor.hp, rollDice(4, 2, 2).total);
    actor.inventory.splice(index, 1);
    actor.hp += healed;
    chip = `Health potion · 2d4+2 · +${healed} HP`;
    text = `${actor.name} drinks the ruby cordial. Warmth returns to their fingers.`;
  } else {
    const h = cellar?.hotspots.find((h) => h.kind === "sign" && h.id === id);
    if (!h || sceneFor(session, uid) !== "kettle-cellar" || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y))
      throw new Error("That is not here.");
    const trap = id.startsWith("arrow-");
    if (distance(pos, h) > (h.radius ?? 40) * (trap ? 1 : 1.6)) throw new Error("Move closer.");
    if (id === "recipe") {
      chip = "The brewer’s verse";
      text =
        "First let the clouds fill my kettle. Next pour in the golden harvest. Only then may the hearth wake.\nThree seals, one brew. A sour note starts the song again.";
    } else if (brewerSeals.includes(id)) {
      if (has("open")) throw new Error("The seals are already lit.");
      const count = brewerSeals.filter((key) => has(key)).length;
      if (brewerSeals[count] !== id) {
        session.flags = flags.filter((flag) => !brewerSeals.some((key) => flag === `cellar:${key}`));
        text = "A sour note rings out. All three seals go dark. Read the brewer’s verse and try again.";
        chip = "Seals · 0/3";
      } else {
        flags.push(`cellar:${id}`);
        if (count === 2) flags.push("cellar:open");
        text =
          count === 2
            ? "The last note hangs in the air. The iron gate rises, and a goblin scrambles to hide a brass key."
            : `The ${id} seal glows. A clear note echoes through the cellar.`;
        chip = `Seals · ${count + 1}/3`;
      }
    } else if (trap || id === "vault-chest") {
      if (has(id)) throw new Error(trap ? "The tiles are spent." : "The chest is empty.");
      if (!trap && !(has("open") && flags.includes("slain:kettle-cellar:vault-guard")))
        throw new Error("The vault is locked.");
      flags.push(`cellar:${id}`);
      const ability = trap ? "dex" : "con";
      const save = rollDice(20, 1, abilityMod(actor.stats[ability])).total;
      const damage = save >= 12 ? 0 : Math.min(actor.hp, rollDice(4, 1, trap ? 0 : 1).total);
      actor.hp -= damage;
      chip = `${ability.toUpperCase()} save ${save} vs 12 · ${damage ? `−${damage} HP` : "saved"}`;
      if (trap) {
        text = `A tile sinks! A volley of spectral arrows ${damage ? `clips ${actor.name}` : `whistles past ${actor.name}`}. The red light fades.`;
      } else {
        actor.inventory.push(potion, potion, potion);
        chip += " · +3 health potions";
        text = `Poison sprays from the brass clasp! ${actor.name} ${damage ? "staggers back, coughing" : "holds their breath"}.\nThree ruby bottles lie in the velvet lining. Drink them from Menu → Items.`;
      }
      if (!actor.hp) text += "\nYou are down. Rest from Menu → Actions to recover.";
    } else throw new Error("Nothing to use here.");
  }
  setCharacter(session, uid, actor);
  session.uiMessages.push({ role: "assistant", content: text, chip });
  await persist(session);
  return session;
}

export async function updateAppearance(session: GameSession, uid: string | null, input: Appearance) {
  const sheet = uid ? session.characters[uid] : session.character;
  if (!sheet) throw new Error("No character for this player.");
  sheet.appearance = appearance(input);
  setCharacter(session, uid, sheet);
  await persist(session);
}

export async function setScene(sessionId: string, actorUserId: string | null, sceneId: string): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (participating(session, actorUserId)) throw new Error("Finish combat before travelling.");
  if (actorUserId) {
    (session.playerScenes ??= {})[actorUserId] = sceneId;
    clearSpritePosition(sessionId, actorUserId);
    // Remember the place for the map's fog of war.
    const visited = session.visitedScenes?.[actorUserId] ?? [];
    if (!visited.includes(sceneId)) (session.visitedScenes ??= {})[actorUserId] = [...visited, sceneId];
  } else session.scene = sceneId;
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
  let augmented = `${characterBlock(actor, sceneFor(session,actorUserId))}\n\n${partyBlock(session, actorUserId)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(actor.stats.str);
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  if (session.combat && participating(session,actorUserId)) {
    augmented += `\n[Combat is active: ${monsterHpBar(session.combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const locationBlock = await locationContext(sceneFor(session,actorUserId));
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  if (locationBlock) augmented += `\n\n${locationBlock}`;

  const reply = await askNarrator(session, augmented, onChunk);
  session.uiMessages.push({ role: "assistant", content: reply, narrationId: randomUUID() });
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
  let augmented = `${characterBlock(actor, sceneFor(session,actorUserId))}\n\n${partyBlock(session, actorUserId)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(actor.stats.str);
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  if (session.combat && participating(session,actorUserId)) {
    augmented += `\n[Combat is active: ${monsterHpBar(session.combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  const mysteryBlock = await mysteryContext(session);
  const locationBlock = await locationContext(sceneFor(session,actorUserId));
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  if (mysteryBlock) augmented += `\n\n${mysteryBlock}`;
  if (locationBlock) augmented += `\n\n${locationBlock}`;

  const reply = await askNarrator(session, augmented);
  session.uiMessages.push({ role: "assistant", content: reply, narrationId: randomUUID() });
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
    npcTalks: activeNpcTalks(session),
    hidden: Boolean(session.hidden),
    scene: session.scene,
    playerScenes: session.playerScenes,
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
          resolving: resolving.has(session),
          effects: recentEffects(session.combat),
          lastExchange: session.combat.lastExchange,
          offlineTurn: offlineTurn(session),
          // everyone in the fight, in spawn order; initiative order is separate
          combatants: session.combat.combatants.map((c) =>
            c.kind === "player"
              ? {
                  ...c,
                  userId: owner(session, c),
                  race: characterFor(session, owner(session, c)).race,
                  appearance: characterFor(session, owner(session, c)).appearance,
                  hp: characterFor(session, owner(session, c)).hp,
                  maxHp: characterFor(session, owner(session, c)).maxHp,
                }
              : {
                  id: c.id,
                  kind: c.kind,
                  refId: c.refId,
                  name: c.name,
                  hp: c.hp,
                  maxHp: c.maxHp,
                  ac: c.ac,
                  attackBonus: c.attackBonus,
                  damageDice: c.damageDice,
                  pos: c.pos,
                  hotspotId: c.hotspotId,
                  alive: c.alive,
                  reacted: !!c.reacted,
                  initiative: c.initiative,
                },
          ),
          round: session.combat.round,
          initiative: session.combat.initiative,
          dodging: session.combat.dodging === true,
          disengaged: session.combat.disengaged === true,
          actionUsed: session.combat.actionUsed === true,
          movement: session.combat.movement ?? { used: 0, max: 300 },
          // which spot the encounter came from (slain tracking)
          source: session.combat.source ?? null,
        }
      : null,
  };
}
