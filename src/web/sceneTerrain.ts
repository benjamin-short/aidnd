import type { SceneLayout, SceneProp, SceneWall } from "./clientApi";
import { PX, hash, shade } from "./pixel";

/**
 * Static terrain (floor, walls, rugs) baked once per layout into a canvas at
 * art-pixel resolution (1 canvas px = PX world px). The renderer blits the
 * visible slice each frame, so big maps stay cheap.
 */

const cache = new WeakMap<SceneLayout, HTMLCanvasElement>();

export function getTerrain(layout: SceneLayout): HTMLCanvasElement {
  const hit = cache.get(layout);
  if (hit) return hit;
  const w = Math.ceil(layout.size.width / PX);
  const h = Math.ceil(layout.size.height / PX);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  paintFloor(g, layout, w, h);
  for (const wall of layout.walls) paintWall(g, wall);
  for (const prop of layout.props) if (prop.kind === "rug") paintRug(g, prop);
  cache.set(layout, canvas);
  return canvas;
}

function fill(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string): void {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, base: string, density: number, seed: number): void {
  const light = shade(base, 0.1);
  const dark = shade(base, -0.12);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = hash(x, y, seed);
      if (n < density) fill(g, x, y, 1, 1, light);
      else if (n > 1 - density) fill(g, x, y, 1, 1, dark);
    }
  }
}

function paintFloor(g: CanvasRenderingContext2D, layout: SceneLayout, w: number, h: number): void {
  const base = layout.floor.color ?? "#2a2f28";
  fill(g, 0, 0, w, h, base);
  switch (layout.floor.pattern ?? "none") {
    case "planks":
      paintPlanks(g, w, h, base);
      break;
    case "stones":
      paintStones(g, w, h, base);
      break;
    case "tiles":
      paintTiles(g, w, h, base);
      break;
    case "grass":
      paintGrass(g, w, h, base);
      break;
    case "sand":
      paintSand(g, w, h, base);
      break;
    default:
      speckle(g, w, h, base, 0.02, 1);
  }
}

function paintPlanks(g: CanvasRenderingContext2D, w: number, h: number, base: string): void {
  const plankH = 12;
  for (let r = 0, y0 = 0; y0 < h; r++, y0 += plankH) {
    fill(g, 0, y0, w, plankH, shade(base, (hash(r, 0, 3) - 0.5) * 0.14));
    // seams between planks along the row
    let x = Math.floor(hash(r, 1, 4) * 60);
    while (x < w) {
      fill(g, x, y0, 1, plankH, shade(base, -0.38));
      fill(g, x + 2, y0 + 2, 1, 1, shade(base, 0.2)); // nail
      fill(g, x - 2, y0 + 2, 1, 1, shade(base, 0.2));
      x += 46 + Math.floor(hash(r, x, 5) * 44);
    }
    fill(g, 0, y0, w, 1, shade(base, -0.4)); // gap between rows
    fill(g, 0, y0 + 1, w, 1, shade(base, 0.08)); // highlight
  }
  speckle(g, w, h, base, 0.025, 9);
}

function paintStones(g: CanvasRenderingContext2D, w: number, h: number, base: string): void {
  const rowH = 11;
  const mortar = shade(base, -0.45);
  fill(g, 0, 0, w, h, mortar);
  for (let r = 0, y0 = 0; y0 < h; r++, y0 += rowH) {
    let x = -Math.floor(hash(r, 2, 6) * 18);
    while (x < w) {
      const sw = 14 + Math.floor(hash(r, x, 7) * 10);
      const col = shade(base, (hash(x, r, 8) - 0.5) * 0.2);
      const x0 = Math.max(0, x + 1);
      const ww = Math.min(sw - 1, w - x0);
      if (ww > 0) {
        fill(g, x0, y0 + 1, ww, rowH - 1, col);
        fill(g, x0, y0 + 1, ww, 1, shade(col, 0.16)); // chiseled top
        fill(g, x0, y0 + rowH - 1, ww, 1, shade(col, -0.16));
        // rounded corners
        fill(g, x0, y0 + 1, 1, 1, mortar);
        fill(g, x0 + ww - 1, y0 + 1, 1, 1, mortar);
        fill(g, x0, y0 + rowH - 1, 1, 1, mortar);
        fill(g, x0 + ww - 1, y0 + rowH - 1, 1, 1, mortar);
        if (hash(x, r, 9) < 0.3) fill(g, x0 + 3 + Math.floor(hash(r, x, 10) * 6), y0 + 4, 2, 1, shade(col, -0.14)); // crack
      }
      x += sw;
    }
  }
}

function paintTiles(g: CanvasRenderingContext2D, w: number, h: number, base: string): void {
  const s = 12;
  for (let ty = 0; ty * s < h; ty++) {
    for (let tx = 0; tx * s < w; tx++) {
      const col = shade(base, (tx + ty) % 2 === 0 ? 0.05 : -0.05);
      fill(g, tx * s, ty * s, s, s, col);
      fill(g, tx * s, ty * s, s, 1, shade(base, -0.35));
      fill(g, tx * s, ty * s, 1, s, shade(base, -0.35));
    }
  }
  speckle(g, w, h, base, 0.015, 11);
}

function paintGrass(g: CanvasRenderingContext2D, w: number, h: number, base: string): void {
  speckle(g, w, h, base, 0.03, 12);
  const blade = shade(base, 0.22);
  for (let y = 0; y < h - 2; y++) {
    for (let x = 0; x < w; x++) {
      const n = hash(x, y, 13);
      if (n < 0.035) {
        fill(g, x, y, 1, 2, blade);
      } else if (n > 0.9985) {
        fill(g, x, y, 1, 1, hash(x, y, 14) < 0.5 ? "#e8a0b0" : "#e8d070"); // flowers
      }
    }
  }
}

function paintSand(g: CanvasRenderingContext2D, w: number, h: number, base: string): void {
  speckle(g, w, h, base, 0.04, 15);
  const ripple = shade(base, 0.09);
  for (let y = 6; y < h; y += 9) {
    for (let x = 0; x < w; x++) {
      if (Math.sin(x / 7 + y * 0.9) > 0.55) fill(g, x, y, 1, 1, ripple);
    }
  }
}

function paintWall(g: CanvasRenderingContext2D, wall: SceneWall): void {
  const x0 = Math.round(wall.x / PX);
  const y0 = Math.round(wall.y / PX);
  const w = Math.max(1, Math.round(wall.w / PX));
  const h = Math.max(1, Math.round(wall.h / PX));
  const base = wall.color ?? "#3d3a42";
  const mortar = shade(base, -0.5);
  fill(g, x0, y0, w, h, mortar);
  const courseH = 6;
  for (let c = 0; c * courseH < h; c++) {
    const cy = y0 + c * courseH;
    const ch = Math.min(courseH, y0 + h - cy);
    let x = x0 - ((c % 2) * 5);
    while (x < x0 + w) {
      const bw = 10;
      const bx = Math.max(x0, x + 1);
      const bww = Math.min(x + bw, x0 + w) - bx - (x + bw <= x0 + w ? 1 : 0);
      if (bww > 0 && ch > 1) {
        const col = shade(base, (hash(x, c, 16) - 0.5) * 0.18);
        fill(g, bx, cy + 1, bww, ch - 1, col);
        fill(g, bx, cy + 1, bww, 1, shade(col, 0.14));
      }
      x += bw;
    }
  }
  fill(g, x0, y0, w, 1, shade(base, 0.3)); // top rim light
  fill(g, x0, y0 + h - 1, w, 1, shade(base, -0.6)); // base shadow
}

function paintRug(g: CanvasRenderingContext2D, p: SceneProp): void {
  const w = Math.round((p.w ?? 200) / PX);
  const h = Math.round((p.h ?? 120) / PX);
  const x0 = Math.round(p.x / PX - w / 2);
  const y0 = Math.round(p.y / PX - h / 2);
  const base = p.color ?? "#6a2a30";
  const gold = "#c4a35a";
  // fringe tassels left/right
  for (let y = y0 + 2; y < y0 + h - 2; y += 2) {
    fill(g, x0 - 2, y, 2, 1, "#d8c8a0");
    fill(g, x0 + w, y, 2, 1, "#d8c8a0");
  }
  fill(g, x0, y0, w, h, shade(base, -0.55)); // outline
  fill(g, x0 + 1, y0 + 1, w - 2, h - 2, gold);
  fill(g, x0 + 2, y0 + 2, w - 4, h - 4, shade(base, -0.2));
  fill(g, x0 + 4, y0 + 4, w - 8, h - 8, base);
  // diamond lattice
  const light = shade(base, 0.16);
  for (let cy = y0 + 9; cy < y0 + h - 6; cy += 8) {
    for (let cx = x0 + 9; cx < x0 + w - 6; cx += 8) {
      fill(g, cx, cy - 2, 1, 5, light);
      fill(g, cx - 2, cy, 5, 1, light);
      fill(g, cx - 1, cy - 1, 3, 3, shade(base, 0.05));
    }
  }
  fill(g, x0 + 1, y0 + 1, w - 2, 1, shade(gold, 0.25));
}