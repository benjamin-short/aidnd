import type { SceneLayout, SceneProp, SceneHotspot, SceneHotspotKind, SceneExit, SceneWall, NpcOption, ClueOption, MonsterOption, SceneSummary } from "./types";

export type Selection =
  | { kind: "prop"; id: string }
  | { kind: "hotspot"; id: string }
  | { kind: "exit"; id: string }
  | { kind: "wall"; index: number }
  | { kind: "spawn" }
  | { kind: "dm" }
  | null;

export type Tool =
  | "select"
  | "prop"
  | "hotspot"
  | "exit"
  | "wall"
  | "spawn"
  | "dm";

export type EditState = {
  scene: SceneLayout;
  scenes: SceneSummary[];
  npcs: NpcOption[];
  clues: ClueOption[];
  monsters: MonsterOption[];
  selected: Selection;
  tool: Tool;
  propKind: string;
  hotspotKind: SceneHotspotKind;
  dirty: boolean;
  error: string | null;
  errors: string[];
  saving: boolean;
  savedAt: number | null;
  preview: boolean;
};

export function makeState(scene: SceneLayout): EditState {
  return {
    scene,
    scenes: [],
    npcs: [],
    clues: [],
    monsters: [],
    selected: null,
    tool: "select",
    propKind: "rect",
    hotspotKind: "npc",
    dirty: false,
    error: null,
    errors: [],
    saving: false,
    savedAt: null,
    preview: false,
  };
}

export const PROP_KINDS = [
  "rect", "circle", "ellipse", "table", "rug", "fireplace", "bar", "shelf",
  "crate", "barrel", "stall", "tree", "fountain", "lamp",
];

export const DEFAULT_PROP: Record<string, { w?: number; h?: number; r?: number; color: string }> = {
  rect: { w: 120, h: 60, color: "#4a3a2a" },
  circle: { r: 40, color: "#5a4a3a" },
  ellipse: { r: 60, color: "#5a4a3a" },
  table: { r: 44, color: "#6a5138" },
  rug: { w: 240, h: 140, color: "#6b2f3a" },
  fireplace: { w: 170, h: 70, color: "#4a4038" },
  bar: { w: 360, h: 60, color: "#6a5138" },
  shelf: { w: 220, h: 40, color: "#5a4630" },
  crate: { w: 56, h: 56, color: "#6a5138" },
  barrel: { r: 22, color: "#6a5138" },
  stall: { w: 180, h: 60, color: "#5a4630" },
  tree: { r: 30, color: "#3a5a3a" },
  fountain: { r: 70, color: "#3a4a5a" },
  lamp: { r: 10, color: "#8a6a3a" },
};

export const FLOOR_COLORS = ["#2a2f28", "#3a352a", "#333a33", "#2b2a3a", "#1d2b33", "#3a2a24"];
export const FLOOR_PATTERNS = ["planks", "stones", "tiles", "grass", "sand", "none"];

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 7)}`;
}

export function newProp(kind: string, x: number, y: number): SceneProp {
  const def = DEFAULT_PROP[kind] ?? DEFAULT_PROP.rect!;
  const prop: SceneProp = { id: uid("prop"), kind: kind as SceneProp["kind"], x, y, color: def.color, solid: kind !== "rug" };
  if (def.w != null) prop.w = def.w;
  if (def.h != null) prop.h = def.h;
  if (def.r != null) prop.r = def.r;
  if (kind === "rug") prop.solid = false;
  return prop;
}

export function newHotspot(kind: SceneHotspotKind, x: number, y: number, npcs: NpcOption[], clues: ClueOption[], monsters: MonsterOption[]): SceneHotspot {
  const label = kind === "npc" ? "New NPC" : kind === "clue" ? "New clue" : kind === "monster" ? "New monster" : "Sign";
  return {
    id: uid("hotspot"),
    kind,
    x,
    y,
    radius: 56,
    label,
    prompt: kind === "sign" ? "A sign." : kind === "monster" ? "It hasn't noticed you yet." : undefined,
    refId: kind === "npc" ? npcs[0]?.id : kind === "clue" ? clues[0]?.id : kind === "monster" ? monsters[0]?.id : undefined,
  };
}

export function newExit(x: number, y: number): SceneExit {
  return { id: uid("exit"), to: "market-square", x, y, w: 128, h: 30, label: "Market Square" };
}

export function newWall(x: number, y: number, w: number, h: number): SceneWall {
  return { x, y, w, h, color: "#2a2f28" };
}

export function sceneSignature(s: SceneLayout): string {
  return JSON.stringify(s);
}

/** Client-side validation mirroring the server's — shown live under the canvas. */
export function validateScene(s: SceneLayout, scenes: string[]): string[] {
  const errors: string[] = [];
  if (!s.name?.trim()) errors.push("Scene needs a name");
  if (s.size.width < 64 || s.size.height < 64) errors.push("Scene is too small");
  if (!s.spawn) errors.push("Scene needs a spawn point");
  for (const hot of s.hotspots) {
    if (hot.kind === "npc" && !hot.refId) errors.push(`NPC hotspot "${hot.label}" needs an NPC`);
    if (hot.kind === "clue" && !hot.refId) errors.push(`Clue hotspot "${hot.label}" needs a clue`);
    if (hot.kind === "monster" && !hot.refId) errors.push(`Monster hotspot "${hot.label}" needs a monster`);
  }
  for (const exit of s.exits) {
    if (!exit.to) errors.push(`Exit "${exit.label}" needs a target scene`);
    else if (scenes.length && !scenes.includes(exit.to)) errors.push(`Exit "${exit.label}" targets unknown scene "${exit.to}"`);
  }
  return errors;
}
