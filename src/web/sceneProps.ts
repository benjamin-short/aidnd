import type { SceneProp } from "./clientApi";
import { PX, bevelBox, disc, ell, glow, hash, outlinedDisc, rect, shade, shadow } from "./pixel";

const RECT_KINDS = new Set(["rect", "bar", "shelf", "stall", "fireplace", "crate", "crate-stack", "ledge"]);

/** y used for depth sorting — the bottom of the prop's footprint. */
export function sortY(p: SceneProp): number {
  if (RECT_KINDS.has(p.kind)) return p.y + (p.h ?? 40) / 2;
  if (p.kind === "tree") return p.y + (p.r ?? 40) * 0.6;
  return p.y + (p.r ?? 20);
}

export function drawProp(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  if (p.id === "brew-gate" || p.id === "guard-gate") {
    const { x, y } = p;
    rect(ctx, x - 20, y - 70, 40, 140, "#171522");
    for (let i = -66; i <= 66; i += 12) {
      rect(ctx, x - 20, y + i, 40, 6, "#554759");
      rect(ctx, x - 20, y + i, 40, 2, "#92808a");
    }
    for (const dx of [-16, 10]) rect(ctx, x + dx, y - 70, 6, 140, "#806047");
    outlinedDisc(ctx, x, y, 13, "#d6a356", "#281b2a");
    disc(ctx, x, y - 3, 4, "#261626");
    rect(ctx, x - 2, y, 4, 7, "#261626");
    return;
  }
  if (p.kind === "rect" && p.id.startsWith("pier-")) return pier(ctx,p,time);
  switch (p.kind) {
    case "rug":
      return; // baked into terrain
    case "table":
      return table(ctx, p, time);
    case "bar":
      return bar(ctx, p);
    case "fireplace":
      motes(ctx,p.x,p.y-12,time,"#ffa04a",10);
      return fireplace(ctx, p, time);
    case "shelf":
      return shelf(ctx, p);
    case "crate":
      return crate(ctx, p);
    case "crate-stack":
      return crateStack(ctx, p);
    case "ledge":
      return ledge(ctx, p);
    case "barrel":
      return barrel(ctx, p);
    case "stall":
      bunting(ctx,p,time);
      return stall(ctx, p);
    case "tree":
      return tree(ctx, p);
    case "fountain":
      return fountain(ctx, p, time);
    case "lamp":
      motes(ctx,p.x,p.y-20,time,"#ffe284",5);
      return lamp(ctx, p, time);
    case "circle":
    case "ellipse":
      return outlinedDisc(ctx, p.x, p.y, p.r ?? 20, p.color ?? "#3a4438", "#12161a");
    default:
      return planksBox(ctx, p);
  }
}

function motes(ctx: CanvasRenderingContext2D, x: number, y: number, time: number, color: string, count: number) {
  for (let i = 0; i < count; i++) {
    const phase = (time / 2400 + hash(i, x)) % 1;
    const dx = (hash(x, i, 7) - 0.5) * 40 + Math.sin(time / 550 + i) * 6;
    if (phase < 0.86) rect(ctx, x + dx, y - phase * 48, 2, phase < 0.3 ? 4 : 2, color);
  }
}

function bunting(ctx: CanvasRenderingContext2D, p: SceneProp, time: number) {
  const w = p.w ?? 190,
    x = p.x - w / 2,
    y = p.y - (p.h ?? 110) / 2 - 30;
  const colors = ["#df754c", "#eec265", "#66b5a5", "#c17bb1"];
  for (let i = 0; i <= w; i += 2) {
    const drop = Math.sin((i / w) * Math.PI) * 12;
    rect(ctx, x + i, y + drop, 2, 2, "#997654");
    if (i % 22 !== 10) continue;
    const color = colors[Math.floor(i / 22) % 4]!;
    for (let j = 0; j < 6; j++)
      rect(
        ctx,
        x + i - 6 + j + Math.sin(time / 410 + i) * j * 0.65,
        y + drop + j * 2 + 2,
        12 - j * 2,
        2,
        j === 0 ? shade(color, 0.3) : color,
      );
  }
  for (const end of [x, x + w]) rect(ctx, end, y - 4, 4, 38, "#604328");
}

function pier(ctx: CanvasRenderingContext2D, p: SceneProp, time: number) {
  const w = p.w ?? 260,
    h = p.h ?? 60,
    x = p.x - w / 2,
    y = p.y - h / 2;
  rect(ctx, x, y, w, h, "#173946");
  for (let i = 0; i < 40; i++) {
    const phase = time / 760 + i * 2;
    const px = x + 12 + hash(i, p.x) * (w - 40) + Math.sin(phase) * 6;
    const py = y + hash(i, p.y) * h + Math.sin(phase * 0.7) * 2;
    rect(ctx, px, py, 6 + hash(i, 3) * 12, 2, Math.sin(phase) > 0.65 ? "#78b7b5" : "#295968");
  }
  for (let i = 0; i < w - 10; i += 14) {
    const top = y + 10 + Math.floor(hash(i, 7) * 3) * 2;
    rect(ctx, x + i, top, 14, h - 22, "#271d20");
    rect(ctx, x + i, top, 12, h - 26, shade("#836046", hash(i, p.x) * 0.27 - 0.12));
    rect(ctx, x + i, top, 12, 2, "#c49564");
    rect(ctx, x + i + 4, top + 6, 2, 14, "#6d4b37");
    rect(ctx, x + i + 8, top + h - 32, 2, 2, "#312731");
  }
  for (const dx of [10, w / 2, w - 12]) {
    rect(ctx, x + dx - 6, y - 4, 12, 26, "#392829");
    rect(ctx, x + dx - 4, y - 4, 4, 26, "#805535");
    outlinedDisc(ctx, x + dx, y - 4, 7, "#b58b57", "#302027");
    for (let i = 0; i < 3; i++) rect(ctx, x + dx - 8, y + 6 + i * 4, 16, 2, "#cbac72");
  }
}

function table(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const r = p.r ?? 34;
  const ry = r * 0.8;
  shadow(ctx, p.x + 3 * PX, p.y + ry + 2 * PX, r * 1.05, ry * 0.7);
  ell(ctx, p.x, p.y + 3 * PX, r + PX, ry + PX, "#140e0a"); // edge/outline
  ell(ctx, p.x, p.y + 2 * PX, r, ry, "#4a3322"); // thickness
  ell(ctx, p.x, p.y, r, ry, "#7a5836"); // top
  ell(ctx, p.x - PX, p.y - PX, r - 3 * PX, ry - 3 * PX, "#8c6840"); // sheen
  // plates + tankards, deterministic per table
  const a = hash(p.x, p.y, 21);
  rect(ctx, p.x - r * 0.55, p.y + ry * 0.1, 8, 4, "#d8d4c8");
  rect(ctx, p.x + r * 0.25, p.y - ry * 0.35, 8, 4, "#d8d4c8");
  const mx = p.x + (a > 0.5 ? r * 0.45 : -r * 0.5);
  rect(ctx, mx, p.y - ry * 0.55, 6, 8, "#c89a3a");
  rect(ctx, mx, p.y - ry * 0.55, 6, 2, "#f0e0b0");
  rect(ctx, mx + 6, p.y - ry * 0.55 + 2, 2, 4, "#c89a3a");
  // candle
  rect(ctx, p.x - 2, p.y - 6, 4, 8, "#eee0b8");
  const flame = Math.floor(time / 110 + p.x) % 3;
  rect(ctx, p.x - 2, p.y - 10 - (flame === 0 ? 2 : 0), 4, 4, "#ffb23a");
  rect(ctx, p.x - 2, p.y - 8, 2, 2, "#fff0a0");
}

function bar(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 240;
  const h = p.h ?? 40;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  shadow(ctx, p.x + 2 * PX, y + h + PX, w / 2, 6);
  rect(ctx, x, y, w, h, "#1a110b");
  const topH = Math.round(h * 0.5);
  rect(ctx, x + PX, y + PX, w - 2 * PX, topH, "#86623c"); // counter top
  rect(ctx, x + PX, y + PX, w - 2 * PX, PX, "#a67c4c");
  rect(ctx, x + PX, y + topH, w - 2 * PX, PX, "#5a3e24");
  const frontY = y + PX + topH + PX;
  rect(ctx, x + PX, frontY, w - 2 * PX, h - topH - 3 * PX, "#4e3624"); // front
  for (let px = x + 12; px < x + w - 8; px += 24) rect(ctx, px, frontY, PX, h - topH - 3 * PX, "#33231a");
  rect(ctx, x + PX, y + h - 3 * PX, w - 2 * PX, PX, "#c4a35a"); // brass rail
  // bottles + mugs on the counter
  const colors = ["#3f9a7a", "#9a5a3a", "#3f6aa8", "#9a3f6a", "#c4a03a"];
  const count = Math.max(3, Math.floor(w / 46));
  for (let i = 0; i < count; i++) {
    const bx = x + 18 + i * ((w - 40) / Math.max(1, count - 1));
    const c = colors[i % colors.length]!;
    rect(ctx, bx, y - 12, 6, 14, c);
    rect(ctx, bx + 2, y - 18, 2, 6, shade(c, -0.2));
    rect(ctx, bx, y - 12, 2, 10, shade(c, 0.3));
  }
  rect(ctx, x + w - 36, y + 2, 8, 8, "#c89a3a");
  rect(ctx, x + w - 36, y + 2, 8, 2, "#f0e0b0");
}

function fireplace(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const w = p.w ?? 110;
  const h = p.h ?? 60;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  glow(ctx, p.x, p.y + h * 0.35, w * 0.85, "#ff8a30", 0.05);
  bevelBox(ctx, x, y, w, h, "#6a6068");
  // brick lines
  for (let by = y + 8; by < y + h - 4; by += 8) {
    rect(ctx, x + PX, by, w - 2 * PX, PX, "#4a4249");
    const off = Math.floor((by - y) / 8) % 2 === 0 ? 0 : 10;
    for (let bx = x + 10 + off; bx < x + w - 6; bx += 20) rect(ctx, bx, by, PX, 8, "#4a4249");
  }
  rect(ctx, x - PX, y - PX, w + 2 * PX, 8, "#8a8088"); // mantel
  rect(ctx, x - PX, y + 5, w + 2 * PX, PX, "#3a343a");
  // firebox
  const fw = Math.round(w * 0.6);
  const fh = Math.round(h * 0.6);
  const fx = p.x - fw / 2;
  const fy = y + h - fh - 4;
  rect(ctx, fx, fy, fw, fh, "#0e0a0a");
  rect(ctx, fx + 4, fy + fh - 6, fw - 8, 6, "#5a3a22"); // logs
  rect(ctx, fx + 8, fy + fh - 10, fw - 24, 4, "#6a4628");
  const cols = Math.floor((fw - 12) / 8);
  for (let i = 0; i < cols; i++) {
    const fl = 8 + (Math.sin(time / 110 + i * 1.9) + 1) * 6 + (i % 2) * 4;
    const cx = fx + 8 + i * 8;
    rect(ctx, cx, fy + fh - 8 - fl, 8, fl, "#e8602a");
    rect(ctx, cx + 2, fy + fh - 8 - fl * 0.7, 4, fl * 0.7, "#ffb23a");
    rect(ctx, cx + 2, fy + fh - 8 - fl * 0.35, 4, fl * 0.35, "#fff0a0");
  }
}

function shelf(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 160;
  const h = p.h ?? 40;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  bevelBox(ctx, x, y, w, h, "#54402c");
  const innerH = h - 6 * PX;
  const colors = ["#8a3a3a", "#3a6a8a", "#6a8a3a", "#8a6a3a", "#6a3a8a", "#3a8a7a"];
  const mid = y + h / 2;
  rect(ctx, x + PX, mid, w - 2 * PX, PX, "#33241a"); // divider plank
  for (let row = 0; row < 2; row++) {
    const baseY = row === 0 ? mid - PX : y + h - 3 * PX;
    let bx = x + 6;
    let i = 0;
    while (bx < x + w - 10) {
      const bw = 4 + Math.floor(hash(bx, row, 22) * 2) * 2;
      const bh = innerH / 2 - 2 + Math.floor(hash(bx, row, 23) * 3) * 2 - 2;
      const c = colors[Math.floor(hash(bx, row, 24) * colors.length)]!;
      rect(ctx, bx, baseY - bh, bw, bh, c);
      rect(ctx, bx, baseY - bh, PX, bh, shade(c, 0.25));
      bx += bw + (i++ % 5 === 4 ? 6 : 0);
    }
  }
}

function crate(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 48;
  const h = p.h ?? 48;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  shadow(ctx, p.x + 2 * PX, y + h, w * 0.55, 5);
  bevelBox(ctx, x, y, w, h, "#7a5a34");
  for (let py = y + 10; py < y + h - 4; py += 10) rect(ctx, x + PX, py, w - 2 * PX, PX, "#4e381e");
  const brace = "#5a4024";
  for (let i = 0; i < Math.min(w, h) - 8; i += PX) {
    rect(ctx, x + 4 + i, y + 4 + i * (h - 8) / Math.max(1, w - 8), PX, PX, brace);
  }
  for (const [nx, ny] of [[x + 4, y + 4], [x + w - 6, y + 4], [x + 4, y + h - 6], [x + w - 6, y + h - 6]] as [number, number][]) {
    rect(ctx, nx, ny, PX, PX, "#d8c89a");
  }
}

/** A climbable stack of crates — taller than a single crate, so it reads as furniture you can mount. */
function crateStack(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 64;
  const h = p.h ?? 56;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  shadow(ctx, p.x + 3 * PX, y + h, w * 0.6, 6);
  // bottom crate
  bevelBox(ctx, x, y + h / 2, w, h / 2, "#7a5a34");
  for (let py = y + h / 2 + 8; py < y + h - 4; py += 10) rect(ctx, x + PX, py, w - 2 * PX, PX, "#4e381e");
  // top crate, offset slightly for a stacked look
  const tx = x + 6, tw = w - 14, th = h / 2 - 6;
  bevelBox(ctx, tx, y, tw, th, "#8a6a3a");
  for (let py = y + 8; py < y + th - 3; py += 8) rect(ctx, tx + PX, py, tw - 2 * PX, PX, "#55401f");
  // iron straps
  for (const sx of [x + 8, x + w - 12]) rect(ctx, sx, y + h / 2, 4, h / 2, "#2e2418");
  rect(ctx, tx + 6, y, 4, th, "#2e2418");
  rect(ctx, tx + tw - 10, y, 4, th, "#2e2418");
  // highlight the top so it reads as walkable
  rect(ctx, tx + 2, y + 2, tw - 4, 3, "#c8a060");
}

/** A climbable stone ledge — a long low shelf of rock. */
function ledge(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 120;
  const h = p.h ?? 26;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  shadow(ctx, p.x + 2 * PX, y + h, w * 0.55, 4);
  bevelBox(ctx, x, y, w, h, "#5a5a63");
  rect(ctx, x + PX, y + PX, w - 2 * PX, PX, "#7d7d88");
  rect(ctx, x + PX, y + h - PX, w - 2 * PX, PX, "#3f3f46");
  // strata lines
  for (const t of [0.35, 0.7]) rect(ctx, x + 4, Math.round(y + h * t), w - 8, 2, "#4a4a52");
  // moss in the cracks
  for (let i = 0; i < Math.floor(w / 26); i++) {
    const mx = x + 8 + ((i * 37) % Math.max(1, w - 16));
    rect(ctx, mx, y + h - 6, 6, 3, "#4a6a3a");
  }
}

function barrel(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const r = p.r ?? 20;
  const bodyH = r * 1.5;
  shadow(ctx, p.x + 2 * PX, p.y + r * 0.9, r * 1.1, r * 0.4);
  // body (slightly bulged)
  rect(ctx, p.x - r - PX, p.y - bodyH * 0.2, 2 * r + 2 * PX, bodyH, "#140e0a");
  rect(ctx, p.x - r, p.y - bodyH * 0.2, 2 * r, bodyH, "#6a4a2e");
  rect(ctx, p.x - r, p.y - bodyH * 0.2, r * 0.5, bodyH, "#82603c");
  rect(ctx, p.x + r * 0.55, p.y - bodyH * 0.2, r * 0.45, bodyH, "#52381f");
  rect(ctx, p.x - r, p.y - bodyH * 0.2 + bodyH * 0.22, 2 * r, PX * 2, "#2e2a30"); // hoops
  rect(ctx, p.x - r, p.y - bodyH * 0.2 + bodyH * 0.7, 2 * r, PX * 2, "#2e2a30");
  // lid
  ell(ctx, p.x, p.y - bodyH * 0.2, r + PX, r * 0.55 + PX, "#140e0a");
  ell(ctx, p.x, p.y - bodyH * 0.2, r, r * 0.55, "#8c6a40");
  ell(ctx, p.x, p.y - bodyH * 0.2, r * 0.6, r * 0.3, "#6a4a2e");
}

function stall(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 180;
  const h = p.h ?? 100;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  shadow(ctx, p.x + 3 * PX, y + h, w * 0.52, 7);
  bevelBox(ctx, x, y + 12, w, h - 12, "#4a4034"); // cloth-draped body
  for (let px = x + 10; px < x + w - 6; px += 14) rect(ctx, px, y + 18, PX, h - 28, "#3a3228"); // folds
  // counter
  rect(ctx, x - 2 * PX, y + h - 28, w + 4 * PX, 10, "#8a6a40");
  rect(ctx, x - 2 * PX, y + h - 28, w + 4 * PX, PX, "#b08a58");
  rect(ctx, x - 2 * PX, y + h - 20, w + 4 * PX, PX, "#4e381e");
  // goods
  const goods = ["#c43a3a", "#e8c050", "#4a9a4a", "#d8a070", "#a04a9a"];
  for (let gx = x + 6; gx < x + w - 10; gx += 12) {
    const c = goods[Math.floor(hash(gx, p.y, 25) * goods.length)]!;
    rect(ctx, gx, y + h - 36 + (Math.floor(hash(gx, 1, 26) * 2) * PX), 8, 8, c);
    rect(ctx, gx, y + h - 36, PX, PX, shade(c, 0.4));
  }
  // striped awning with scalloped edge
  const stripe = 10;
  const n = Math.ceil((w + 8) / stripe);
  for (let i = 0; i < n; i++) {
    const c = i % 2 === 0 ? "#b04a3a" : "#e8dcc0";
    const sx = x - 4 + i * stripe;
    rect(ctx, sx, y - 4, stripe, 14, c);
    rect(ctx, sx, y + 10, stripe, 4, c);
    rect(ctx, sx, y - 4, stripe, PX, shade(c, 0.25));
  }
  rect(ctx, x - 4, y - 6, w + 8, PX, "#120d0a");
}

function tree(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const r = p.r ?? 40;
  shadow(ctx, p.x + 3 * PX, p.y + r * 0.62, r * 0.95, r * 0.3);
  rect(ctx, p.x - 6, p.y - 2, 12, r * 0.75, "#140e0a");
  rect(ctx, p.x - 4, p.y - 2, 8, r * 0.75, "#6a4a2a");
  rect(ctx, p.x + 1, p.y - 2, 3, r * 0.75, "#4a321c");
  const cy = p.y - r * 0.35;
  outlinedDisc(ctx, p.x, cy, r, "#2c5a2e", "#0e1c10");
  disc(ctx, p.x + r * 0.3, cy + r * 0.3, r * 0.55, "#24482a");
  disc(ctx, p.x - r * 0.18, cy - r * 0.2, r * 0.62, "#3c7a3c");
  disc(ctx, p.x - r * 0.32, cy - r * 0.36, r * 0.34, "#5aa24c");
  for (const [dx, dy] of [[0.35, -0.2], [-0.1, 0.35], [0.05, -0.55]] as [number, number][]) {
    rect(ctx, p.x + r * dx, cy + r * dy, 4, 4, "#2c5a2e"); // leaf clumps
  }
}

function fountain(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const r = p.r ?? 60;
  shadow(ctx, p.x + 3 * PX, p.y + r * 0.85, r * 1.05, r * 0.35);
  outlinedDisc(ctx, p.x, p.y, r, "#8a929a", "#1a1e24"); // rim
  disc(ctx, p.x, p.y, r - 2 * PX, "#6a727a");
  disc(ctx, p.x, p.y + PX, r - 4 * PX, "#2f6a98"); // water
  disc(ctx, p.x, p.y + PX, r - 7 * PX, "#3a7aa8");
  // ripples
  for (let k = 0; k < 3; k++) {
    const phase = (time / 1400 + k / 3) % 1;
    const rr = (r - 8 * PX) * phase;
    if (rr > PX) {
      ctx.globalAlpha = (1 - phase) * 0.55;
      ell(ctx, p.x, p.y + PX, rr, rr, "#9ad0ee");
      ctx.globalAlpha = 1;
      ell(ctx, p.x, p.y + PX, Math.max(0, rr - PX), Math.max(0, rr - PX), "#3a7aa8");
    }
  }
  // spout
  outlinedDisc(ctx, p.x, p.y - PX, 9, "#9aa2aa", "#1a1e24");
  const jet = 16 + Math.sin(time / 180) * 3;
  rect(ctx, p.x - PX, p.y - jet - 4, 4, jet, "#a8dcf4");
  for (let i = 0; i < 6; i++) {
    const t = (time / 700 + i / 6) % 1;
    const ang = (i / 6) * Math.PI * 2;
    const dx = Math.cos(ang) * t * 26;
    rect(ctx, p.x + dx, p.y - jet - 4 + t * t * (jet + 8) + Math.sin(ang) * 3, PX, PX, "#cfeefa");
  }
}

function lamp(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const flick = 0.045 + Math.sin(time / 260 + p.x) * 0.012;
  glow(ctx, p.x, p.y - 8, 70, "#ffd27a", flick);
  shadow(ctx, p.x + PX, p.y + 8, 6, 3);
  rect(ctx, p.x - 2, p.y - 2, 4, 14, "#1a1a20"); // post
  rect(ctx, p.x - 6, p.y - 16, 12, 14, "#1a1a20"); // lantern frame
  rect(ctx, p.x - 4, p.y - 14, 8, 10, "#ffd27a");
  rect(ctx, p.x - 2, p.y - 12, 4, 6, "#fff4c0");
  rect(ctx, p.x - 6, p.y - 18, 12, 4, "#2a2a32");
}

function planksBox(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 40;
  const h = p.h ?? 40;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  const base = p.color ?? "#4a3a2a";
  shadow(ctx, p.x + 2 * PX, y + h + PX, w / 2, 4);
  bevelBox(ctx, x, y, w, h, base);
  for (let py = y + 8; py < y + h - 4; py += 8) rect(ctx, x + PX, py, w - 2 * PX, PX, shade(base, -0.35));
  for (let py = y + 2 * PX; py < y + h - 4; py += 8) {
    for (let px = x + 10 + Math.floor(hash(py, 3, 27) * 20); px < x + w - 6; px += 36) rect(ctx, px, py, PX, 8, shade(base, -0.35));
  }
}
