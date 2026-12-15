import { bakeSprite, cachedSprite, hash, shade } from "./pixel";

/**
 * Character sprites: 12 art-pixels wide, built from head / face / body / leg
 * pieces so one template yields many variants (palette + hat) and walk frames.
 *
 * Palette keys: o outline · s skin · e eye · h/H hat+hair (main/shade)
 *               t/T tunic (main/shade) · b boots · B beard
 */

export type HatKind = "cap" | "wizard" | "bare";

export type CharStyle = {
  hat: string;
  tunic: string;
  hatKind?: HatKind;
  beard?: boolean;
  skin?: string;
};

export type WalkFrame = "idle" | "a" | "b";

const rep = (c: string, n: number) => c.repeat(n);
const row = (...parts: string[]) => parts.join("");

const HATS: Record<HatKind, string[]> = {
  cap: [
    row("....", "oooo", "...."),
    row("...", "o", rep("h", 4), "o", "..."),
    row("..", "o", rep("h", 6), "o", ".."),
    row(".", "o", rep("H", 8), "o", "."),
  ],
  bare: [
    row("...", rep("o", 6), "..."),
    row("..", "o", rep("h", 6), "o", ".."),
    row(".", "o", rep("h", 8), "o", "."),
  ],
  wizard: [
    row(".....", "oo", "....."),
    row("....", "o", "hh", "o", "...."),
    row("...", "o", rep("h", 4), "o", "..."),
    row("...", "o", rep("h", 4), "o", "..."),
    row("..", "o", rep("h", 6), "o", ".."),
    row(".", "o", rep("H", 8), "o", "."),
    row("o", rep("H", 10), "o"),
  ],
};

const FACE = [
  row("..", "o", rep("s", 6), "o", ".."),
  row("..", "o", "s", "e", "ss", "e", "s", "o", ".."),
  row("..", "o", rep("s", 6), "o", ".."),
  row("...", rep("o", 6), "..."),
];

const FACE_BEARD = [
  row("..", "o", rep("s", 6), "o", ".."),
  row("..", "o", "s", "e", "ss", "e", "s", "o", ".."),
  row("..", "o", rep("B", 6), "o", ".."),
  row(".", "o", rep("B", 8), "o", "."),
];

const BODY = [
  row(".o", rep("t", 8), "o."),
  row(".oT", rep("t", 6), "To."),
  row(".oT", rep("t", 6), "To."),
  row(".oss", rep("t", 4), "sso."),
  row(".oo", rep("T", 6), "oo."),
];

const LEGS: Record<WalkFrame, string[]> = {
  idle: ["..obbo.obbo.", "..obbo.obbo.", "..oooo.oooo."],
  a: ["..obbo.obbo.", "..oooo.obbo.", "......oooo.."],
  b: ["..obbo.obbo.", "..obbo.oooo.", "..oooo......"],
};

export function characterSprite(style: CharStyle, frame: WalkFrame = "idle"): HTMLCanvasElement {
  const kind = style.hatKind ?? "cap";
  const key = `char|${kind}|${style.beard ? 1 : 0}|${style.hat}|${style.tunic}|${style.skin ?? ""}|${frame}`;
  const hit = cachedSprite(key); // hot path: called per character per frame
  if (hit) return hit;
  const rows = [...HATS[kind], ...(style.beard ? FACE_BEARD : FACE), ...BODY, ...LEGS[frame]];
  return bakeSprite(key, rows, {
    o: "#17121c",
    s: style.skin ?? "#e8c8a0",
    e: "#1a1620",
    h: style.hat,
    H: shade(style.hat, -0.3),
    t: style.tunic,
    T: shade(style.tunic, -0.3),
    b: "#3a2a22",
    B: "#d8d4cc",
  });
}

// --- styles ---

export const PLAYER_STYLE: CharStyle = { hat: "#d4b05a", tunic: "#b8863a" };
export const REMOTE_STYLE: CharStyle = { hat: "#6ba87a", tunic: "#3f7a58" };
export const DM_STYLE: CharStyle = { hat: "#7a5a9a", tunic: "#5a3a7a", hatKind: "wizard", beard: true };

const NPC_STYLES: CharStyle[] = [
  { hat: "#8a6a4a", tunic: "#7a8a9a", hatKind: "bare" }, // innkeeper-ish
  { hat: "#5a6a7a", tunic: "#6a5a4a" },
  { hat: "#3a3a46", tunic: "#4a3a5a", hatKind: "cap" }, // shadowy
  { hat: "#9a5a3a", tunic: "#5a7a6a", hatKind: "bare" },
  { hat: "#7a7a5a", tunic: "#8a4a4a" },
];

/** Stable per-name NPC look. */
export function npcStyle(name: string): CharStyle {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return NPC_STYLES[Math.floor(hash(h, 7) * NPC_STYLES.length)]!;
}

const MONSTER_STYLES: CharStyle[] = [
  { hat: "#5a2a2a", tunic: "#7a3a3a", hatKind: "bare" }, // goblin-ish
  { hat: "#3a2a4a", tunic: "#5a3a5a", hatKind: "cap" }, // shadowy
  { hat: "#4a3a20", tunic: "#6a4a2a", hatKind: "bare" }, // brute
];

/** Stable per-name monster look — hostile palettes, always bare or capped. */
export function monsterStyle(name: string): CharStyle {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return MONSTER_STYLES[Math.floor(hash(h, 11) * MONSTER_STYLES.length)]!;
}

/** Walk-cycle frame for a given clock. */
export function walkFrame(moving: boolean, time: number): WalkFrame {
  if (!moving) return "idle";
  return Math.floor(time / 140) % 2 === 0 ? "a" : "b";
}