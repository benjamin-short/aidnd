import type { SceneLayout, SceneProp, SceneHotspot, SceneExit } from "./clientApi";
import { PX } from "./pixel";

/**
 * Pure playfield logic: collision, movement, camera and hotspot/exit queries.
 * No React and no canvas here — ScenePlayfield.tsx drives this per frame.
 */

export const PLAYER_RADIUS = 12;
export const MOVE_SPEED = 170; // world px per second
export const INTERACT_REACH = 1.6; // how much past the radius the prompt/E-key reaches

export type Vec = { x: number; y: number };
export type Size = { width: number; height: number };

export type Solid =
  | { type: "rect"; x: number; y: number; w: number; h: number }
  | { type: "circle"; x: number; y: number; r: number };

const RECT_KINDS = new Set(["rect", "bar", "shelf", "stall", "fireplace", "crate"]);

/** Collision shapes for one prop, derived from its kind + dimensions. */
export function propSolids(prop: SceneProp): Solid[] {
  if (prop.solid === false) return [];
  if (RECT_KINDS.has(prop.kind)) {
    const w = prop.w ?? 40;
    const h = prop.h ?? 40;
    return [{ type: "rect", x: prop.x - w / 2, y: prop.y - h / 2, w, h }];
  }
  return [{ type: "circle", x: prop.x, y: prop.y, r: prop.r ?? 20 }];
}

export function buildSolids(layout: SceneLayout): Solid[] {
  const solids: Solid[] = layout.walls.map((w) => ({
    type: "rect" as const,
    x: w.x,
    y: w.y,
    w: w.w,
    h: w.h,
  }));
  for (const prop of layout.props) solids.push(...propSolids(prop));
  return solids;
}

/** Is a player circle at (x, y) colliding with anything? */
export function blocked(x: number, y: number, solids: Solid[], layout: SceneLayout): boolean {
  const r = PLAYER_RADIUS;
  if (x < r || y < r || x > layout.size.width - r || y > layout.size.height - r) return true;
  for (const s of solids) {
    if (s.type === "rect") {
      if (x > s.x - r && x < s.x + s.w + r && y > s.y - r && y < s.y + s.h + r) return true;
    } else if (Math.hypot(x - s.x, y - s.y) < s.r + r) {
      return true;
    }
  }
  return false;
}

/**
 * Advance a position by (dx, dy) with axis-separated collision so the player
 * slides along walls instead of sticking. Returns the new position.
 */
export function moveWithCollision(
  from: Vec,
  dx: number,
  dy: number,
  solids: Solid[],
  layout: SceneLayout,
): Vec {
  let { x, y } = from;
  if (dx !== 0 && !blocked(x + dx, y, solids, layout)) x += dx;
  if (dy !== 0 && !blocked(x, y + dy, solids, layout)) y += dy;
  // Safety clamp (walls should already handle this)
  x = Math.max(PLAYER_RADIUS, Math.min(layout.size.width - PLAYER_RADIUS, x));
  y = Math.max(PLAYER_RADIUS, Math.min(layout.size.height - PLAYER_RADIUS, y));
  return { x, y };
}

export function viewportSize(layout: SceneLayout): Size {
  return {
    width: layout.viewport?.width ?? 800,
    height: layout.viewport?.height ?? 520,
  };
}

/** Camera top-left so the player stays centered, clamped to world bounds. */
export function cameraFor(pos: Vec, layout: SceneLayout): Vec {
  const vp = viewportSize(layout);
  // Snapped to the art-pixel grid so terrain/sprites never shimmer while scrolling.
  const clampSnap = (v: number, max: number) => Math.max(0, Math.min(max, Math.round(v / PX) * PX));
  return {
    x: clampSnap(pos.x - vp.width / 2, layout.size.width - vp.width),
    y: clampSnap(pos.y - vp.height / 2, layout.size.height - vp.height),
  };
}

export function hotspotRadius(h: SceneHotspot): number {
  return h.radius ?? 40;
}

/** Nearest hotspot within reach of the player, if any. */
export function nearestHotspot(
  pos: Vec,
  hotspots: SceneHotspot[],
  withinReach = INTERACT_REACH,
): SceneHotspot | null {
  let best: SceneHotspot | null = null;
  let bestDist = Infinity;
  for (const h of hotspots) {
    const d = Math.hypot(h.x - pos.x, h.y - pos.y);
    if (d <= hotspotRadius(h) * withinReach && d < bestDist) {
      best = h;
      bestDist = d;
    }
  }
  return best;
}

/** Which exit (if any) does the player overlap? */
export function exitAt(pos: Vec, exits: SceneExit[]): SceneExit | null {
  const r = PLAYER_RADIUS;
  for (const e of exits) {
    if (pos.x > e.x - r && pos.x < e.x + e.w + r && pos.y > e.y - r && pos.y < e.y + e.h + r) {
      return e;
    }
  }
  return null;
}

export function spawnPoint(layout: SceneLayout): Vec {
  return layout.spawn ?? {
    x: layout.size.width / 2,
    y: layout.size.height / 2,
  };
}

/** Point just outside a hotspot's edge, toward the player — where to walk to. */
export function approachPoint(pos: Vec, h: SceneHotspot): Vec {
  const d = Math.hypot(h.x - pos.x, h.y - pos.y) || 1;
  const reach = Math.max(0, hotspotRadius(h) * 0.6);
  return {
    x: h.x - ((h.x - pos.x) / d) * reach,
    y: h.y - ((h.y - pos.y) / d) * reach,
  };
}