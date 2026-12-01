import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { buildCharacter, type Character, type CharacterInput } from "./character.js";
import { abilityMod } from "./tools.js";

export type SavedMessage = {
  role: "user" | "assistant";
  content: string;
  /** Optional tool chip text */
  chip?: string;
};

export type SavedSession = {
  id: string;
  createdAt: number;
  updatedAt: number;
  character: Character;
  uiMessages: SavedMessage[];
  /** LLM history kept opaque for the model */
  llmMessages: { role: "system" | "user" | "assistant"; content: string }[];
  /** Notes/flags for the mystery (e.g. clues found) */
  flags: string[];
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
  // Keep a "current" pointer
  await fs.writeFile(path.join(dir, "current.txt"), session.id, "utf8");
  return file;
}

export async function loadSession(id: string): Promise<SavedSession | null> {
  const file = path.join(savesDir(), `${id}.json`);
  try {
    const raw = await fs.readFile(file, "utf8");
    const data = JSON.parse(raw) as SavedSession & {
      character: CharacterInput;
    };
    return {
      ...data,
      character: buildCharacter(data.character as CharacterInput),
    };
  } catch {
    return null;
  }
}

export async function listSessions(): Promise<
  { id: string; createdAt: number; updatedAt: number; name: string }[]
> {
  const dir = await ensureSavesDir();
  const entries = await fs.readdir(dir);
  const out: { id: string; createdAt: number; updatedAt: number; name: string }[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const session = await loadSession(entry.replace(/\.json$/, ""));
    if (!session) continue;
    out.push({
      id: session.id,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      name: session.character.name,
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
