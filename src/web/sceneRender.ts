import type { SceneLayout, SceneProp, SceneHotspot, SceneExit } from "./clientApi";
import type { Vec } from "./sceneEngine";

/**
 * Canvas rendering for playfields. Everything draws in world coordinates;
 * the caller applies the camera translate before calling drawScene.
 */

export type RenderSprite = {
  userId: string;
  x: number;
  y: number;
  username: string;
  isMine: boolean;
  moving: boolean;
};

export type DrawState = {
  time: number;
  discoveredClues: Set<string>;
  nearHotspot: SceneHotspot | null;
  sprites: RenderSprite[];
  dm?: { x: number; y: number; name: string; snark?: string } | null;
};

const FLOOR_DEFAULT = "#2a2f28";
const WALL_DEFAULT = "#1a1f1c";

export function drawScene(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  state: DrawState,
): void {
  const { width, height } = layout.size;
  ctx.fillStyle = "#10141a";
  ctx.fillRect(0, 0, width, height);

  drawFloor(ctx, layout);
  for (const wall of layout.walls) drawWall(ctx, wall);
  for (const exit of layout.exits) drawExit(ctx, exit, state.time);

  // Floor-level decor first (rugs etc.), then everything else y-sorted.
  const floorProps = layout.props.filter((p) => p.solid === false);
  const standingProps = layout.props.filter((p) => p.solid !== false);
  for (const p of floorProps) drawProp(ctx, p, state.time);

  type DrawItem = { y: number; draw: () => void };
  const items: DrawItem[] = [];
  for (const p of standingProps) {
    items.push({ y: p.y, draw: () => drawProp(ctx, p, state.time) });
  }
  for (const h of layout.hotspots) {
    if (h.kind === "npc") {
      items.push({ y: h.y, draw: () => drawNpc(ctx, h, state.time) });
    }
  }
  for (const s of state.sprites) {
    items.push({ y: s.y, draw: () => drawSprite(ctx, s) });
  }
  if (state.dm) {
    items.push({ y: state.dm.y, draw: () => drawDm(ctx, state.dm!) });
  }
  items.sort((a, b) => a.y - b.y);
  for (const item of items) item.draw();

  // Hotspot markers + prompts on top of everything standing.
  for (const h of layout.hotspots) {
    if (h.kind !== "npc") drawHotspotMarker(ctx, h, state);
  }
  if (state.nearHotspot?.prompt) {
    drawPrompt(ctx, state.nearHotspot, state.nearHotspot.prompt);
  }
  if (state.dm?.snark) {
    drawSpeechBubble(ctx, state.dm.x + 40, state.dm.y - 96, state.dm.snark);
  }
}

function drawFloor(ctx: CanvasRenderingContext2D, layout: SceneLayout): void {
  const { width, height } = layout.size;
  ctx.fillStyle = layout.floor.color ?? FLOOR_DEFAULT;
  ctx.fillRect(0, 0, width, height);

  const pattern = layout.floor.pattern ?? "none";
  ctx.lineWidth = 1;
  if (pattern === "planks") {
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    for (let y = 28; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (pattern === "stones" || pattern === "tiles") {
    const size = pattern === "stones" ? 64 : 48;
    ctx.strokeStyle = "rgba(0,0,0,0.2)";
    for (let x = 0; x <= width; x += size) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += size) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (pattern === "grass") {
    ctx.fillStyle = "rgba(120,160,90,0.12)";
    for (let i = 0; i < 240; i++) {
      const gx = (i * 137.5) % width;
      const gy = (i * 89.3) % height;
      ctx.fillRect(gx, gy, 3, 6);
    }
  } else if (pattern === "sand") {
    ctx.fillStyle = "rgba(230,210,160,0.07)";
    for (let i = 0; i < 320; i++) {
      const sx = (i * 173.1) % width;
      const sy = (i * 97.7) % height;
      ctx.fillRect(sx, sy, 2, 2);
    }
  }
}

function drawWall(ctx: CanvasRenderingContext2D, wall: { x: number; y: number; w: number; h: number; color?: string }): void {
  ctx.fillStyle = wall.color ?? WALL_DEFAULT;
  ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
  ctx.strokeStyle = "rgba(196,163,90,0.18)";
  ctx.strokeRect(wall.x + 0.5, wall.y + 0.5, wall.w - 1, wall.h - 1);
}

function drawExit(ctx: CanvasRenderingContext2D, exit: SceneExit, time: number): void {
  const pulse = 0.55 + Math.sin(time / 400) * 0.25;
  ctx.fillStyle = `rgba(196,163,90,${0.16 * pulse + 0.1})`;
  ctx.fillRect(exit.x, exit.y, exit.w, exit.h);
  ctx.strokeStyle = `rgba(196,163,90,${pulse})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(exit.x + 1, exit.y + 1, exit.w - 2, exit.h - 2);
  ctx.fillStyle = "#e8d8a8";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`→ ${exit.label}`, exit.x + exit.w / 2, exit.y + exit.h / 2 + 4);
}

function drawProp(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  switch (p.kind) {
    case "rug":
      drawRug(ctx, p);
      return;
    case "table":
      drawTable(ctx, p);
      return;
    case "bar":
      drawBar(ctx, p);
      return;
    case "fireplace":
      drawFireplace(ctx, p, time);
      return;
    case "shelf":
      drawShelf(ctx, p);
      return;
    case "crate":
      drawCrate(ctx, p);
      return;
    case "barrel":
      drawBarrel(ctx, p);
      return;
    case "stall":
      drawStall(ctx, p);
      return;
    case "tree":
      drawTree(ctx, p);
      return;
    case "fountain":
      drawFountain(ctx, p, time);
      return;
    case "lamp":
      drawLamp(ctx, p, time);
      return;
    default:
      drawGenericRect(ctx, p);
  }
}

function drawRug(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 200;
  const h = p.h ?? 120;
  ctx.fillStyle = p.color ?? "#4a2a2a";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.strokeStyle = "rgba(196,163,90,0.45)";
  ctx.lineWidth = 3;
  ctx.strokeRect(p.x - w / 2 + 8, p.y - h / 2 + 8, w - 16, h - 16);
  ctx.strokeStyle = "rgba(196,163,90,0.25)";
  ctx.lineWidth = 1;
  ctx.strokeRect(p.x - w / 2 + 18, p.y - h / 2 + 18, w - 36, h - 36);
}

function drawTable(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const r = p.r ?? 34;
  ctx.fillStyle = "#3a2e24";
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(196,163,90,0.3)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#e8d8a8";
  ctx.fillRect(p.x - 2, p.y - 3, 4, 6);
}

function drawBar(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 240;
  const h = p.h ?? 34;
  ctx.fillStyle = "#4a3a2a";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.fillStyle = "#5a4836";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, 6);
  ctx.strokeStyle = "rgba(196,163,90,0.4)";
  ctx.lineWidth = 2;
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
  const bottles = Math.max(2, Math.floor(w / 60));
  for (let i = 0; i < bottles; i++) {
    const bx = p.x - w / 2 + 24 + i * ((w - 48) / Math.max(1, bottles - 1));
    ctx.fillStyle = ["#3a6a5a", "#6a4a3a", "#3a5a7a", "#6a3a5a"][i % 4];
    ctx.fillRect(bx, p.y - h / 2 - 14, 8, 14);
  }
}

function drawFireplace(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const w = p.w ?? 110;
  const h = p.h ?? 40;
  ctx.fillStyle = "#2c241c";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.strokeStyle = "rgba(196,163,90,0.3)";
  ctx.lineWidth = 2;
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
  const flicker = 0.7 + Math.sin(time / 120) * 0.3;
  ctx.fillStyle = `rgba(255, 140, 50, ${flicker})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, w * 0.28, h * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 220, 100, ${flicker * 0.9})`;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, w * 0.15, h * 0.18, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawShelf(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 160;
  const h = p.h ?? 30;
  ctx.fillStyle = "#3a2e24";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.strokeStyle = "rgba(196,163,90,0.3)";
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
  // book spines
  const colors = ["#6a3a3a", "#3a5a6a", "#5a6a3a", "#6a5a3a"];
  for (let i = 0; i < Math.floor(w / 14); i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(p.x - w / 2 + 4 + i * 14, p.y - h / 2 + 4, 10, h - 8);
  }
}

function drawCrate(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 48;
  const h = p.h ?? 48;
  ctx.fillStyle = "#4a3a26";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.beginPath();
  ctx.moveTo(p.x - w / 2, p.y - h / 2);
  ctx.lineTo(p.x + w / 2, p.y + h / 2);
  ctx.moveTo(p.x + w / 2, p.y - h / 2);
  ctx.lineTo(p.x - w / 2, p.y + h / 2);
  ctx.stroke();
}

function drawBarrel(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const r = p.r ?? 20;
  ctx.fillStyle = "#5a4630";
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.6, 0, Math.PI * 2);
  ctx.stroke();
}

function drawStall(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 180;
  const h = p.h ?? 100;
  ctx.fillStyle = "#3a3226";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  // striped awning along the top edge
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#7a4a3a" : "#d8c8a8";
    ctx.fillRect(p.x - w / 2 + (i * w) / stripes, p.y - h / 2 - 10, w / stripes, 14);
  }
  ctx.strokeStyle = "rgba(196,163,90,0.3)";
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
}

function drawTree(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const r = p.r ?? 40;
  ctx.fillStyle = "#4a3a26";
  ctx.fillRect(p.x - 5, p.y, 10, r * 0.6);
  ctx.fillStyle = "#3a5a34";
  ctx.beginPath();
  ctx.arc(p.x, p.y - r * 0.2, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(120,170,100,0.35)";
  ctx.beginPath();
  ctx.arc(p.x - r * 0.3, p.y - r * 0.45, r * 0.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawFountain(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const r = p.r ?? 60;
  ctx.fillStyle = "#4a5258";
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(232,239,230,0.3)";
  ctx.lineWidth = 3;
  ctx.stroke();
  const shimmer = 0.5 + Math.sin(time / 300) * 0.2;
  ctx.fillStyle = `rgba(110,160,190,${shimmer})`;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.66, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(190,220,235,${shimmer * 0.8})`;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.2 + Math.sin(time / 200) * 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawLamp(ctx: CanvasRenderingContext2D, p: SceneProp, time: number): void {
  const glow = 0.5 + Math.sin(time / 500 + p.x) * 0.15;
  const grad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 60);
  grad.addColorStop(0, `rgba(255,220,140,${0.35 * glow})`);
  grad.addColorStop(1, "rgba(255,220,140,0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2c2c24";
  ctx.fillRect(p.x - 2, p.y - 4, 4, 14);
  ctx.fillStyle = `rgba(255,225,150,${0.8 + glow * 0.2})`;
  ctx.beginPath();
  ctx.arc(p.x, p.y - 8, 5, 0, Math.PI * 2);
  ctx.fill();
}

function drawGenericRect(ctx: CanvasRenderingContext2D, p: SceneProp): void {
  const w = p.w ?? 40;
  const h = p.h ?? 40;
  ctx.fillStyle = p.color ?? "#3a4438";
  ctx.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  ctx.strokeStyle = "rgba(0,0,0,0.3)";
  ctx.strokeRect(p.x - w / 2, p.y - h / 2, w, h);
}

function drawNpc(ctx: CanvasRenderingContext2D, h: SceneHotspot, time: number): void {
  const bob = Math.sin(time / 600 + h.x) * 1.5;
  const x = h.x;
  const y = h.y + bob;
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x, h.y + 10, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // body
  ctx.fillStyle = "#7a5a8a";
  ctx.beginPath();
  ctx.roundRect(x - 12, y - 14, 24, 22, 8);
  ctx.fill();
  // head
  ctx.fillStyle = "#e8d8c0";
  ctx.beginPath();
  ctx.arc(x, y - 24, 11, 0, Math.PI * 2);
  ctx.fill();
  // eyes
  ctx.fillStyle = "#1a1f1c";
  ctx.beginPath();
  ctx.arc(x - 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.arc(x + 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.fill();
  // name
  ctx.fillStyle = "#d8c8e8";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(h.label, x, y - 44);
}

function drawHotspotMarker(
  ctx: CanvasRenderingContext2D,
  h: SceneHotspot,
  state: DrawState,
): void {
  const isClue = h.kind === "clue";
  const found = isClue && h.refId != null && state.discoveredClues.has(h.refId);
  const isSign = h.kind === "sign";
  if (found) {
    // collected clue: dim check mark
    ctx.strokeStyle = "rgba(150,190,150,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(h.x - 6, h.y);
    ctx.lineTo(h.x - 2, h.y + 5);
    ctx.lineTo(h.x + 6, h.y - 5);
    ctx.stroke();
    return;
  }
  if (isSign) {
    ctx.fillStyle = "#5a4a34";
    ctx.fillRect(h.x - 2, h.y - 4, 4, 14);
    ctx.fillStyle = "#8a7a5a";
    ctx.fillRect(h.x - 12, h.y - 16, 24, 14);
    ctx.strokeStyle = "rgba(0,0,0,0.4)";
    ctx.strokeRect(h.x - 12, h.y - 16, 24, 14);
    return;
  }
  // clue: pulsing golden diamond
  const pulse = 0.6 + Math.sin(state.time / 300 + h.x * 0.1) * 0.4;
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = `rgba(232,200,110,${0.5 + pulse * 0.5})`;
  const s = 6 + pulse * 2;
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.restore();
  ctx.strokeStyle = `rgba(232,200,110,${pulse * 0.5})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(h.x, h.y, 14 + pulse * 4, 0, Math.PI * 2);
  ctx.stroke();
}

function drawPrompt(ctx: CanvasRenderingContext2D, h: SceneHotspot, prompt: string): void {
  ctx.font = "12px sans-serif";
  const text = prompt;
  const w = Math.min(260, ctx.measureText(text).width + 20);
  const x = h.x - w / 2;
  const y = h.y - 70;
  ctx.fillStyle = "rgba(20,24,22,0.92)";
  ctx.beginPath();
  ctx.roundRect(x, y, w, 26, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(196,163,90,0.5)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#e8efe6";
  ctx.textAlign = "center";
  ctx.fillText(text, x + w / 2, y + 17);
}

function drawSprite(ctx: CanvasRenderingContext2D, s: RenderSprite): void {
  const bob = s.moving ? Math.sin(Date.now() / 90) * 1.5 : 0;
  const x = s.x;
  const y = s.y + bob;
  const color = s.isMine ? "#c4a35a" : "#6ba87a";
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x, s.y + 10, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x - 12, y - 14, 24, 22, 8);
  ctx.fill();
  ctx.fillStyle = "#e8d8c0";
  ctx.beginPath();
  ctx.arc(x, y - 24, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y - 32, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1f1c";
  ctx.beginPath();
  ctx.arc(x - 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.arc(x + 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f0e8d8";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(s.username, x, y - 44);
}

function drawDm(ctx: CanvasRenderingContext2D, dm: { x: number; y: number; name: string }): void {
  const x = dm.x;
  const y = dm.y;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6a4a7a";
  ctx.beginPath();
  ctx.roundRect(x - 12, y - 14, 24, 22, 8);
  ctx.fill();
  ctx.fillStyle = "#e8d8c0";
  ctx.beginPath();
  ctx.arc(x, y - 24, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6a4a7a";
  ctx.beginPath();
  ctx.ellipse(x, y - 32, 13, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1f1c";
  ctx.beginPath();
  ctx.arc(x - 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.arc(x + 4, y - 25, 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#e8efe6";
  ctx.font = "bold 12px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(dm.name, x, y - 44);
}

function drawSpeechBubble(ctx: CanvasRenderingContext2D, bx: number, by: number, text: string): void {
  const maxWidth = 200;
  ctx.font = "12px sans-serif";
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  if (lines.length === 0) return;

  const bubbleW = Math.min(maxWidth + 20, 230);
  const bubbleH = lines.length * 16 + 16;
  ctx.fillStyle = "#f0e8d8";
  ctx.beginPath();
  ctx.roundRect(bx, by, bubbleW, bubbleH, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.2)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#f0e8d8";
  ctx.beginPath();
  ctx.moveTo(bx + 8, by + bubbleH - 2);
  ctx.lineTo(bx + 2, by + bubbleH + 8);
  ctx.lineTo(bx + 22, by + bubbleH - 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#1a1f1c";
  ctx.font = "12px sans-serif";
  ctx.textAlign = "left";
  lines.forEach((l, i) => {
    ctx.fillText(l, bx + 10, by + 14 + i * 16);
  });
}

/** Click hit-testing helpers, exported for the component. */
export function hitSprite(sprites: RenderSprite[], x: number, y: number, radius = 24): RenderSprite | null {
  for (const s of sprites) {
    if (Math.hypot(s.x - x, s.y - y) < radius) return s;
  }
  return null;
}

export function inRect(x: number, y: number, r: { x: number; y: number; w: number; h: number }): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export type { Vec };