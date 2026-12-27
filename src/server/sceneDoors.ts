import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { clearSceneLayoutCache, loadSceneLayout, type SceneExit, type SceneLayout, type SceneWall } from "./sceneLayout.js";

export type MapLocRef = {
  id: string;
  name: string;
  type?: string;
  x: number;
  y: number;
  level?: number;
  stackWith?: string;
  links: string[];
};

export function createDefaultSceneLayout(id: string, name: string): SceneLayout {
  return {
    id,
    name: name || id,
    size: { width: 960, height: 624 },
    viewport: { width: 960, height: 624 },
    spawn: { x: 480, y: 312 },
    floor: { color: "#333a33", pattern: "stones" },
    walls: [
      { x: 0, y: 0, w: 960, h: 24 },
      { x: 0, y: 600, w: 960, h: 24 },
      { x: 0, y: 0, w: 24, h: 624 },
      { x: 936, y: 0, w: 24, h: 624 },
    ],
    props: [],
    hotspots: [],
    exits: [],
  };
}

/**
 * Split or trim any wall overlapping a doorway rect so players can always walk
 * into an auto-generated exit.
 */
function carveDoorwayFromWalls(walls: SceneWall[], ex: SceneExit): SceneWall[] {
  const pad = 6;
  const dx0 = ex.x - pad;
  const dy0 = ex.y - pad;
  const dx1 = ex.x + ex.w + pad;
  const dy1 = ex.y + ex.h + pad;
  const out: SceneWall[] = [];

  for (const w of walls) {
    const wx0 = w.x;
    const wy0 = w.y;
    const wx1 = w.x + w.w;
    const wy1 = w.y + w.h;

    const overlaps = wx0 < dx1 && wx1 > dx0 && wy0 < dy1 && wy1 > dy0;
    if (!overlaps) {
      out.push(w);
      continue;
    }

    // Horizontal wall (wider than tall): split left/right around doorway
    if (w.w >= w.h) {
      if (dx0 - wx0 >= 12) out.push({ ...w, w: Math.round(dx0 - wx0) });
      if (wx1 - dx1 >= 12) out.push({ ...w, x: Math.round(dx1), w: Math.round(wx1 - dx1) });
    } else {
      // Vertical wall: split top/bottom around doorway
      if (dy0 - wy0 >= 12) out.push({ ...w, h: Math.round(dy0 - wy0) });
      if (wy1 - dy1 >= 12) out.push({ ...w, y: Math.round(dy1), h: Math.round(wy1 - dy1) });
    }
  }
  return out;
}

function exitEdge(ex: SceneExit, layout: SceneLayout): "top" | "bottom" | "left" | "right" {
  const dTop = ex.y;
  const dBottom = layout.size.height - (ex.y + ex.h);
  const dLeft = ex.x;
  const dRight = layout.size.width - (ex.x + ex.w);
  const m = Math.min(dTop, dBottom, dLeft, dRight);
  if (m === dTop) return "top";
  if (m === dBottom) return "bottom";
  if (m === dLeft) return "left";
  return "right";
}

function pickAutoExit(
  layout: SceneLayout,
  loc: MapLocRef,
  target: MapLocRef,
  existingExits: SceneExit[],
): SceneExit {
  const W = layout.size.width;
  const H = layout.size.height;
  const dx = target.x - loc.x;
  const dy = target.y - loc.y;

  let edge: "top" | "bottom" | "left" | "right";
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
    edge = (target.level ?? 0) < (loc.level ?? 0) ? "bottom" : "top";
  } else if (Math.abs(dx) >= Math.abs(dy)) {
    edge = dx >= 0 ? "right" : "left";
  } else {
    edge = dy >= 0 ? "bottom" : "top";
  }

  // Offset along the wall if another exit already sits on this same edge
  const sameEdge = existingExits.filter((e) => exitEdge(e, layout) === edge);
  const slot = sameEdge.length;
  const offset = slot === 0 ? 0 : (slot % 2 === 1 ? 1 : -1) * Math.ceil(slot / 2) * 150;

  if (edge === "left" || edge === "right") {
    const h = 108;
    const w = 32;
    const y = Math.max(36, Math.min(H - h - 36, Math.round(H / 2 - h / 2 + offset)));
    const x = edge === "left" ? 0 : W - w;
    return { id: `auto-exit-${target.id}`, to: target.id, x, y, w, h, label: target.name || target.id };
  }

  const w = 108;
  const h = 28;
  const x = Math.max(36, Math.min(W - w - 36, Math.round(W / 2 - w / 2 + offset)));
  const y = edge === "top" ? 0 : H - h;
  return { id: `auto-exit-${target.id}`, to: target.id, x, y, w, h, label: target.name || target.id };
}

/**
 * Guarantee every map `link` on `loc` has a corresponding doorway exit in `layout`,
 * and remove stale `auto-exit-*` doors when a connection is deleted.
 */
export function ensureExitsForLocation(
  layout: SceneLayout,
  loc: MapLocRef,
  allLocations: MapLocRef[],
): { layout: SceneLayout; changed: boolean } {
  const byId = new Map(allLocations.map((l) => [l.id, l]));
  const linkSet = new Set(loc.links);
  let changed = false;

  // Drop stale auto-generated exits whose link was removed
  let exits = layout.exits.filter((e) => {
    if (e.id.startsWith("auto-exit-") && !linkSet.has(e.to)) {
      changed = true;
      return false;
    }
    return true;
  });

  let walls = [...layout.walls];

  for (const targetId of loc.links) {
    const target = byId.get(targetId);
    if (!target) continue;
    if (exits.some((e) => e.to === targetId)) continue;
    const ex = pickAutoExit(layout, loc, target, exits);
    exits = [...exits, ex];
    walls = carveDoorwayFromWalls(walls, ex);
    changed = true;
  }

  // Also ensure spawn is safely inside walkable bounds
  let spawn = layout.spawn;
  if (spawn) {
    const cx = Math.max(32, Math.min(layout.size.width - 32, spawn.x));
    const cy = Math.max(32, Math.min(layout.size.height - 32, spawn.y));
    if (cx !== spawn.x || cy !== spawn.y) {
      spawn = { x: cx, y: cy };
      changed = true;
    }
  }

  if (!changed) return { layout, changed: false };
  return { layout: { ...layout, walls, exits, spawn }, changed: true };
}

/**
 * Ensure every connected location on a map has a scene file and bidirectional doors.
 */
export async function syncMapDoors(locations: MapLocRef[]): Promise<void> {
  const scenesDir = path.join(config.dataDir, "scenes");
  await fs.mkdir(scenesDir, { recursive: true });

  for (const loc of locations) {
    const filePath = path.join(scenesDir, `${loc.id}.json`);
    let existing = await loadSceneLayout(loc.id);
    let created = false;
    if (!existing) {
      if (loc.links.length === 0) continue;
      existing = createDefaultSceneLayout(loc.id, loc.name);
      created = true;
    }
    const { layout: synced, changed } = ensureExitsForLocation(existing, loc, locations);
    if (created || changed) {
      await fs.writeFile(filePath, JSON.stringify(synced, null, 2), "utf8");
    }
  }
  clearSceneLayoutCache();
}
