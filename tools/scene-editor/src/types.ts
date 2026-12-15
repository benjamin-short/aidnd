/**
 * Types shared between the editor's frontend and the dev server.
 * Mirrors the shape stored in data/scenes/<id>.json (see src/server/sceneLayout.ts).
 */

export type FloorPattern = "planks" | "stones" | "tiles" | "grass" | "sand" | "none";

export type SceneFloor = { color?: string; pattern?: FloorPattern };

export type ScenePropKind =
  | "rect" | "circle" | "ellipse" | "table" | "rug" | "fireplace" | "bar" | "shelf"
  | "crate" | "barrel" | "stall" | "tree" | "fountain" | "lamp";

export type SceneProp = {
  id: string;
  kind: ScenePropKind;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  color?: string;
  solid?: boolean;
  label?: string;
};

export type SceneHotspotKind = "npc" | "clue" | "sign" | "monster";

export type SceneHotspot = {
  id: string;
  kind: SceneHotspotKind;
  refId?: string;
  x: number;
  y: number;
  radius?: number;
  label: string;
  prompt?: string;
};

export type SceneExit = {
  id: string;
  to: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
};

export type SceneWall = {
  x: number;
  y: number;
  w: number;
  h: number;
  color?: string;
};

export type SceneLayout = {
  id: string;
  name: string;
  size: { width: number; height: number };
  viewport?: { width: number; height: number };
  spawn?: { x: number; y: number };
  dm?: { x: number; y: number };
  floor: SceneFloor;
  walls: SceneWall[];
  props: SceneProp[];
  hotspots: SceneHotspot[];
  exits: SceneExit[];
};

export type NpcOption = { id: string; name: string; type?: string; disposition?: string };
export type ClueOption = { id: string; name: string; description?: string };
export type MonsterOption = { id: string; name: string; hp?: number; ac?: number };
export type SceneSummary = {
  id: string;
  name: string;
  size: { width: number; height: number };
  hotspots: number;
  props: number;
  exits: number;
};

/** Ids the editor knows about — the server fetches them fresh each request. */
export type ScenesApi = {
  list(): Promise<SceneSummary[]>;
  get(id: string): Promise<SceneLayout>;
  save(layout: SceneLayout): Promise<SceneLayout>;
  create(id: string, name: string): Promise<SceneLayout>;
  npcs(): Promise<NpcOption[]>;
  clues(): Promise<ClueOption[]>;
  monsters(): Promise<MonsterOption[]>;
};

export function emptyScene(id: string, name: string): SceneLayout {
  return {
    id,
    name,
    size: { width: 1280, height: 800 },
    viewport: { width: 960, height: 624 },
    spawn: { x: 640, y: 400 },
    floor: { color: "#2a2f28", pattern: "planks" },
    walls: [],
    props: [],
    hotspots: [],
    exits: [],
  };
}
