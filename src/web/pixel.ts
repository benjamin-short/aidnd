/**
 * Pixel-art drawing primitives. The playfield draws in world coordinates, but
 * every shape is snapped to a PX-sized grid so the whole scene reads as chunky
 * low-res pixels. One "art pixel" = PX world px.
 */

export const PX = 2;

export const snap = (v: number): number => Math.round(v / PX) * PX;

export const PIXEL_FONT = '"Press Start 2P", "Courier New", monospace';

/** Deterministic 0..1 noise from integer-ish coordinates. */
export function hash(a: number, b: number, seed = 0): number {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// --- color helpers ---

function parseHex(c: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

/** amt > 0 lightens toward white, amt < 0 darkens toward black (-1..1). */
export function shade(color: string, amt: number): string {
  const rgb = parseHex(color);
  if (!rgb) return color;
  const target = amt >= 0 ? 255 : 0;
  const t = Math.abs(amt);
  return `#${toHex(rgb[0] + (target - rgb[0]) * t)}${toHex(rgb[1] + (target - rgb[1]) * t)}${toHex(rgb[2] + (target - rgb[2]) * t)}`;
}

// --- shape primitives (world coords, snapped to the art-pixel grid) ---

export function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  const x0 = snap(x);
  const y0 = snap(y);
  ctx.fillStyle = color;
  ctx.fillRect(x0, y0, Math.max(PX, snap(x + w) - x0), Math.max(PX, snap(y + h) - y0));
}

/** Filled pixel ellipse (scanline rasterized). */
export function ell(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, color: string): void {
  ctx.fillStyle = color;
  const cxb = Math.round(cx / PX);
  const cyb = Math.round(cy / PX);
  const rxb = Math.max(0.5, rx / PX);
  const ryb = Math.max(0.5, ry / PX);
  const rows = Math.floor(ryb);
  for (let j = -rows; j <= rows; j++) {
    const t = j / ryb;
    const hw = Math.round(rxb * Math.sqrt(Math.max(0, 1 - t * t)));
    ctx.fillRect((cxb - hw) * PX, (cyb + j) * PX, (2 * hw + 1) * PX, PX);
  }
}

export function disc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ell(ctx, cx, cy, r, r, color);
}

/** Disc with a 1-art-pixel outline. */
export function outlinedDisc(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, outline: string): void {
  disc(ctx, cx, cy, r + PX, outline);
  disc(ctx, cx, cy, r, fill);
}

/** Rect with outline, plus a light top/left edge and dark bottom/right edge. */
export function bevelBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  outline = shade(fill, -0.6),
): void {
  rect(ctx, x, y, w, h, outline);
  rect(ctx, x + PX, y + PX, w - 2 * PX, h - 2 * PX, fill);
  rect(ctx, x + PX, y + PX, w - 2 * PX, PX, shade(fill, 0.22));
  rect(ctx, x + PX, y + PX, PX, h - 2 * PX, shade(fill, 0.12));
  rect(ctx, x + PX, y + h - 2 * PX, w - 2 * PX, PX, shade(fill, -0.22));
  rect(ctx, x + w - 2 * PX, y + PX, PX, h - 2 * PX, shade(fill, -0.14));
}

export function shadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, alpha = 0.32): void {
  ctx.globalAlpha = alpha;
  ell(ctx, cx, cy, rx, ry, "#05070a");
  ctx.globalAlpha = 1;
}

/** Banded (stepped) glow — pixel-art friendly alternative to a gradient. */
export function glow(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, alpha: number): void {
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = alpha;
    const k = 1 - i * 0.28;
    ell(ctx, cx, cy, r * k, r * k * 0.82, color);
  }
  ctx.globalAlpha = 1;
}

// --- text ---

const OUTLINE_DIRS: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

/** Pixel-font text with a hard 1px outline. Centered on x by default. */
export function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color = "#f0e8d8",
  align: CanvasTextAlign = "center",
  outline = "#0b0e12",
): void {
  ctx.font = `8px ${PIXEL_FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  const tx = Math.round(x);
  const ty = Math.round(y);
  ctx.fillStyle = outline;
  for (const [dx, dy] of OUTLINE_DIRS) ctx.fillText(text, tx + dx, ty + dy);
  ctx.fillStyle = color;
  ctx.fillText(text, tx, ty);
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  ctx.font = `8px ${PIXEL_FONT}`;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Hard-edged dialogue box: dark outline, light border, parchment fill. */
export function dialogBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill = "#f0e4c8", border = "#8a6a3a"): void {
  // Each layer is a "notched" rect (corner pixels left out) so the corners are
  // clipped without erasing whatever is drawn behind the box.
  const notched = (ix: number, iy: number, iw: number, ih: number, color: string) => {
    rect(ctx, ix + PX, iy, iw - 2 * PX, ih, color);
    rect(ctx, ix, iy + PX, iw, ih - 2 * PX, color);
  };
  notched(x, y, w, h, "#120d0a");
  notched(x + PX, y + PX, w - 2 * PX, h - 2 * PX, border);
  notched(x + 2 * PX, y + 2 * PX, w - 4 * PX, h - 4 * PX, fill);
}

// --- baked sprites ---

const spriteCache = new Map<string, HTMLCanvasElement>();

/** Look up an already-baked sprite without constructing its rows. */
export function cachedSprite(key: string): HTMLCanvasElement | undefined {
  return spriteCache.get(key);
}

/** Bake ASCII art rows into a 1px-per-char canvas. Missing palette keys are transparent. */
export function bakeSprite(key: string, rows: string[], palette: Record<string, string>): HTMLCanvasElement {
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const w = Math.max(...rows.map((r) => r.length));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = rows.length;
  const g = canvas.getContext("2d")!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = palette[row[x]!];
      if (col) {
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }
    }
  });
  spriteCache.set(key, canvas);
  return canvas;
}

/** Draw a baked sprite 1:1 on the art-pixel grid, anchored bottom-center at (cx, feetY). */
export function blitFeet(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, cx: number, feetY: number): void {
  ctx.drawImage(
    sprite,
    snap(cx - (sprite.width * PX) / 2),
    snap(feetY - sprite.height * PX),
    sprite.width * PX,
    sprite.height * PX,
  );
}