import { cellarMarker, festivalPosition, lanternwake, NPC_VISION, performanceArt } from "./sceneEvents";
import type { Character, CombatEffect, SceneExit, SceneHotspot, SceneLayout } from "./clientApi";
import type { Vec } from "./sceneEngine";
import { PX, blitFeet, dialogBox, label, rect, shadow, snap, wrapText } from "./pixel";
import {
  dmStyle,
  heroStyle,
  characterSprite,
  monsterStyle,
  npcStyle,
  walkFrame,
  type CharStyle,
  type Facing,
} from "./pixelChars";
import { drawProp, sortY } from "./sceneProps";
import { getTerrain } from "./sceneTerrain";

/**
 * Pixel-art scene compositor. Everything draws in world coordinates (the
 * caller applies the camera translate) and snaps to the PX art-pixel grid.
 */

export type RenderSprite = {
  look?:Pick<Character,"name"|"race"|"appearance">;
  userId: string;
  x: number;
  y: number;
  username: string;
  isMine: boolean;
  moving: boolean;
  facing?: Facing;
};

export type DrawState = {
  actorId?:string;
  effects?:CombatEffect[];
  time: number;
  /** Visible world rect — used to blit only the visible terrain and clamp UI boxes. */
  view: { x: number; y: number; w: number; h: number };
  discoveredClues: Set<string>;
  /** Defeated monster spots ("sceneId:hotspotId") — those monsters are not drawn */
  slainSpots?: Set<string>;
  /**
   * Live fight: monsters drawn at their combat positions (they move between
   * slots). `hideHotspotId` suppresses the encounter's source hotspot so the
   * fight sprites replace it.
   */
  combatFight?: {
    monsters: { id: string; name: string; refId?: string; selected?: boolean; moving?: boolean; facing?: Facing; x: number; y: number }[];
    hideHotspotId?: string | null;
  } | null;
  cellar: Set<string>;
  fired: Map<string, number>;
  /** The NPC the local player is talking to — frozen, facing them */
  talkingNpc?: { id: string; x: number; y: number; facing: Facing; t: number } | null;
  hidden?: boolean;
  /** Oil and fire on the ground (combat surfaces) */
  surfaces?: { id: string; kind: "oil" | "fire"; x: number; y: number; r: number }[];
  /** Attack mode — draw the melee/spell range ring around the player */
  targeting?: boolean;
  /** Radius of the targeting ring in world px */
  targetRadius?: number;
  nearHotspot: SceneHotspot | null;
  sprites: RenderSprite[];
  /** Winx + whether the player is close enough to hear her speech bubble */
  dm?: { x: number; y: number; name: string; snark?: string; near?: boolean } | null;
};

export function drawScene(ctx: CanvasRenderingContext2D, layout: SceneLayout, state: DrawState): void {
  ctx.imageSmoothingEnabled = false;
  const { view, time } = state;
  const effects = state.effects ?? [];
  const cue = (id: string) => effects.filter((e) => e.actor === id).at(-1);
  const overlays: (() => void)[] = [];

  // backdrop outside the world (when the viewport exceeds it)
  ctx.fillStyle = "#0b0e12";
  ctx.fillRect(view.x, view.y, view.w, view.h);

  // baked terrain: blit just the visible slice at 1:1 art pixels
  const terrain = getTerrain(layout);
  const sx = Math.max(0, Math.floor(view.x / PX));
  const sy = Math.max(0, Math.floor(view.y / PX));
  const sw = Math.min(terrain.width - sx, Math.ceil(view.w / PX) + 1);
  const sh = Math.min(terrain.height - sy, Math.ceil(view.h / PX) + 1);
  if (sw > 0 && sh > 0) ctx.drawImage(terrain, sx, sy, sw, sh, sx * PX, sy * PX, sw * PX, sh * PX);

  for (const exit of layout.exits) drawExit(ctx, exit, layout, state);

  // floor-level decor first, then everything else depth-sorted by footprint bottom
  const floorProps = layout.props.filter((p) => p.solid === false && p.kind !== "rug");
  for (const p of floorProps) drawProp(ctx, p, time);

  const festival = layout.id === "market-square";
  const clock = Date.now();
  if (festival) lanternwake(ctx, clock);
  // NPC view cones are only revealed while the player is sneaking — normally
  // they would give away information the player character cannot perceive.
  if (state.hidden) {
    for (const h of layout.hotspots) {
      if (h.kind !== "npc" || h.refId === "dm") continue;
      const at = festival ? festivalPosition(h, clock) : h;
      const facing = h.facing ?? (at as { facing?: Facing }).facing ?? 0;
      const angle = facing === 1 ? 0 : facing === -1 ? Math.PI : facing === 2 ? -Math.PI / 2 : Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.arc(at.x, at.y, NPC_VISION.range, angle - NPC_VISION.halfAngle, angle + NPC_VISION.halfAngle);
      ctx.closePath();
      ctx.fillStyle = "rgba(232,192,80,0.13)";
      ctx.fill();
    }
  }
  if (layout.id === "kettle-cellar") {
    for (const h of layout.hotspots) if (h.kind === "sign") {
      cellarMarker(ctx, h, state.cellar, time - (state.fired.get(`cellar:${h.id}`) ?? -Infinity));
    }
  }
  // surfaces — oil slicks and fire, drawn on the floor
  for (const s of state.surfaces ?? []) {
    ctx.save();
    if (s.kind === "oil") {
      ctx.fillStyle = "rgba(24,20,16,0.55)";
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.r, s.r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(90,80,60,0.5)";
      ctx.beginPath();
      ctx.ellipse(s.x - s.r * 0.3, s.y - 4, s.r * 0.4, s.r * 0.2, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // fire — flickering flame blobs
      const flick = Math.sin(time / 90 + s.x) * 0.15 + 1;
      ctx.fillStyle = "rgba(255,140,40,0.35)";
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.r * flick, s.r * 0.62 * flick, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + time / 500;
        const fx = s.x + Math.cos(a) * s.r * 0.55;
        const fy = s.y + Math.sin(a) * s.r * 0.34;
        const h = 14 + Math.sin(time / 120 + i * 2.1) * 6;
        ctx.fillStyle = i % 2 ? "#ffb13d" : "#ff7a2a";
        ctx.beginPath();
        ctx.moveTo(fx - 5, fy);
        ctx.lineTo(fx, fy - h);
        ctx.lineTo(fx + 5, fy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = "#ffe9a8";
      ctx.beginPath();
      ctx.ellipse(s.x, s.y - 2, s.r * 0.3, s.r * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  type Item = { y: number; draw: () => void };
  const items: Item[] = [];
  for (const p of layout.props) {
    if (p.solid === false) continue;
    items.push({ y: sortY(p), draw: () => drawProp(ctx, p, time) });
  }
  for (const h of layout.hotspots) {
    if (h.kind === "monster" && state.slainSpots?.has(`${layout.id}:${h.id}`)) continue; // slain — gone
    if (h.kind === "npc") {
      // Mid-conversation the NPC holds still and faces the speaker.
      const frozen = state.talkingNpc && h.id === state.talkingNpc.id ? state.talkingNpc : null;
      const npc = frozen
        ? { ...h, x: frozen.x, y: frozen.y, moving: false, facing: frozen.facing }
        : festival
          ? festivalPosition(h, clock)
          : { ...h, moving: false, facing: undefined };
      items.push({
        y: npc.y + 10,
        draw: () => {
          drawCharacter(ctx, npc.x, npc.y, h.label, npcStyle(h.refId ?? h.label), !!npc.moving, time, "#d8c8e8", false, undefined, overlays, h.facing ?? npc.facing);
          if (festival) performanceArt(ctx, npc, frozen ? frozen.t : clock);
        },
      });
    } else if (h.kind === "monster") {
      if (state.combatFight?.hideHotspotId === h.id) continue; // the fight draws it instead
      // hostile sprites get a red name label
      items.push({
        y: h.y + 10,
        draw: () => drawCharacter(ctx, h.x, h.y, h.label, monsterStyle(h.refId ?? h.label), false, time, "#e89090", false, undefined, undefined, h.facing),
      });
    }
  }
  for (const m of state.combatFight?.monsters ?? []) {
    // live fight monsters, at their current positions
    items.push({
      y: m.y + 10,
      draw: () => {
        if (m.selected) {
          ctx.save();
          ctx.strokeStyle = "#f4d878";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(m.x, m.y, 18, 7, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        drawCharacter(
          ctx,
          m.x,
          m.y,
          m.name,
          monsterStyle(m.refId ?? m.name),
          !!m.moving,
          time,
          m.selected ? "#f4d878" : "#e89090",
          m.id === state.actorId,
          cue(m.id),
          overlays,
          m.facing,
        );
      },
    });
  }
  for (const s of state.sprites) {
    items.push({
      y: s.y + 10,
      draw: () =>
        drawCharacter(
          ctx,
          s.x,
          s.y,
          s.username,
          heroStyle(s.look ?? { race: "Human", name: s.username }),
          s.moving,
          time,
          s.isMine ? "#f4e4a8" : "#cfeed8",
          s.userId === state.actorId,
          cue(s.userId),
          overlays,
          s.facing,
        ),
    });
  }
  if (state.dm) {
    const dm = state.dm;
    items.push({ y: dm.y + 10, draw: () => drawCharacter(ctx, dm.x, dm.y, dm.name, dmStyle(), false, time, "#d8b8f0") });
  }
  items.sort((a, b) => a.y - b.y);
  for (const item of items) item.draw();
  for (const draw of overlays) draw();

  // markers and UI above everything (npcs and monsters draw as characters)
  for (const h of layout.hotspots) {
    if (layout.id !== "kettle-cellar" && h.kind !== "npc" && h.kind !== "monster") drawHotspotMarker(ctx, h, state);
  }
  const mine = state.sprites.find((s) => s.isMine);
  if (state.targeting && mine) {
    const r = state.targetRadius ?? 60;
    const pulse = 1 + Math.sin(time / 220) * 0.07;
    ctx.save();
    ctx.strokeStyle = "#ffd98a";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -(time / 40) % 11;
    ctx.beginPath();
    ctx.ellipse(mine.x, mine.y + 8, r * pulse, r * 0.55 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  for (const exit of layout.exits) drawExitLabel(ctx, exit, layout, mine);
  if (state.nearHotspot?.prompt) drawPrompt(ctx, state.nearHotspot, state);
  // only while the DM is actually on screen AND in close proximity (otherwise the bubble floats at the view edge)
  const dmVisible =
    state.dm != null &&
    state.dm.x > view.x - 40 &&
    state.dm.x < view.x + view.w + 40 &&
    state.dm.y > view.y - 20 &&
    state.dm.y < view.y + view.h + 40 &&
    state.dm.near !== false;
  if (state.dm?.snark && dmVisible) drawBubble(ctx, state.dm.x + 24, state.dm.y - 26, state.dm.snark, state.view);
}

// --- characters ---

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  name: string,
  style: CharStyle,
  moving: boolean,
  time: number,
  nameColor: string,
  active = false,
  effect?: CombatEffect,
  overlays?: (() => void)[],
  facing: Facing = 0,
): void {
  const frame = walkFrame(moving, time, style.spriteId);
  const bob = moving && frame === "idle" ? PX : 0;
  const t = effect ? Math.min(1, effect.age / 650) : 0;
  const pulse = Math.sin(t * Math.PI);
  const flex = effect?.kind === "second-wind" && pulse > 0.25;
  if (effect) {
    if (effect.kind === "dodge") x -= pulse * 12;
    if (effect.kind === "dash" || effect.kind === "disengage") y -= pulse * 8;
    if (effect.kind === "sword" || effect.kind === "dagger")
      x += Math.sign((effect.target?.x ?? x + 1) - x) * pulse * 6;
    overlays?.push(() => drawEffect(ctx, x, y - 12, effect, t));
  }
  const sprite = characterSprite(style, frame, active, flex, facing);
  const feetY = snap(y + 10);
  const cx = snap(x);
  shadow(ctx, cx, feetY, 13, 4);
  // contact shadow keeps feet planted on the floor
  blitFeet(ctx, sprite, cx, feetY - bob);
  label(ctx, name, cx, feetY - sprite.height * PX - 6 - bob, nameColor);
}

// --- exits ---

type Edge = "top" | "bottom" | "left" | "right";

function exitEdge(e: SceneExit, layout: SceneLayout): Edge {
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

function drawExit(ctx: CanvasRenderingContext2D, e: SceneExit, layout: SceneLayout, state: DrawState): void {
  const { x, y, w, h } = e;
  const edge = exitEdge(e, layout);
  // dark threshold with a warm glow
  rect(ctx, x, y, w, h, "#07090c");
  const pulse = Math.floor(state.time / 220) % 2 === 0;
  ctx.globalAlpha = pulse ? 0.22 : 0.15;
  rect(ctx, x, y, w, h, "#e8c050");
  ctx.globalAlpha = 1;
  // marching dashes along the border
  const phase = Math.floor(state.time / 160) % 4;
  for (let i = 0; i < w; i += PX) {
    if ((i / PX + phase) % 4 < 2) {
      rect(ctx, x + i, y, PX, PX, "#e8c050");
      rect(ctx, x + i, y + h - PX, PX, PX, "#e8c050");
    }
  }
  for (let i = 0; i < h; i += PX) {
    if ((i / PX + phase) % 4 < 2) {
      rect(ctx, x, y + i, PX, PX, "#e8c050");
      rect(ctx, x + w - PX, y + i, PX, PX, "#e8c050");
    }
  }
  // pixel arrow pointing out of the map
  const cx = snap(x + w / 2);
  const cy = snap(y + h / 2);
  const dir: Record<Edge, [number, number]> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
  const [dx, dy] = dir[edge];
  for (let i = 0; i < 4; i++) {
    const back = (3 - i) * PX;
    const spread = i * PX;
    // tip sits farthest along the exit direction; the base is widest
    if (dx === 0) {
      rect(ctx, cx - spread, cy + dy * back, spread * 2 + PX, PX, "#f4d878");
    } else {
      rect(ctx, cx + dx * back, cy - spread, PX, spread * 2 + PX, "#f4d878");
    }
  }
}

function drawExitLabel(ctx: CanvasRenderingContext2D, e: SceneExit, layout: SceneLayout, mine: RenderSprite | undefined): void {
  if (mine && Math.hypot(mine.x - (e.x + e.w / 2), mine.y - (e.y + e.h / 2)) > 220) return;
  const edge = exitEdge(e, layout);
  const text = e.label;
  if (edge === "top") label(ctx, text, e.x + e.w / 2, e.y + e.h + 14, "#f4d878");
  else if (edge === "bottom") label(ctx, text, e.x + e.w / 2, e.y - 8, "#f4d878");
  else if (edge === "left") label(ctx, text, e.x + e.w + 8, e.y + e.h / 2 + 4, "#f4d878", "left");
  else label(ctx, text, e.x - 8, e.y + e.h / 2 + 4, "#f4d878", "right");
}

// --- hotspot markers ---

function drawHotspotMarker(ctx: CanvasRenderingContext2D, h: SceneHotspot, state: DrawState): void {
  const x = snap(h.x);
  const y = snap(h.y);
  const found = h.kind === "clue" && h.refId != null && state.discoveredClues.has(h.refId);

  if (found) {
    // collected: little green check
    const c = "#7ac88a";
    rect(ctx, x - 6, y, PX, PX, c);
    rect(ctx, x - 4, y + 2, PX, PX, c);
    rect(ctx, x - 2, y + 4, PX, PX, c);
    rect(ctx, x, y + 2, PX, PX, c);
    rect(ctx, x + 2, y, PX, PX, c);
    rect(ctx, x + 4, y - 2, PX, PX, c);
    rect(ctx, x + 6, y - 4, PX, PX, c);
    return;
  }

  if (h.kind === "sign") {
    shadow(ctx, x, y + 12, 8, 3);
    rect(ctx, x - 2, y - 2, 4, 16, "#3a2a1a");
    rect(ctx, x - 12, y - 18, 24, 16, "#120d0a");
    rect(ctx, x - 10, y - 16, 20, 12, "#a88a58");
    rect(ctx, x - 10, y - 16, 20, PX, "#c8aa78");
    rect(ctx, x - 6, y - 12, 12, PX, "#5a4020");
    rect(ctx, x - 6, y - 8, 8, PX, "#5a4020");
    return;
  }

  // clue: twinkling four-point star + bobbing
  const t = Math.floor(state.time / 260) % 4;
  const bob = t === 1 || t === 2 ? -PX : 0;
  const by = y + bob;
  const big = t % 2 === 0;
  rect(ctx, x - PX, by - PX, PX * 2, PX * 2, "#fff0a0");
  rect(ctx, x - PX, by - 3 * PX, PX * 2, PX * 2, "#e8c050");
  rect(ctx, x - PX, by + PX, PX * 2, PX * 2, "#e8c050");
  rect(ctx, x - 3 * PX, by - PX, PX * 2, PX * 2, "#e8c050");
  rect(ctx, x + PX, by - PX, PX * 2, PX * 2, "#e8c050");
  if (big) {
    rect(ctx, x - PX, by - 5 * PX, PX * 2, PX, "#b88a30");
    rect(ctx, x - PX, by + 4 * PX, PX * 2, PX, "#b88a30");
    rect(ctx, x - 5 * PX, by - PX, PX, PX * 2, "#b88a30");
    rect(ctx, x + 4 * PX, by - PX, PX, PX * 2, "#b88a30");
  }
}

// --- prompt + speech bubble ---

function clampX(x: number, w: number, view: DrawState["view"]): number {
  return Math.max(view.x + 4, Math.min(view.x + view.w - w - 4, x));
}

function drawPrompt(ctx: CanvasRenderingContext2D, h: SceneHotspot, state: DrawState): void {
  const maxW = 232;
  const lines = wrapText(ctx, h.prompt ?? "", maxW);
  const verb = h.kind === "clue" ? "inspect" : h.kind === "npc" ? "talk" : h.kind === "monster" ? "fight" : "read";
  const hint = `[E] ${verb}`;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width), 0);
  const w = snap(Math.max(widest, ctx.measureText(hint).width) + 24);
  const boxH = snap(lines.length * 12 + 12 + 14 + 8);
  const x = snap(clampX(h.x - w / 2, w, state.view));
  const y = snap(Math.max(state.view.y + 4, h.y - 84 - boxH + 28));
  dialogBox(ctx, x, y, w, boxH, "#241c16", "#8a6a3a");
  ctx.font = `8px "Press Start 2P", "Courier New", monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f0e4c8";
  lines.forEach((l, i) => ctx.fillText(l, x + 12, y + 20 + i * 12));
  ctx.fillStyle = "#e8c050";
  ctx.fillText(hint, x + 12, y + 20 + lines.length * 12 + 6);
}

function drawBubble(ctx: CanvasRenderingContext2D, bx: number, by: number, text: string, view: DrawState["view"]): void {
  const lines = wrapText(ctx, text, 190);
  if (lines.length === 0) return;
  const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const w = snap(widest + 24);
  const h = snap(lines.length * 12 + 16);
  const x = snap(clampX(bx, w, view));
  // keep clear of the location chip HUD in the top-left corner
  const y = snap(Math.max(view.y + 40, by - h));
  dialogBox(ctx, x, y, w, h);
  // tail
  rect(ctx, x + 10, y + h, 8, PX, "#120d0a");
  rect(ctx, x + 12, y + h + PX, 4, PX, "#120d0a");
  rect(ctx, x + 12, y + h - PX, 4, PX * 2, "#f0e4c8");
  ctx.font = `8px "Press Start 2P", "Courier New", monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#2a1c10";
  lines.forEach((l, i) => ctx.fillText(l, x + 12, y + 20 + i * 12 - 2));
}

// --- hit-testing helpers (used by ScenePlayfield) ---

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
/** A short, pixel-snapped flourish, drawn above the whole melee. */
function drawEffect(ctx: CanvasRenderingContext2D, x: number, y: number, e: CombatEffect, t: number) {
  ctx.save();
  ctx.globalAlpha = Math.min(1, (1 - t) * 5);
  const pulse = Math.sin(Math.PI * t);
  const dot = (dx: number, dy: number, color: string, w = 2, h = 2) =>
    rect(ctx, snap(x + dx), snap(y + dy), w, h, color);
  if (e.kind === "sword" || e.kind === "dagger") {
    const short = e.kind === "dagger";
    const direction = e.target ? Math.atan2(e.target.y - 12 - y, e.target.x - x) : 0;
    const sign = Math.cos(direction) < 0 ? -1 : 1;
    const reach = short ? 18 : 30;
    const angle = (u: number) => direction + sign * (Math.min(1, u * 1.6) * 2 - 1) * (short ? 0.68 : 1.15);
    const a = angle(t);
    const blade = (r: number, h: number, color: string, size = 2) =>
      dot(Math.cos(a) * r - Math.sin(a) * h, Math.sin(a) * r + Math.cos(a) * h, color, size, size);
    for (let i = 1; i < 15; i++) {
      const q = angle(Math.max(0, t - i * 0.012));
      dot(Math.cos(q) * (reach + 18), Math.sin(q) * (reach + 18), i < 5 ? "#ffecab" : "#f0ae6666", 4, 4);
    }
    for (let i = 10; i <= 18 + reach; i += 2) {
      blade(i, 0, "#251e32", 6);
      blade(i, 1, i < 18 ? "#915937" : "#8eabc9", 4);
      if (i >= 18) blade(i, 0, "#fff6dc");
    }
    for (let j = -5; j <= 6; j += 2) blade(18, j, "#f7bc51", 4);
    if (t > 0.3) {
      const tx = e.target?.x ?? x + 26,
        ty = (e.target?.y ?? y) - 14;
      if (e.amount)
        for (let i = 0; i < 8; i++)
          dot(tx - x + Math.cos(i * 0.785) * pulse * 16, ty - y + Math.sin(i * 0.785) * pulse * 16, "#fff5a6", 4, 4);
      label(ctx, e.amount ? `−${e.amount}` : "MISS", snap(tx), snap(ty - t * 24), e.amount ? "#ff9685" : "#fff5c7");
    }
  } else if (e.kind === "second-wind") {
    for (let i = 0; i < 6; i++) {
      const dx = Math.cos(i * 1.05) * 30,
        dy = 12 - ((i * 13 + t * 48) % 54);
      dot(dx - 3, dy, "#8aff97", 8, 2);
      dot(dx, dy - 3, "#c8ffbf", 2, 8);
    }
    label(ctx, `+${e.amount}`, snap(x), snap(y - 46 - t * 14), "#8aff97");
  } else {
    for (let i = 0; i < 5; i++)
      dot(-36 + pulse * 8, i * 6 - 12, e.kind === "dodge" ? "#a7deff" : "#ffe2a5", ((i % 3) + 2) * 4, 2);
  }
  ctx.restore();
}
