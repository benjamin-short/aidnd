import type { SceneLayout, SceneProp } from "./clientApi";

function hash(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function shadeHex(hex: string, amt: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const target = amt >= 0 ? 255 : 0;
  const t = Math.abs(amt);
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toHex(rgb[0]! + (target - rgb[0]!) * t)}${toHex(rgb[1]! + (target - rgb[1]!) * t)}${toHex(rgb[2]! + (target - rgb[2]!) * t)}`;
}

const dataUrlCache = new Map<string, string>();

/**
 * Render a miniature top-down pixel-art preview of a real SceneLayout
 * (floor texture, walls, props, exits) so maps resemble actual game screens.
 */
export function renderMiniSceneCanvas(layout: SceneLayout, pw: number, ph: number): HTMLCanvasElement {
  const w = Math.max(24, Math.round(pw));
  const h = Math.max(18, Math.round(ph));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;

  const base = layout.floor.color ?? "#2e352e";
  const pattern = layout.floor.pattern ?? "stones";

  // 1. Floor texture
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  if (pattern === "planks") {
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = shadeHex(base, (y / 4) % 2 === 0 ? 0.08 : -0.06);
      ctx.fillRect(0, y, w, 3);
      ctx.fillStyle = shadeHex(base, -0.35);
      ctx.fillRect(0, y + 3, w, 1);
    }
  } else if (pattern === "stones" || pattern === "tiles") {
    const step = pattern === "tiles" ? 6 : 5;
    for (let y = 0; y < h; y += step) {
      const row = Math.floor(y / step);
      for (let x = 0; x < w; x += step) {
        const off = pattern === "stones" && row % 2 === 1 ? 2 : 0;
        const jitter = (hash(x + off, y) - 0.5) * 0.16;
        ctx.fillStyle = shadeHex(base, pattern === "tiles" ? ((row + Math.floor(x / step)) % 2 === 0 ? 0.09 : -0.07) : jitter);
        ctx.fillRect(x + off, y, step - 1, step - 1);
      }
    }
  } else if (pattern === "sand" || pattern === "grass") {
    for (let y = 0; y < h; y += 3) {
      for (let x = 0; x < w; x += 4) {
        if (hash(x, y) > 0.72) {
          ctx.fillStyle = shadeHex(base, pattern === "grass" ? 0.18 : 0.1);
          ctx.fillRect(x, y, 2, 1);
        }
      }
    }
  }

  const sx = w / Math.max(1, layout.size.width);
  const sy = h / Math.max(1, layout.size.height);
  const box = (px: number, py: number, rw: number, rh: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px), Math.round(py), Math.max(2, Math.round(rw)), Math.max(2, Math.round(rh)));
  };

  // 2. Floor-level props (rugs & piers) first
  const drawPropMini = (p: SceneProp) => {
    const cx = p.x * sx;
    const cy = p.y * sy;
    const rw = (p.w ?? (p.r ?? 24) * 2) * sx;
    const rh = (p.h ?? (p.r ?? 24) * 2) * sy;
    const x0 = cx - rw / 2;
    const y0 = cy - rh / 2;

    if (p.kind === "rug") {
      box(x0, y0, rw, rh, "#7c323e");
      if (rw > 6 && rh > 6) box(x0 + 1, y0 + 1, rw - 2, rh - 2, "#9a424c");
      return;
    }
    if (p.kind === "rect" && p.id.startsWith("pier-")) {
      // Water pool under pier edge + timber planks
      box(x0 - 2, y0 - 2, rw + 4, rh + 4, "#193f54");
      box(x0, y0, rw, rh, p.color ?? "#6d4e34");
      return;
    }
    if (p.kind === "bar") {
      box(x0, y0, rw, rh, "#332117");
      box(x0 + 1, y0 + 1, Math.max(2, rw - 2), Math.max(2, rh - 2), "#855636");
      return;
    }
    if (p.kind === "fireplace") {
      box(x0, y0, rw, rh, "#4d454c");
      box(x0 + rw * 0.25, y0 + rh * 0.3, rw * 0.5, rh * 0.5, "#ff9b3d");
      return;
    }
    if (p.kind === "fountain") {
      const r = Math.max(3, (p.r ?? 40) * sx);
      ctx.fillStyle = "#5c646d";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#4fa4cf";
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, r * 0.72), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#dff6ff";
      ctx.fillRect(Math.round(cx - 1), Math.round(cy - 1), 2, 2);
      return;
    }
    if (p.kind === "tree") {
      const r = Math.max(3, (p.r ?? 36) * sx);
      ctx.fillStyle = "#26522e";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#488c4b";
      ctx.beginPath();
      ctx.arc(cx - 1, cy - 1, Math.max(2, r * 0.68), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    if (p.kind === "stall") {
      box(x0, y0, rw, rh, "#9a4438");
      box(x0 + 1, y0 + 1, Math.max(2, rw * 0.45), Math.max(2, rh - 2), "#e6b85c");
      return;
    }
    if (p.kind === "table") {
      box(x0, y0, rw, rh, "#8a5c3a");
      return;
    }
    if (p.kind === "lamp") {
      ctx.fillStyle = "#ffd970";
      ctx.fillRect(Math.round(cx - 1), Math.round(cy - 1), 3, 3);
      return;
    }
    if (p.kind === "barrel" || p.kind === "crate" || p.kind === "crate-stack") {
      box(x0, y0, rw, rh, "#8c653f");
      return;
    }
    if (p.kind === "shelf" || p.kind === "ledge") {
      box(x0, y0, rw, rh, p.color ?? "#5e565e");
      return;
    }
    box(x0, y0, rw, rh, p.color ?? "#686258");
  };

  for (const p of layout.props) {
    if (p.solid === false || (p.kind === "rect" && p.id.startsWith("pier-"))) drawPropMini(p);
  }
  for (const p of layout.props) {
    if (p.solid !== false && !(p.kind === "rect" && p.id.startsWith("pier-"))) drawPropMini(p);
  }

  // 3. Walls
  for (const wall of layout.walls) {
    const wx = wall.x * sx;
    const wy = wall.y * sy;
    const ww = Math.max(2, wall.w * sx);
    const wh = Math.max(2, wall.h * sy);
    ctx.fillStyle = wall.color ?? "#564952";
    ctx.fillRect(Math.round(wx), Math.round(wy), Math.round(ww), Math.round(wh));
    ctx.fillStyle = shadeHex(wall.color ?? "#564952", 0.25);
    ctx.fillRect(Math.round(wx), Math.round(wy), Math.round(ww), 1);
  }

  // 4. Exits (bright doorway thresholds)
  for (const ex of layout.exits) {
    box(ex.x * sx, ex.y * sy, ex.w * sx, ex.h * sy, "#e8c050");
  }

  // 5. Subtle ambient darkening for dark cellars / dungeons
  if (layout.light !== undefined && layout.light < 0.75) {
    ctx.fillStyle = `rgba(6, 9, 16, ${(1 - layout.light) * 0.42})`;
    ctx.fillRect(0, 0, w, h);
  }

  return c;
}

export function miniSceneDataUrl(layout: SceneLayout, pw: number, ph: number): string {
  const key = `${layout.id}|${Math.round(pw)}x${Math.round(ph)}|${layout.props.length}|${layout.walls.length}`;
  const hit = dataUrlCache.get(key);
  if (hit) return hit;
  const url = renderMiniSceneCanvas(layout, pw, ph).toDataURL("image/png");
  dataUrlCache.set(key, url);
  return url;
}
