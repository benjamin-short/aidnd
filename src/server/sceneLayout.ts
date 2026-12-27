import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

/**
 * Scene layouts ("playfields") are the walkable sprite maps for a location.
 * One JSON file per location in data/scenes/<locationId>.json. The file lives
 * next to the story data but must stay player-safe: geometry, decorations and
 * generic hotspot labels only — never clue descriptions or DM secrets. The
 * player-facing clue text is resolved server-side through the discover flow.
 */

export type SceneWall = {
  /** Top-left corner in world pixels */
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
};

export type ScenePropKind =
  | "rect"
  | "circle"
  | "ellipse"
  | "table"
  | "rug"
  | "fireplace"
  | "bar"
  | "shelf"
  | "crate"
  | "barrel"
  | "stall"
  | "tree"
  | "fountain"
  | "lamp"
  | "crate-stack"
  | "ledge";

export type SceneProp = {
  id: string;
  kind: ScenePropKind;
  /** Center of the prop in world pixels */
  x: number;
  y: number;
  /** Width/height for rect-ish props */
  w?: number;
  h?: number;
  /** Radius for circle/ellipse props */
  r?: number;
  color?: string;
  /** Blocks movement (defaults to true for solid kinds) */
  solid?: boolean;
  /** Height in world px — props taller than ~40px can be climbed */
  height?: number;
  label?: string;
};

export type SceneHotspotKind = "npc" | "clue" | "sign" | "monster";

export type SceneHotspot = {
  id: string;
  kind: SceneHotspotKind;
  /** References a world npc id, a mystery clue id, or a monster id (data/monsters/) */
  refId?: string;
  /** Monster ids that join a monster encounter (in addition to refId) */
  group?: string[];
  /** Fixed facing for placed NPCs/monsters: -1 left, 0 front, 1 right, 2 back */
  facing?: -1 | 0 | 1 | 2;
  x: number;
  y: number;
  /** Interaction radius in world pixels (default 40) */
  radius?: number;
  /** Player-safe label drawn above the hotspot */
  label: string;
  /** Player-safe hint shown when the player is near (never a clue description) */
  prompt?: string;
};

export type SceneExit = {
  id: string;
  /** Target location id — the walkable destination */
  to: string;
  /** Rect in world pixels */
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
};

export type SceneFloor = {
  color?: string;
  pattern?: "planks" | "stones" | "tiles" | "grass" | "sand" | "none";
};

export type SceneLayout = {
  /** Location id this playfield belongs to */
  id: string;
  name: string;
  /** Full walkable world size — may exceed the viewport */
  size: { width: number; height: number };
  /** Canvas/viewport size; the camera follows the player when size > viewport */
  viewport?: { width: number; height: number };
  /** Where a player appears when entering this playfield */
  spawn?: { x: number; y: number };
  /** Where the DM stands (optional) */
  dm?: { x: number; y: number };
  /** Ambient brightness 0 (pitch dark) … 1 (full daylight); default 1 */
  light?: number;
  floor: SceneFloor;
  walls: SceneWall[];
  props: SceneProp[];
  hotspots: SceneHotspot[];
  exits: SceneExit[];
};

const SOLID_DEFAULTS: Record<ScenePropKind, boolean> = {
  rect: true,
  circle: true,
  ellipse: true,
  table: true,
  rug: false,
  fireplace: true,
  bar: true,
  shelf: true,
  crate: true,
  barrel: true,
  stall: true,
  tree: true,
  fountain: true,
  lamp: true,
  "crate-stack": true,
  ledge: true,
};

const num = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.length > 0 ? v : undefined;

function parseProp(raw: Record<string, unknown>): SceneProp | null {
  const kind = str(raw.kind) as ScenePropKind | undefined;
  if (!kind || !(kind in SOLID_DEFAULTS)) return null;
  return {
    id: str(raw.id) ?? "prop",
    kind,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    w: typeof raw.w === "number" ? raw.w : undefined,
    h: typeof raw.h === "number" ? raw.h : undefined,
    r: typeof raw.r === "number" ? raw.r : undefined,
    color: str(raw.color),
    solid: typeof raw.solid === "boolean" ? raw.solid : SOLID_DEFAULTS[kind],
    height: typeof raw.height === "number" ? raw.height : undefined,
    label: str(raw.label),
  };
}

function parseHotspot(raw: Record<string, unknown>): SceneHotspot | null {
  const kind = str(raw.kind);
  if (kind !== "npc" && kind !== "clue" && kind !== "sign" && kind !== "monster") return null;
  return {
    id: str(raw.id) ?? "hotspot",
    kind,
    refId: str(raw.refId),
    group:
      kind === "monster" && Array.isArray(raw.group)
        ? raw.group.filter((g): g is string => typeof g === "string" && g.length > 0)
        : undefined,
    facing:
      typeof raw.facing === "number" && [-1, 0, 1, 2].includes(raw.facing)
        ? (raw.facing as -1 | 0 | 1 | 2)
        : undefined,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    radius: typeof raw.radius === "number" ? raw.radius : undefined,
    label: str(raw.label) ?? "Something here",
    // prompts are player-safe by policy (checked by scripts/check-data.mjs)
    prompt: str(raw.prompt),
  };
}

function parseExit(raw: Record<string, unknown>): SceneExit | null {
  const to = str(raw.to);
  if (!to) return null;
  return {
    id: str(raw.id) ?? `exit-${to}`,
    to,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    w: num(raw.w, 60),
    h: num(raw.h, 24),
    label: str(raw.label) ?? to,
  };
}

function parseLayout(raw: Record<string, unknown>): SceneLayout | null {
  const id = str(raw.id);
  if (!id) return null;
  const size = (raw.size ?? {}) as Record<string, unknown>;
  const viewport = (raw.viewport ?? null) as Record<string, unknown> | null;
  const spawn = (raw.spawn ?? null) as Record<string, unknown> | null;
  const dm = (raw.dm ?? null) as Record<string, unknown> | null;
  const floor = (raw.floor ?? {}) as Record<string, unknown>;
  return {
    id,
    name: str(raw.name) ?? id,
    size: { width: num(size.width, 800), height: num(size.height, 520) },
    viewport: viewport
      ? { width: num(viewport.width, 800), height: num(viewport.height, 520) }
      : undefined,
    spawn: spawn ? { x: num(spawn.x, 400), y: num(spawn.y, 260) } : undefined,
    dm: dm ? { x: num(dm.x, 0), y: num(dm.y, 0) } : undefined,
    light: typeof raw.light === "number" && Number.isFinite(raw.light) ? Math.max(0, Math.min(1, raw.light)) : undefined,
    floor: {
      color: str(floor.color),
      pattern: (() => {
        const p = str(floor.pattern);
        return p === "planks" || p === "stones" || p === "tiles" || p === "grass" || p === "sand" || p === "none"
          ? p
          : undefined;
      })(),
    },
    walls: Array.isArray(raw.walls)
      ? raw.walls
          .filter((w): w is Record<string, unknown> => typeof w === "object" && w !== null)
          .map((w) => ({
            x: num(w.x, 0),
            y: num(w.y, 0),
            w: num(w.w, 0),
            h: num(w.h, 0),
            color: str(w.color),
          }))
      : [],
    props: Array.isArray(raw.props)
      ? raw.props
          .filter((p): p is Record<string, unknown> => typeof p === "object" && p !== null)
          .map(parseProp)
          .filter((p): p is SceneProp => p !== null)
      : [],
    hotspots: Array.isArray(raw.hotspots)
      ? raw.hotspots
          .filter((h): h is Record<string, unknown> => typeof h === "object" && h !== null)
          .map(parseHotspot)
          .filter((h): h is SceneHotspot => h !== null)
      : [],
    exits: Array.isArray(raw.exits)
      ? raw.exits
          .filter((e): e is Record<string, unknown> => typeof e === "object" && e !== null)
          .map(parseExit)
          .filter((e): e is SceneExit => e !== null)
      : [],
  };
}

/** Parsed layouts, keyed by location, with the file mtime they were read at. */
const cache = new Map<string, { layout: SceneLayout | null; mtimeMs: number }>();

export { parseLayout };

export async function loadSceneLayout(locationId: string): Promise<SceneLayout | null> {
  const file = path.join(config.dataDir, "scenes", `${locationId}.json`);
  // Re-read when the file changes on disk so layout edits show up without a restart.
  let mtimeMs = -1;
  try {
    mtimeMs = (await fs.stat(file)).mtimeMs;
  } catch {
    // missing file: handled below
  }
  const cached = cache.get(locationId);
  if (cached && cached.mtimeMs === mtimeMs) return cached.layout;
  let layout: SceneLayout | null = null;
  try {
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    layout = parseLayout(parsed);
    // The layout id must match the location it is keyed by — the file name wins
    // if they disagree, so a stray id inside the file cannot confuse lookups.
    if (layout && layout.id !== locationId) layout = { ...layout, id: locationId };
  } catch {
    layout = null;
  }
  cache.set(locationId, { layout, mtimeMs });
  return layout;
}

/** Test/admin helper: drop the cache (layouts are re-read on next request). */
export function clearSceneLayoutCache(): void {
  cache.clear();
}

/**
 * Player-safe projection. The layout schema is already player-safe by design
 * (no clue descriptions, no DM notes); the projection enforces a strict field
 * whitelist — every field is copied explicitly, so any future DM-only fields
 * added to a layout file can never reach the browser.
 */
export function publicSceneLayout(layout: SceneLayout): SceneLayout {
  return {
    id: layout.id,
    name: layout.name,
    size: { width: layout.size.width, height: layout.size.height },
    ...(layout.viewport
      ? { viewport: { width: layout.viewport.width, height: layout.viewport.height } }
      : {}),
    ...(layout.spawn ? { spawn: { x: layout.spawn.x, y: layout.spawn.y } } : {}),
    ...(layout.dm ? { dm: { x: layout.dm.x, y: layout.dm.y } } : {}),
    ...(layout.light !== undefined ? { light: layout.light } : {}),
    floor: {
      ...(layout.floor.color ? { color: layout.floor.color } : {}),
      ...(layout.floor.pattern ? { pattern: layout.floor.pattern } : {}),
    },
    walls: layout.walls.map((w) => ({
      x: w.x,
      y: w.y,
      w: w.w,
      h: w.h,
      ...(w.color ? { color: w.color } : {}),
    })),
    props: layout.props.map((p) => ({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      ...(p.w !== undefined ? { w: p.w } : {}),
      ...(p.h !== undefined ? { h: p.h } : {}),
      ...(p.r !== undefined ? { r: p.r } : {}),
      ...(p.color ? { color: p.color } : {}),
      ...(p.solid !== undefined ? { solid: p.solid } : {}),
      ...(p.height !== undefined ? { height: p.height } : {}),
      ...(p.label ? { label: p.label } : {}),
    })),
    hotspots: layout.hotspots.map((h) => ({
      id: h.id,
      kind: h.kind,
      ...(h.refId ? { refId: h.refId } : {}),
      ...(h.group?.length ? { group: h.group } : {}),
      ...(h.facing !== undefined ? { facing: h.facing } : {}),
      x: h.x,
      y: h.y,
      ...(h.radius !== undefined ? { radius: h.radius } : {}),
      label: h.label,
      ...(h.prompt ? { prompt: h.prompt } : {}),
    })),
    exits: layout.exits.map((e) => ({
      id: e.id,
      to: e.to,
      x: e.x,
      y: e.y,
      w: e.w,
      h: e.h,
      label: e.label,
    })),
  };
}