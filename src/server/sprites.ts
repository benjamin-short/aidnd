import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export const SPRITE_FRAME_KEYS = ["idle", "walkA", "walkB", "sideIdle", "sideA", "sideB", "flex"] as const;
export type SpriteFrameKey = (typeof SPRITE_FRAME_KEYS)[number];

export type CustomSprite = {
  id: string;
  name: string;
  adventure?: string;
  width: number;
  height: number;
  playable: boolean;
  fps: number;
  frames: Partial<Record<SpriteFrameKey, string>>;
  updatedAt?: number;
};

export type SpriteRoutes = {
  npcs: Record<string, string>;
  monsters: Record<string, string>;
  races: Record<string, string>;
};

export type SpriteTargets = {
  npcs: { id: string; name: string; location?: string; adventure?: string }[];
  monsters: { id: string; name: string }[];
  races: string[];
};

const DATA_URL_RE = /^data:image\/(png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_FRAME_LEN = 350_000;

function spritesDir(): string {
  return path.join(config.dataDir, "sprites");
}

function routesFile(): string {
  return path.join(spritesDir(), "routes.json");
}

export function slugifySpriteId(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function normalizeCustomSprite(raw: Record<string, unknown>, forceId?: string): CustomSprite | null {
  const id = slugifySpriteId(forceId || String(raw.id ?? raw.name ?? ""));
  if (!id || id === "routes") return null;

  const rawFrames = (raw.frames && typeof raw.frames === "object" ? raw.frames : {}) as Record<string, unknown>;
  const frames: Partial<Record<SpriteFrameKey, string>> = {};
  for (const key of SPRITE_FRAME_KEYS) {
    const val = rawFrames[key];
    if (typeof val === "string" && val.length <= MAX_FRAME_LEN && DATA_URL_RE.test(val)) {
      frames[key] = val;
    }
  }

  const adv = typeof raw.adventure === "string" && raw.adventure.trim() ? raw.adventure.trim() : "all";
  return {
    id,
    name: String(raw.name ?? id).trim() || id,
    adventure: adv,
    width: clampInt(raw.width, 8, 96, 32),
    height: clampInt(raw.height, 8, 96, 42),
    playable: Boolean(raw.playable),
    fps: clampInt(raw.fps, 40, 500, 95),
    frames,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

function normalizeRouteMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const target = k.trim();
    const spriteId = typeof v === "string" ? slugifySpriteId(v) : "";
    if (target && spriteId) out[target] = spriteId;
  }
  return out;
}

export function normalizeSpriteRoutes(raw: unknown): SpriteRoutes {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    npcs: normalizeRouteMap(r.npcs),
    monsters: normalizeRouteMap(r.monsters),
    races: normalizeRouteMap(r.races),
  };
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

export async function loadSpriteCatalog(): Promise<{ sprites: CustomSprite[]; routes: SpriteRoutes }> {
  const dir = spritesDir();
  const sprites: CustomSprite[] = [];
  try {
    const files = await fs.readdir(dir);
    for (const file of files.sort()) {
      if (!file.endsWith(".json") || file === "routes.json") continue;
      const raw = await readJson(path.join(dir, file));
      if (!raw) continue;
      const sprite = normalizeCustomSprite(raw, path.basename(file, ".json"));
      if (sprite) sprites.push(sprite);
    }
  } catch {
    // no sprites directory yet — return empty catalog
  }
  const routesRaw = await readJson(routesFile());
  return { sprites, routes: normalizeSpriteRoutes(routesRaw) };
}

export async function saveCustomSprite(input: Record<string, unknown>, forceId?: string): Promise<CustomSprite | null> {
  const sprite = normalizeCustomSprite({ ...input, updatedAt: Date.now() }, forceId);
  if (!sprite) return null;
  await writeJson(path.join(spritesDir(), `${sprite.id}.json`), sprite);
  return sprite;
}

export async function deleteCustomSprite(spriteId: string): Promise<boolean> {
  const id = slugifySpriteId(spriteId);
  if (!id || id === "routes") return false;
  const file = path.join(spritesDir(), `${id}.json`);
  try {
    await fs.unlink(file);
  } catch {
    return false;
  }
  // Clean up any routes referencing this sprite
  const { routes } = await loadSpriteCatalog();
  let changed = false;
  for (const bucket of [routes.npcs, routes.monsters, routes.races]) {
    for (const [k, v] of Object.entries(bucket)) {
      if (v === id) {
        delete bucket[k];
        changed = true;
      }
    }
  }
  if (changed) await saveSpriteRoutes(routes);
  return true;
}

export async function saveSpriteRoutes(input: unknown): Promise<SpriteRoutes> {
  const routes = normalizeSpriteRoutes(input);
  await writeJson(routesFile(), routes);
  return routes;
}

export async function loadSpriteTargets(): Promise<SpriteTargets> {
  // Infer NPC adventure from explicit npc.adventure or the map containing npc.location
  const locationAdventure = new Map<string, string>();
  try {
    const mapsDir = path.join(config.dataDir, "maps");
    for (const file of await fs.readdir(mapsDir)) {
      if (!file.endsWith(".json")) continue;
      const m = await readJson(path.join(mapsDir, file));
      const adv = typeof m?.adventure === "string" && m.adventure ? m.adventure : m?.id === "aethrehaven" ? "murder" : undefined;
      if (!adv) continue;
      for (const l of (Array.isArray(m?.locations) ? m.locations : []) as Record<string, unknown>[]) {
        if (typeof l?.id === "string") locationAdventure.set(l.id, adv);
      }
    }
  } catch {
    // ignore
  }

  const npcs: { id: string; name: string; location?: string; adventure?: string }[] = [
    { id: "dm", name: "DM / Narrator", adventure: "all" },
  ];
  try {
    const dir = path.join(config.dataDir, "npcs");
    for (const file of (await fs.readdir(dir)).sort()) {
      if (!file.endsWith(".json")) continue;
      const raw = await readJson(path.join(dir, file));
      if (!raw) continue;
      const id = String(raw.id ?? path.basename(file, ".json"));
      const name = String(raw.name ?? id);
      const location = typeof raw.location === "string" ? raw.location : undefined;
      const adventure =
        typeof raw.adventure === "string" && raw.adventure
          ? raw.adventure
          : location
            ? locationAdventure.get(location)
            : undefined;
      npcs.push({ id, name, location, adventure });
    }
  } catch {
    // ignore
  }

  const monsters: { id: string; name: string }[] = [];
  try {
    const dir = path.join(config.dataDir, "monsters");
    for (const file of (await fs.readdir(dir)).sort()) {
      if (!file.endsWith(".json")) continue;
      const raw = await readJson(path.join(dir, file));
      if (!raw) continue;
      const id = String(raw.id ?? path.basename(file, ".json"));
      const name = String(raw.name ?? id);
      monsters.push({ id, name });
    }
  } catch {
    // ignore
  }

  return {
    npcs,
    monsters,
    races: ["Human", "Elf", "Dwarf", "Orc", "Mystic", "Goblin", "Clockwork"],
  };
}
