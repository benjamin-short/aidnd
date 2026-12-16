import type { SceneHotspot } from "./clientApi";
import { disc, ell, glow, hash, label, outlinedDisc, rect, shadow } from "./pixel";
import type { Facing } from "./pixelChars";

type Context = CanvasRenderingContext2D;
export type Performer = SceneHotspot & { facing?: Facing; moving?: boolean };

/** Directional NPC view: reach in px and half-angle of the cone in radians. */
export const NPC_VISION = { range: 150, halfAngle: 0.87 };

/** A shared clock keeps the dancers and the parcel handoff together for all visitors. */
export function festivalPosition(h: SceneHotspot, now = Date.now()): Performer {
  if (h.kind !== "npc") return h;
  const seconds = now / 1000;
  const id = h.refId;
  let dx = 0,
    dy = 0,
    velocity = 0;
  if (id === "nella" || id === "finch") {
    const beat = seconds * 0.72 + (id === "nella" ? 0 : Math.PI);
    dx = 136 * Math.cos(beat);
    dy = 122 * Math.sin(beat) + 4 * Math.sin(seconds * 9);
    velocity = -Math.sin(beat);
  } else if (id === "clan-broker" || id === "clan-runner") {
    const side = id === "clan-broker" ? 1 : -1;
    const approach = Math.min(1, 1.2 - Math.cos(seconds * 0.6));
    dx = side * approach * 27;
    dy = (1 - approach) * 32;
    velocity = side * (approach === 1 ? 0 : Math.sin(seconds * 0.6));
  } else {
    const phase = seconds * 0.85 + h.x;
    const range = id === "clan-watch" ? 44 : id === "brann" ? 12 : 62;
    dx = Math.sin(phase) * range;
    dy = Math.cos(phase * 2) * 13;
    velocity = Math.cos(phase);
  }
  return {
    ...h,
    x: h.x + dx,
    y: h.y + dy,
    moving: Math.abs(velocity) > 0.18,
    facing: velocity > 0.35 ? 1 : velocity < -0.35 ? -1 : 0,
  };
}

export function performanceArt(ctx: Context, h: Performer, now: number) {
  const { x, y, refId: id } = h;
  const beat = now / 1000;
  if (id === "pippa") {
    for (let i = 0; i < 3; i++) {
      const t = (beat * 0.95 + i / 3) % 1;
      const px = x + 48 * t - 24,
        py = y - 25 - 70 * 4 * t * (1 - t);
      outlinedDisc(ctx, px, py, 5, ["#f2b445", "#f18078", "#7ddfcc"][i]!, "#361932");
      rect(ctx, px - 2, py - 3, 2, 2, "#fff6ca");
    }
  } else if (id === "brann" || id === "lark") {
    if (id === "brann") {
      rect(ctx, x - 13, y - 22, 26, 14, "#a44c32");
      rect(ctx, x - 13, y - 12, 26, 3, "#daac53");
      ell(ctx, x, y - 22, 14, 5, "#f3d6a3");
    } else {
      ell(ctx, x + 7, y - 26, 11, 6, "#d4863f");
      rect(ctx, x + 10, y - 28, 18, 4, "#703524");
      rect(ctx, x + 13, y - 42 + Math.sin(beat * 9) * 6, 2, 26, "#f6d7a8");
    }
    for (let i = 0; i < 2; i++) {
      const t = (beat * 0.65 + i * 0.5) % 1,
        px = x + 26 + Math.sin(t * 8) * 7,
        py = y - 32 - t * 59;
      disc(ctx, px, py, 3, "#ffeea5");
      rect(ctx, px + 2, py - 10, 2, 10, "#ffeea5");
      rect(ctx, px + 4, py - 10, 5, 3, "#ffeea5");
    }
  } else if (id === "nella" || id === "finch") {
    for (let i = 0; i < 10; i++)
      rect(
        ctx,
        x - 22 - i * 3,
        y - 17 + Math.sin(i * 0.5 + beat * 8) * 6,
        4,
        4,
        id === "nella" ? "#f18483" : "#73e0d1",
      );
  } else if (id === "petal") {
    rect(ctx, x + 18, y - 70, 2, 60, "#916e48");
    ell(ctx, x + 17, y - 66 + Math.sin(beat * 3) * 4, 11, 7, "#fb9265");
    rect(ctx, x + 21, y - 68 + Math.sin(beat * 3) * 4, 3, 3, "#372745");
  } else if (id === "clan-broker" && x >= 1266) {
    const t = Math.min(1, Math.max(0, (1.2 - Math.cos(beat * 0.6) - 1) * 0.92));
    const packet = x + 44 - t * 32;
    rect(ctx, packet - 7, y - 24, 14, 10, "#c6b59b");
    rect(ctx, packet - 1, y - 24, 3, 10, "#933b52");
    disc(ctx, x + 12 + t * 32, y - 10, 5, "#8c5936");
    rect(ctx, x + 9 + t * 32, y - 16, 6, 3, "#f8c369");
  }
}

export function lanternwake(ctx: Context, now: number) {
  shadow(ctx, 380, 600, 40, 9);
  for (const x of [358, 380, 402]) {
    rect(ctx, x - 3, 578, 6, 22, x === 380 ? "#f8ca54" : "#975035");
    ell(ctx, x, 590, 11, 5, "#f7c965");
    ell(ctx, x, 590, 8, 3, "#654032");
  }
  label(ctx, "Ring toss", 380, 556, "#ffdc87");
  const colors = ["#ff9674", "#ffda74", "#74d8c8", "#dc89cf"];
  for (const y of [405, 843]) {
    for (let i = 0; i <= 520; i += 4) {
      const py = y + Math.sin((i / 520) * Math.PI) * 32;
      rect(ctx, 540 + i, py, 4, 2, "#392833");
      if (i % 52) continue;
      const x = 540 + i + Math.sin(now / 600 + i) * 3,
        c = colors[(i / 52) % 4]!;
      glow(ctx, x, py + 12, 36, c, 0.09);
      rect(ctx, x - 6, py, 12, 22, "#462632");
      ell(ctx, x, py + 11, 9, 9, c);
      rect(ctx, x - 3, py + 5, 4, 10, "#fff1bb");
      rect(ctx, x, py + 22, 2, 6, c);
    }
  }
  for (let i = 0; i < 164; i++) {
    const x = 240 + hash(i, 1) * 1100 + Math.sin(now / 1200 + i) * 12;
    const y = 185 + ((hash(i, 3) * 750 + now * 0.021) % 700);
    rect(ctx, x, y, 4, 2, colors[i % 4]!);
  }
  // The space behind the silk awning falls outside the lantern light.
  for (let i = 0; i < 5; i++) ell(ctx, 1320, 139, 280 - 28 * i, 135 - i * 15, "#14102324");
  label(ctx, "LANTERNWAKE", 800, 812, "#ffdc87");
}

export function cellarMarker(ctx: Context, h: SceneHotspot, flags: Set<string>, elapsed: number) {
  const { x, y, id } = h;
  const used = flags.has(`cellar:${id}`);
  if (id.startsWith("arrow-")) {
    const c = used ? "#514952" : "#a45151";
    disc(ctx, x, y, 46, "#201e29");
    disc(ctx, x, y, 42, "#41333d");
    for (let i = 0; i < 8; i++)
      rect(ctx, x + Math.cos((i * Math.PI) / 4) * 37, y + Math.sin((i * Math.PI) / 4) * 37, 5, 5, c);
    for (let i = -2; i <= 2; i++) rect(ctx, x - Math.abs(i) * 4, y + i * 4, 6, 4, c);
    if (elapsed < 800)
      for (let i = -1; i <= 1; i++) {
        const ax = x - 108 + elapsed * 0.32 - i * 10;
        rect(ctx, ax, y + i * 23, 28, 3, "#edbc6b");
        rect(ctx, ax + 26, y + i * 23 - 2, 6, 7, "#ebe7ff");
      }
  } else if (id === "vault-chest") {
    shadow(ctx, x, y + 10, 32, 8);
    rect(ctx, x - 28, y - 30, 56, 42, "#1b121e");
    rect(ctx, x - 25, y - 26, 50, 35, "#914125");
    for (const dx of [-20, 16]) rect(ctx, x + dx, y - 26, 5, 35, "#daa650");
    rect(ctx, x - 26, y - 16, 52, used ? 14 : 4, used ? "#1c1422" : "#ffc55e");
    if (!used) rect(ctx, x - 5, y - 16, 10, 11, "#ffe885");
    if (elapsed < 1800)
      for (let i = 0; i < 18; i++) {
        disc(
          ctx,
          x + Math.sin(i * 5) * elapsed * 0.038,
          y - 14 - elapsed * (0.02 + hash(i, 4) * 0.04),
          5 + (i % 9),
          "#a7ed5888",
        );
      }
    label(ctx, used ? "Empty" : "Brass chest", x, y - 48, "#ffda85");
  } else {
    const color = ({ rain: "#81ceff", barley: "#ffe393", flame: "#f58c54" } as Record<string, string>)[id] ?? "#edddbc";
    if (used) glow(ctx, x, y, 54, color, 0.18);
    outlinedDisc(ctx, x, y, 24, used ? color : "#524757", "#17141c");
    const ink = used ? "#221c30" : color;
    if (id === "rain") {
      disc(ctx, x, y + 4, 8, ink);
      for (let i = 0; i < 6; i++) rect(ctx, x - i, y - 12 + i * 2, 2 + i * 2, 2, ink);
    }
    if (id === "flame") {
      disc(ctx, x, y + 4, 10, ink);
      rect(ctx, x - 4, y - 14, 6, 16, ink);
      rect(ctx, x + 4, y - 8, 4, 10, ink);
    }
    if (id === "barley") {
      rect(ctx, x, y - 12, 2, 26, ink);
      for (let i = 0; i < 3; i++) for (const dx of [-7, 3]) rect(ctx, x + dx, y - 10 + 6 * i, 6, 4, ink);
    }
    if (id === "recipe") for (let i = -1; i <= 1; i++) rect(ctx, x - 10, y + i * 6, 20, 2, ink);
    label(ctx, h.label, x, y - 40, color);
  }
}
