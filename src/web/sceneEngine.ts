import type { SceneLayout, SceneProp, SceneHotspot, SceneExit } from "./clientApi";
import { PX } from "./pixel";

/**
 * Pure playfield logic: collision, movement, camera and hotspot/exit queries.
 * No React and no canvas here — ScenePlayfield.tsx drives this per frame.
 */

export const PLAYER_RADIUS = 12;
export const MOVE_SPEED = 221; // world px per second (+30%)
export const INTERACT_REACH = 1.6; // how much past the radius the prompt/E-key reaches
export const DM_RADIUS = 64; // within this, Winx's bubble/hint shows and she can be talked to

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

/**
 * Point just inside the exit that leads to `fromScene` — where the player
 * arrives after travelling there. Null when the scene has no matching exit.
 */
export function arrivalPoint(layout: SceneLayout, fromScene?: string | null): Vec | null {
  if (!fromScene) return null;
  const exit = layout.exits.find((e) => e.to === fromScene);
  if (!exit) return null;
  const edge = exitEdge(exit, layout);
  const r = PLAYER_RADIUS;
  if (edge === "top") return { x: exit.x + exit.w / 2, y: exit.y + exit.h + r + 4 };
  if (edge === "bottom") return { x: exit.x + exit.w / 2, y: exit.y - r - 4 };
  if (edge === "left") return { x: exit.x + exit.w + r + 4, y: exit.y + exit.h / 2 };
  return { x: exit.x - r - 4, y: exit.y + exit.h / 2 };
}

function exitEdge(e: SceneExit, layout: SceneLayout): "top" | "bottom" | "left" | "right" {
  const dTop = e.y;
  const dBottom = layout.size.height - (e.y + e.h);
  const dLeft = e.x;
  const dRight = layout.size.width - (e.x + e.w);
  const m = Math.min(dTop, dBottom, dLeft, dRight);
  if (m === dTop) return "top";
  if (m === dBottom) return "bottom";
  if (m === dLeft) return "left";
  return "right";
}

/**
 * Point just outside a hotspot's edge, toward the player — where to walk to.
 * The point is nudged off any solid (e.g. the bar) so the player walks to the
 * edge of the obstacle instead of a point hidden behind it.
 */
export function approachPoint(
  pos: Vec,
  h: SceneHotspot,
  solids: Solid[] = [],
  layout?: SceneLayout,
): Vec {
  const d = Math.hypot(h.x - pos.x, h.y - pos.y) || 1;
  const reach = Math.max(0, hotspotRadius(h) * 0.6);
  const desired = {
    x: h.x - ((h.x - pos.x) / d) * reach,
    y: h.y - ((h.y - pos.y) / d) * reach,
  };
  if (!layout) return desired;
  // Back off along the player-to-target line until the point is walkable. The
  // last walkable point wins, so the player ends up as close as the obstacles allow.
  let best: Vec | null = null;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = pos.x + (desired.x - pos.x) * t;
    const y = pos.y + (desired.y - pos.y) * t;
    if (blocked(x, y, solids, layout)) continue;
    best = { x, y };
    if (t === 1) break;
  }
  return best ?? pos;
}