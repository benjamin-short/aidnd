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

/** Props tall enough to climb (world px). */
export const CLIMB_HEIGHT = 36;

export type Climbable = { x: number; y: number; w: number; h: number };

/** Rect footprint of every climbable prop in the scene. */
export function climbables(layout: SceneLayout): Climbable[] {
  const out: Climbable[] = [];
  for (const p of layout.props) {
    if ((p.height ?? 0) >= CLIMB_HEIGHT && (p.kind === "crate-stack" || p.kind === "ledge")) {
      const w = p.w ?? 60, h = p.h ?? 28;
      out.push({ x: p.x - w / 2, y: p.y - h / 2, w, h });
    }
  }
  return out;
}

/** Is (x, y) standing on a climbable? Used to draw the player elevated. */
export function onClimbable(x: number, y: number, layout: SceneLayout): boolean {
  return climbables(layout).some((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
}

/**
 * Attempt to mount a climbable from just outside its footprint.
 * Returns the position on top of it, or null if there's nothing to climb.
 * `reach` is how far beyond the edge the player may grab from.
 */
export function tryClimb(
  from: Vec,
  dx: number,
  dy: number,
  layout: SceneLayout,
  reach = 10,
): Vec | null {
  if (dx === 0 && dy === 0) return null;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  for (const c of climbables(layout)) {
    // Is the player within reach of this climbable's near edge, roughly facing it?
    const cx = Math.max(c.x, Math.min(from.x, c.x + c.w));
    const cy = Math.max(c.y, Math.min(from.y, c.y + c.h));
    const dist = Math.hypot(from.x - cx, from.y - cy);
    if (dist > reach + PLAYER_RADIUS) continue;
    // Must be moving toward it (or standing still against it).
    const toX = cx - from.x, toY = cy - from.y;
    const dot = toX * ux + toY * uy;
    if (dot < -0.1) continue;
    // Land on the near edge, nudged inside.
    return { x: cx + ux * 4, y: cy + uy * 4 };
  }
  return null;
}

const RECT_KINDS = new Set(["rect", "bar", "shelf", "stall", "fireplace", "crate", "crate-stack", "ledge"]);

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

export function buildSolids(layout: SceneLayout, opts: { climbing?: boolean } = {}): Solid[] {
  const solids: Solid[] = layout.walls.map((w) => ({
    type: "rect" as const,
    x: w.x,
    y: w.y,
    w: w.w,
    h: w.h,
  }));
  for (const prop of layout.props) {
    // Climbable props are not solid while the climber is on top of them.
    const climbable = (prop.height ?? 0) >= CLIMB_HEIGHT && (prop.kind === "crate-stack" || prop.kind === "ledge");
    if (climbable && opts.climbing) continue;
    solids.push(...propSolids(prop));
  }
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
 * Find a walkable point near `wanted` — used for test spawns and quick drops,
 * where the editor may have placed the marker inside a newly drawn wall/prop.
 * Searches outward in a spiral until a spot clears every solid.
 */
export function findWalkablePoint(wanted: Vec, solids: Solid[], layout: SceneLayout): Vec {
  const r = PLAYER_RADIUS;
  const clampX = (x: number) => Math.max(r + 2, Math.min(layout.size.width - r - 2, x));
  const clampY = (y: number) => Math.max(r + 2, Math.min(layout.size.height - r - 2, y));
  const start = { x: clampX(wanted.x), y: clampY(wanted.y) };
  if (!blocked(start.x, start.y, solids, layout)) return start;

  for (let radius = 6; radius <= Math.max(layout.size.width, layout.size.height); radius += 6) {
    for (let a = 0; a < 16; a++) {
      const angle = (a / 16) * Math.PI * 2;
      const x = clampX(start.x + Math.cos(angle) * radius);
      const y = clampY(start.y + Math.sin(angle) * radius);
      if (!blocked(x, y, solids, layout)) return { x, y };
    }
  }
  return { x: layout.size.width / 2, y: layout.size.height / 2 };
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