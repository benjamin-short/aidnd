import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";
import { getUserById } from "./auth.js";
import { defaultHero, buildCharacter, type Character, type CharacterInput } from "./character.js";

function rosterDir(userId: string): string {
  return path.join(config.dataDir, "users", userId, "characters");
}

async function ensureRoster(userId: string): Promise<string> {
  const dir = rosterDir(userId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "character";
}

export async function saveCharacterToRoster(
  userId: string,
  character: Character,
  creatorName?: string,
): Promise<Character> {
  const dir = await ensureRoster(userId);
  const id = character.id ?? crypto.randomUUID();
  const next: Character = {
    ...character,
    id,
    ownerId: userId,
    creatorName: character.creatorName ?? creatorName,
    createdAt: character.createdAt ?? Date.now(),
  };
  const file = path.join(dir, `${slug(next.name)}-${id.slice(0, 8)}.json`);
  await fs.writeFile(file, JSON.stringify(next, null, 2), "utf8");
  return next;
}

export async function listRoster(userId: string): Promise<Character[]> {
  const dir = rosterDir(userId);
  try {
    const entries = await fs.readdir(dir);
    const out: Character[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      try {
        const raw = await fs.readFile(path.join(dir, entry), "utf8");
        const data = JSON.parse(raw) as CharacterInput;
        out.push(buildCharacter(data));
      } catch {
        // skip malformed
      }
    }
    out.sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    return out;
  } catch {
    return [];
  }
}

export async function loadRosterCharacter(
  userId: string,
  characterId: string,
): Promise<Character | null> {
  const roster = await listRoster(userId);
  return roster.find((c) => c.id === characterId) ?? null;
}

export async function updateRosterCharacter(character: Character): Promise<Character> {
  if (!character.ownerId) return character;
  const roster = await listRoster(character.ownerId);
  const idx = roster.findIndex((c) => c.id === character.id);
  if (idx === -1) {
    // Not in roster — write it fresh
    return await saveCharacterToRoster(character.ownerId, character);
  }
  return await saveCharacterToRoster(character.ownerId, character);
}

/** Signed-in players never inherit the shared hero.json from a different player. */
export async function playerDefault(userId: string): Promise<Character> {
  const latest = (await listRoster(userId)).at(-1);
  if (latest) return latest;
  const name = (await getUserById(userId))?.username ?? "Adventurer";
  return { ...defaultHero(), name, ownerId: userId, id: crypto.randomUUID() };
}
