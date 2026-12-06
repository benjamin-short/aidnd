import type { SceneLayout } from "./types";
import type { EditState } from "./state";
import { DM_RADIUS } from "../../../src/web/sceneEngine";
import { drawScene } from "../../../src/web/sceneRender";

/**
 * Canvas: renders the scene with the game's own renderer, then overlays
 * editor chrome (selection outlines, spawn/DM markers, the viewport frame).
 */

export type CanvasView = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  /** world -> CSS px */
  scale: number;
  /** world offset of the canvas's drawing origin (the scene may be centered) */
  offX: number;
  offY: number;
};

export function setupCanvas(canvas: HTMLCanvasElement): CanvasView {
  const ctx = canvas.getContext("2d")!;
  return { canvas, ctx, scale: 1, offX: 0, offY: 0 };
}

/** Size the backing store (2x for retina) and compute the world->CSS scale. */
export function computeView(view: CanvasView, layout: SceneLayout) {
  const vw = view.canvas.clientWidth || 800;
  const vh = view.canvas.clientHeight || 600;
  const dpr = 2;
  view.canvas.width = Math.max(1, Math.round(vw * dpr));
  view.canvas.height = Math.max(1, Math.round(vh * dpr));
  const scale = Math.min(vw / layout.size.width, vh / layout.size.height);
  view.scale = scale;
  view.offX = (vw - layout.size.width * scale) / 2;
  view.offY = (vh - layout.size.height * scale) / 2;
}

export function worldToScreen(view: CanvasView, x: number, y: number): { x: number; y: number } {
  return { x: view.offX + x * view.scale, y: view.offY + y * view.scale };
}

export function screenToWorld(view: CanvasView, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - view.offX) / view.scale, y: (sy - view.offY) / view.scale };
}

export function drawEditorScene(view: CanvasView, state: EditState, time: number, previewWall?: { x: number; y: number; w: number; h: number } | null) {
  const { ctx, canvas } = view;
  const layout = state.scene;
  computeView(view, layout);
  const dpr = 2;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0b0e12";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.translate(view.offX, view.offY);
  ctx.scale(view.scale, view.scale);
  ctx.imageSmoothingEnabled = false;

  drawScene(ctx, layout, {
    time,
    view: { x: 0, y: 0, w: layout.size.width, h: layout.size.height },
    discoveredClues: new Set(),
    nearHotspot: null,
    sprites: [],
    dm: layout.dm ? { x: layout.dm.x, y: layout.dm.y, name: "Winx", near: false } : null,
  });

  drawSelection(ctx, state);
  drawMarkers(ctx, state);
  if (previewWall) {
    ctx.save();
    ctx.strokeStyle = "#e8c050";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(previewWall.x, previewWall.y, previewWall.w, previewWall.h);
    ctx.restore();
  }
  ctx.restore();

  // scene frame
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = "#e8c050";
  ctx.lineWidth = 3;
  ctx.strokeRect(
    (view.offX - 2) * dpr,
    (view.offY - 2) * dpr,
    (layout.size.width * view.scale + 4) * dpr,
    (layout.size.height * view.scale + 4) * dpr,
  );
}

function drawSelection(ctx: CanvasRenderingContext2D, state: EditState) {
  const sel = state.selected;
  if (!sel) return;
  const scene = state.scene;
  ctx.save();
  ctx.strokeStyle = "#e8c050";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  if (sel.kind === "prop") {
    const prop = scene.props.find((p) => p.id === sel.id);
    if (prop) strokeProp(ctx, prop);
  } else if (sel.kind === "hotspot") {
    const hot = scene.hotspots.find((h) => h.id === sel.id);
    if (hot) {
      ctx.beginPath();
      ctx.arc(hot.x, hot.y, hot.radius ?? 56, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hot.x, hot.y, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (sel.kind === "exit") {
    const exit = scene.exits.find((e) => e.id === sel.id);
    if (exit) ctx.strokeRect(exit.x, exit.y, exit.w, exit.h);
  } else if (sel.kind === "wall") {
    const wall = scene.walls[sel.index];
    if (wall) ctx.strokeRect(wall.x, wall.y, wall.w, wall.h);
  } else if (sel.kind === "spawn" && scene.spawn) {
    ctx.strokeRect(scene.spawn.x - 10, scene.spawn.y - 10, 20, 20);
  } else if (sel.kind === "dm" && scene.dm) {
    ctx.strokeRect(scene.dm.x - 10, scene.dm.y - 10, 20, 20);
  }
  ctx.restore();
}

function strokeProp(ctx: CanvasRenderingContext2D, prop: { x: number; y: number; w?: number; h?: number; r?: number; kind: string }) {
  if (prop.r != null) {
    ctx.beginPath();
    ctx.arc(prop.x, prop.y, prop.r, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const w = prop.w ?? 40;
    const h = prop.h ?? 40;
    ctx.strokeRect(prop.x - w / 2, prop.y - h / 2, w, h);
  }
}

function drawMarkers(ctx: CanvasRenderingContext2D, state: EditState) {
  const { scene } = state;
  ctx.save();
  if (scene.spawn) {
    const { x, y } = scene.spawn;
    ctx.fillStyle = "#e8c050";
    ctx.fillRect(x - 3, y - 3, 6, 6);
    ctx.fillStyle = "#0b0e12";
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    ctx.fillStyle = "#e8c050";
    ctx.font = "8px 'Press Start 2P', monospace";
    ctx.textAlign = "center";
    ctx.fillText("SPAWN", x, y - 12);
  }
  if (scene.dm) {
    const { x, y } = scene.dm;
    ctx.strokeStyle = "#d8b8f0";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(x, y, DM_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Hit-test the canvas: what (if anything) is under (sx, sy)? */
export function hitTest(
  view: CanvasView,
  state: EditState,
  sx: number,
  sy: number,
): { kind: string; id: string | number } | null {
  const world = screenToWorld(view, sx, sy);
  const { scene } = state;

  for (let i = scene.exits.length - 1; i >= 0; i--) {
    const e = scene.exits[i]!;
    if (world.x >= e.x && world.x <= e.x + e.w && world.y >= e.y && world.y <= e.y + e.h) return { kind: "exit", id: e.id };
  }
  if (scene.spawn && Math.hypot(world.x - scene.spawn.x, world.y - scene.spawn.y) <= 18) return { kind: "spawn", id: "spawn" };
  if (scene.dm && Math.hypot(world.x - scene.dm.x, world.y - scene.dm.y) <= 18) return { kind: "dm", id: "dm" };
  for (let i = scene.hotspots.length - 1; i >= 0; i--) {
    const h = scene.hotspots[i]!;
    if (Math.hypot(world.x - h.x, world.y - h.y) <= (h.radius ?? 56)) return { kind: "hotspot", id: h.id };
  }
  for (let i = scene.props.length - 1; i >= 0; i--) {
    const p = scene.props[i]!;
    if (p.r != null) {
      if (Math.hypot(world.x - p.x, world.y - p.y) <= p.r) return { kind: "prop", id: p.id };
    } else {
      const w = p.w ?? 40;
      const h = p.h ?? 40;
      if (world.x >= p.x - w / 2 && world.x <= p.x + w / 2 && world.y >= p.y - h / 2 && world.y <= p.y + h / 2)
        return { kind: "prop", id: p.id };
    }
  }
  for (let i = scene.walls.length - 1; i >= 0; i--) {
    const w = scene.walls[i]!;
    if (world.x >= w.x && world.x <= w.x + w.w && world.y >= w.y && world.y <= w.y + w.h) return { kind: "wall", id: i };
  }
  return null;
}
