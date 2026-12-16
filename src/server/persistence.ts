import fs from "node:fs/promises";
import path from "node:path";
import { playerDefault } from "./characterStore.js";
import { config } from "./config.js";
import { buildCharacter, type Character, type CharacterInput } from "./character.js";
import { abilityMod } from "./tools.js";
import type { DiceResult } from "./dice.js";
import { migrateLegacyCombat, type CombatState } from "./combat.js";

import type { AdventureId } from "./adventures.js";
import type { DifficultyId } from "./difficulty.js";

/** Saves from before combatants existed carry a single `monster` field. */
function normalizeSavedCombat(raw: unknown): CombatState | null {
  if (!raw || typeof raw !== "object") return null;
  if (Array.isArray((raw as { combatants?: unknown }).combatants)) return raw as CombatState;
  return migrateLegacyCombat(raw);
}
/** One live NPC conversation, shared with the party so others can listen in. */
export type NpcTalk = {
  npcId: string;
  npcName: string;
  userId: string;
  username: string;
  lines: { speaker: "player" | "npc"; text: string }[];
  startedAt: number;
  updatedAt: number;
};

export type SavedMessage = {
  narrationId?: string;
  role: "user" | "assistant";
  content: string;
  chip?: string;
  userId?: string | null;
  /** Display name of the sender for user messages */
  username?: string;
};

export type SessionStatus = "lobby" | "playing" | "ended";

export type SavedSession = {
  id: string;
  /** Named save title (e.g. "Marsa Vanily case") */
  name: string;
  ownerId: string | null;
  difficulty: DifficultyId;
  adventure: AdventureId;
  status: SessionStatus;
  /** userIds of players in this session */
  players: string[];
  /** userIds invited but not yet joined */
  invited: string[];
  /** Per-player character sheets, keyed by userId (or "unowned" for legacy saves) */
  characters: Record<string, Character>;
  /** Locations each player has travelled through, keyed by userId — powers map fog */
  visitedScenes?: Record<string, string[]>;
  /** Per-session NPC overrides: inventories changed by trades and thefts */
  npcState?: Record<string, { inventory?: string[] }>;
  /** While the player is hiding: their stealth total and who has seen through it */
  hidden?: { roll: number; seenBy: string[] };
  /** Live NPC conversations keyed by npcId — stale ones are ignored, not deleted */
  npcTalks?: Record<string, NpcTalk>;
  /** Starting scene, and fallback for saves predating individual travel. */
  scene: string | null;
  playerScenes?: Record<string, string>;
  /** Short code to join this lobby without seeing the lobby list */
  shareCode?: string;
  /** Solo lobby: hidden from the public lobby list (private game, still joinable by code) */
  solo?: boolean;
  /** userIds of players who pressed ready in the lobby */
  ready?: string[];
  /** Recent dice rolls (last 20) */
  diceHistory: DiceResult[];
  createdAt: number;
  updatedAt: number;
  character: Character;
  uiMessages: SavedMessage[];
  llmMessages: { role: "system" | "user" | "assistant"; content: string }[];
  flags: string[];
  combat?: CombatState | null;
};

function savesDir(): string {
  return path.join(config.dataDir, "saves");
}

export async function ensureSavesDir(): Promise<string> {
  const dir = savesDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function saveSession(session: SavedSession): Promise<string> {
  const dir = await ensureSavesDir();
  const file = path.join(dir, `${session.id}.json`);
  const payload = { ...session, updatedAt: Date.now() };
  await fs.writeFile(file, JSON.stringify(payload, null, 2), "utf8");
  await fs.writeFile(path.join(dir, "current.txt"), session.id, "utf8");
  return file;
}

export async function loadSession(id: string): Promise<SavedSession | null> {
  const file = path.join(savesDir(), `${id}.json`);
  try {
    const raw = await fs.readFile(file, "utf8");
    const data = JSON.parse(raw) as SavedSession & {
      character: CharacterInput;
      name?: string;
      ownerId?: string | null;
      difficulty?: DifficultyId;
      combat?: CombatState | null;
    };
    const session: SavedSession = {
      ...data,
      name: data.name ?? data.character?.name ?? "Untitled",
      ownerId: data.ownerId ?? null,
      difficulty: data.difficulty ?? "neutral",
      adventure: data.adventure ?? "murder",
      status: (data.status as SessionStatus) ?? "playing",
      players: data.players ?? [],
      invited: data.invited ?? [],
      scene: data.scene ?? null,
      shareCode: data.shareCode,
      diceHistory: data.diceHistory ?? [],
      character: buildCharacter(data.character as CharacterInput),
      characters: data.characters
        ? Object.fromEntries(
            Object.entries(data.characters as Record<string, CharacterInput>).map(([uid, ch]) => [
              uid,
              buildCharacter(ch),
            ]),
          )
        : {
            [data.ownerId ?? "unowned"]: buildCharacter(data.character as CharacterInput),
          },
      flags: data.flags ?? [],
      combat: normalizeSavedCombat(data.combat),
      uiMessages: data.uiMessages ?? [],
      llmMessages: data.llmMessages ?? [],
    };
    // Older multiplayer saves could bind two player slots to the same roster file.
    for (const id of session.players) {
      const sheet = session.characters[id];
      if (sheet && (!sheet.ownerId || sheet.ownerId === id)) continue;
      const own = await playerDefault(id);
      if (sheet) own.hp = Math.min(own.maxHp, sheet.hp);
      session.characters[id] = own;
      if (id === session.ownerId) session.character = own;
      const hero = session.combat?.combatants.find((c) => c.kind === "player" && (c.userId ?? session.ownerId) === id);
      if (hero) hero.name = own.name;
    }
    return session;
  } catch {
    return null;
  }
}

export async function listSessions(ownerId?: string | null): Promise<
  { id: string; name: string; createdAt: number; updatedAt: number; ownerId: string | null; difficulty: DifficultyId }[]
> {
  const dir = await ensureSavesDir();
  const entries = await fs.readdir(dir);
  const out: { id: string; name: string; createdAt: number; updatedAt: number; ownerId: string | null; difficulty: DifficultyId }[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const session = await loadSession(entry.replace(/\.json$/, ""));
    if (!session) continue;
    if (ownerId !== undefined) {
      // Filter: only show saves owned by this user or unowned legacy saves
      if (session.ownerId !== null && session.ownerId !== ownerId) continue;
    }
    out.push({
      id: session.id,
      name: session.name,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      ownerId: session.ownerId,
      difficulty: session.difficulty,
    });
  }
  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

export async function loadCurrentSession(): Promise<SavedSession | null> {
  const dir = await ensureSavesDir();
  try {
    const id = (await fs.readFile(path.join(dir, "current.txt"), "utf8")).trim();
    if (!id) return null;
    return await loadSession(id);
  } catch {
    return null;
  }
}

export async function deleteSession(id: string): Promise<boolean> {
  const file = path.join(savesDir(), `${id}.json`);
  try {
    await fs.unlink(file);
    // If current pointer points at deleted file, clear it
    try {
      const cur = (await fs.readFile(path.join(savesDir(), "current.txt"), "utf8")).trim();
      if (cur === id) await fs.writeFile(path.join(savesDir(), "current.txt"), "", "utf8");
    } catch {
      // ignore
    }
    return true;
  } catch {
    return false;
  }
}

export function applyHpDelta(
  character: Character,
  delta: number | undefined,
): Character {
  if (delta === undefined || delta === 0) return character;
  const next = { ...character, stats: { ...character.stats } };
  next.hp = Math.max(0, Math.min(next.maxHp, next.hp + delta));
  return next;
}

export function characterAbilitySummary(character: Character): string {
  return `HP ${character.hp}/${character.maxHp} · AC ${character.ac} · STR mod ${abilityMod(character.stats.str) >= 0 ? "+" : ""}${abilityMod(character.stats.str)}`;
}
