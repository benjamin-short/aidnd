import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { clearSceneLayoutCache, loadSceneLayout, type SceneHotspot, type SceneLayout } from "./sceneLayout.js";
import { createDefaultSceneLayout, ensureExitsForLocation, type MapLocRef } from "./sceneDoors.js";
import { loadWorld } from "./world.js";

export type MonsterRow = {
  id: string;
  name: string;
  hp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  dexMod: number;
  xp: number;
  damageType: string;
  notes: string;
};

export type ClueRow = {
  id: string;
  name: string;
  description: string;
  location: string;
  tags: string[];
  mysteryId: string;
  mysteryTitle: string;
};

function monstersDir(): string {
  return path.join(config.dataDir, "monsters");
}

function mysteriesDir(): string {
  return path.join(config.dataDir, "story", "mysteries");
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

function slug(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : fallback;

// --- monsters ---

export async function listMonsters(): Promise<MonsterRow[]> {
  const out: MonsterRow[] = [];
  try {
    for (const file of (await fs.readdir(monstersDir())).sort()) {
      if (!file.endsWith(".json")) continue;
      const id = path.basename(file, ".json");
      const raw = await readJson<Record<string, unknown>>(path.join(monstersDir(), file));
      if (!raw) continue;
      out.push({
        id: slug(String(raw.id ?? id)),
        name: String(raw.name ?? id),
        hp: num(raw.hp, 7),
        ac: num(raw.ac, 15),
        attackBonus: num(raw.attackBonus, 4),
        damageDice: Array.isArray(raw.damageDice) && raw.damageDice.length === 2
          ? [num(raw.damageDice[0], 1), num(raw.damageDice[1], 6)]
          : [1, 6],
        dexMod: num(raw.dexMod, 0),
        xp: num(raw.xp, 100),
        damageType: String(raw.damageType ?? "slashing"),
        notes: String(raw.notes ?? ""),
      });
    }
  } catch {
    // no monsters dir yet
  }
  return out;
}

export async function saveMonster(input: Record<string, unknown>, forceId?: string): Promise<MonsterRow | null> {
  const id = slug(forceId || String(input.id ?? input.name ?? ""));
  if (!id) return null;
  const row: MonsterRow = {
    id,
    name: String(input.name ?? id),
    hp: num(input.hp, 7),
    ac: num(input.ac, 15),
    attackBonus: num(input.attackBonus, 4),
    damageDice: Array.isArray(input.damageDice) && input.damageDice.length === 2
      ? [num(input.damageDice[0], 1), num(input.damageDice[1], 6)]
      : [1, 6],
    dexMod: num(input.dexMod, 0),
    xp: num(input.xp, 100),
    damageType: String(input.damageType ?? "slashing"),
    notes: String(input.notes ?? ""),
  };
  await writeJson(path.join(monstersDir(), `${id}.json`), row);
  return row;
}

export async function deleteMonster(id: string): Promise<boolean> {
  const clean = slug(id);
  if (!clean) return false;
  try {
    await fs.unlink(path.join(monstersDir(), `${clean}.json`));
    return true;
  } catch {
    return false;
  }
}

// --- clues (stored inside mystery files) ---

export async function listMysteriesForAdmin(): Promise<{ id: string; title: string }[]> {
  const out: { id: string; title: string }[] = [];
  try {
    for (const file of (await fs.readdir(mysteriesDir())).sort()) {
      if (!file.endsWith(".json")) continue;
      const m = await readJson<Record<string, unknown>>(path.join(mysteriesDir(), file));
      if (!m) continue;
      out.push({ id: String(m.id ?? path.basename(file, ".json")), title: String(m.title ?? m.id ?? "Mystery") });
    }
  } catch {
    // ignore
  }
  return out;
}

export async function listClues(): Promise<ClueRow[]> {
  const out: ClueRow[] = [];
  for (const m of await listMysteriesForAdmin()) {
    const raw = await readJson<Record<string, unknown>>(path.join(mysteriesDir(), `${m.id}.json`));
    if (!raw || !Array.isArray(raw.clues)) continue;
    for (const c of raw.clues as Record<string, unknown>[]) {
      out.push({
        id: String(c.id ?? ""),
        name: String(c.name ?? c.id ?? "Clue"),
        description: String(c.description ?? ""),
        location: String(c.location ?? ""),
        tags: Array.isArray(c.tags) ? c.tags.map(String) : [],
        mysteryId: m.id,
        mysteryTitle: m.title,
      });
    }
  }
  return out;
}

export async function saveClue(
  mysteryId: string,
  clueId: string,
  input: Record<string, unknown>,
): Promise<ClueRow | null> {
  const file = path.join(mysteriesDir(), `${mysteryId}.json`);
  const mystery = await readJson<Record<string, unknown>>(file);
  if (!mystery) return null;
  const clues = Array.isArray(mystery.clues) ? [...(mystery.clues as Record<string, unknown>[])] : [];
  const id = slug(clueId);
  if (!id) return null;
  const row = {
    id,
    name: String(input.name ?? id),
    description: String(input.description ?? ""),
    location: String(input.location ?? ""),
    tags: Array.isArray(input.tags)
      ? input.tags.map(String)
      : String(input.tagsText ?? "").split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
  };
  const idx = clues.findIndex((c) => String(c.id) === id);
  if (idx >= 0) clues[idx] = row;
  else clues.push(row);
  await writeJson(file, { ...mystery, clues });
  return { ...row, mysteryId, mysteryTitle: String(mystery.title ?? mysteryId) } as ClueRow;
}

export async function deleteClue(mysteryId: string, clueId: string): Promise<boolean> {
  const file = path.join(mysteriesDir(), `${mysteryId}.json`);
  const mystery = await readJson<Record<string, unknown>>(file);
  if (!mystery || !Array.isArray(mystery.clues)) return false;
  const clues = (mystery.clues as Record<string, unknown>[]).filter((c) => String(c.id) !== clueId);
  if (clues.length === (mystery.clues as unknown[]).length) return false;
  await writeJson(file, { ...mystery, clues });
  return true;
}

// --- placement: libraries talk to the map ---

async function resolveLocation(roomId: string): Promise<{ loc: MapLocRef; all: MapLocRef[] } | null> {
  const world = await loadWorld();
  for (const m of world.maps) {
    const loc = m.locations.find((l) => l.id === roomId);
    if (loc) return { loc: loc as MapLocRef, all: m.locations as MapLocRef[] };
  }
  return null;
}

function freeSpot(layout: SceneLayout, preferred?: { x: number; y: number }): { x: number; y: number } {
  const R = 16;
  const base = preferred ?? layout.spawn ?? { x: layout.size.width / 2, y: layout.size.height / 2 };
  const clampX = (x: number) => Math.max(40, Math.min(layout.size.width - 40, x));
  const clampY = (y: number) => Math.max(40, Math.min(layout.size.height - 40, y));

  const clear = (x: number, y: number) => {
    for (const w of layout.walls) {
      if (x > w.x - R && x < w.x + w.w + R && y > w.y - R && y < w.y + w.h + R) return false;
    }
    for (const p of layout.props) {
      if (p.solid === false) continue;
      const w = p.w ?? (p.r ?? 20) * 2;
      const h = p.h ?? (p.r ?? 20) * 2;
      const rw = w / 2 + R;
      const rh = h / 2 + R;
      if (Math.abs(x - p.x) < rw && Math.abs(y - p.y) < rh) return false;
    }
    return true;
  };

  const start = { x: clampX(base.x), y: clampY(base.y) };
  if (clear(start.x, start.y)) return start;
  for (let radius = 24; radius <= 400; radius += 24) {
    for (let a = 0; a < 16; a++) {
      const angle = (a / 16) * Math.PI * 2;
      const x = clampX(start.x + Math.cos(angle) * radius);
      const y = clampY(start.y + Math.sin(angle) * radius);
      if (clear(x, y)) return { x, y };
    }
  }
  return { x: layout.size.width / 2, y: layout.size.height / 2 };
}

export type PlacementInput = {
  roomId: string;
  kind: SceneHotspot["kind"];
  refId: string;
  label?: string;
  prompt?: string;
  x?: number;
  y?: number;
};

export async function placeHotspot(input: PlacementInput): Promise<{ layout: SceneLayout; hotspot: SceneHotspot } | null> {
  const resolved = await resolveLocation(input.roomId);
  if (!resolved) return null;
  if (input.kind !== "npc" && input.kind !== "monster" && input.kind !== "clue" && input.kind !== "sign") return null;
  if (!input.refId && input.kind !== "sign") return null;

  const file = path.join(config.dataDir, "scenes", `${input.roomId}.json`);
  let layout = await loadSceneLayout(input.roomId);
  if (!layout) layout = createDefaultSceneLayout(input.roomId, resolved.loc.name);
  const synced = ensureExitsForLocation(layout, resolved.loc, resolved.all).layout;
  layout = synced;

  const preferred =
    typeof input.x === "number" && typeof input.y === "number" ? { x: input.x, y: input.y } : undefined;
  const spot = freeSpot(layout, preferred);

  const ref = input.refId || slug(input.label || "sign");
  const hotspot: SceneHotspot = {
    id: `hs-${input.kind}-${ref}-${Math.random().toString(36).slice(2, 6)}`,
    kind: input.kind,
    refId: input.refId || undefined,
    x: Math.round(spot.x),
    y: Math.round(spot.y),
    radius: 44,
    label: input.label || ref,
    prompt:
      input.prompt ||
      (input.kind === "npc"
        ? `Talk to ${input.label || ref}`
        : input.kind === "monster"
          ? `A hostile presence blocks the way.`
          : input.kind === "sign"
            ? `Read ${input.label || "the sign"}`
            : `Something worth inspecting.`),
  };

  layout.hotspots = [...layout.hotspots, hotspot];
  await writeJson(file, layout);
  clearSceneLayoutCache();
  return { layout, hotspot };
}

export async function removeHotspot(roomId: string, hotspotId: string): Promise<SceneLayout | null> {
  const layout = await loadSceneLayout(roomId);
  if (!layout) return null;
  const hotspots = layout.hotspots.filter((h) => h.id !== hotspotId);
  if (hotspots.length === layout.hotspots.length) return layout;
  const next = { ...layout, hotspots };
  await writeJson(path.join(config.dataDir, "scenes", `${roomId}.json`), next);
  clearSceneLayoutCache();
  return next;
}
