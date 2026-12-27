import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";

export type WorldLocation = {
  id: string;
  name: string;
  type: string;
  hub?: boolean;
  x: number;
  y: number;
  /** Map-display footprint (fractions of the map width/height) */
  w?: number;
  h?: number;
  /** Draw this room stacked on another (e.g. a cellar under its tavern) */
  stackWith?: string;
  /** Floor level for stacked rooms (0 ground, -1 basement…) */
  level?: number;
  description: string;
  notes?: string;
  links: string[];
};

export type WorldScene = {
  id: string;
  /** Location this scene takes place in */
  location: string;
  name: string;
  type: string;
  description: string;
  /** What is important in this scene — injected into the DM context */
  importance: string;
  order: number;
};

export type WorldMap = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  description: string;
  hub: string | null;
  locations: WorldLocation[];
  scenes: WorldScene[];
};

export type WorldItem = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
  notes?: string;
};

export type WorldNpc = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  location: string;
  description: string;
  /** How the NPC is perceived (friendly/hostile/uncertain/etc.) */
  disposition?: string;
  /** Sense DC for sneak/steal attempts */
  passivePerception?: number;
  /** What the NPC carries — trade and steal targets */
  inventory?: string[];
  /** Items this NPC will accept in a trade */
  wants?: string[];
  /** Things this NPC knows — injected into the DM context */
  knows: string[];
  /** Things this NPC does NOT know — the DM must not leak these through the NPC */
  doesNotKnow: string[];
  notes?: string;
};

export type WorldData = {
  maps: WorldMap[];
  npcs: WorldNpc[];
  items: WorldItem[];
  rules: { name: string; content: string }[];
};

async function readJsonDir(dir: string): Promise<Record<string, unknown>[]> {
  try {
    const entries = await fs.readdir(dir);
    const out: Record<string, unknown>[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const raw = await fs.readFile(path.join(dir, entry), "utf8");
      try {
        out.push(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        // skip malformed files
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadWorld(): Promise<WorldData> {
  const mapsRaw = await readJsonDir(path.join(config.dataDir, "maps"));
  const maps: WorldMap[] = mapsRaw.map((m) => ({
    id: String(m.id ?? "map"),
    name: String(m.name ?? "Map"),
    type: String(m.type ?? "map"),
    adventure: typeof m.adventure === "string" && m.adventure ? m.adventure : undefined,
    description: String(m.description ?? ""),
    hub: m.hub ? String(m.hub) : null,
    scenes: Array.isArray(m.scenes)
      ? (m.scenes as WorldScene[]).map((sc) => ({
          id: String(sc.id ?? "scene"),
          location: String(sc.location ?? ""),
          name: String(sc.name ?? "Scene"),
          type: String(sc.type ?? "scene"),
          description: String(sc.description ?? ""),
          importance: String(sc.importance ?? ""),
          order: Number(sc.order ?? 0),
        }))
      : [],
    locations: Array.isArray(m.locations)
      ? (m.locations as WorldLocation[]).map((loc) => ({
          id: String(loc.id ?? "location"),
          name: String(loc.name ?? "Location"),
          type: String(loc.type ?? "location"),
          hub: Boolean(loc.hub),
          x: Number(loc.x ?? 0.5),
          y: Number(loc.y ?? 0.5),
          w: typeof loc.w === "number" ? loc.w : undefined,
          h: typeof loc.h === "number" ? loc.h : undefined,
          stackWith: typeof loc.stackWith === "string" && loc.stackWith ? loc.stackWith : undefined,
          level: typeof loc.level === "number" ? loc.level : undefined,
          description: String(loc.description ?? ""),
          notes: loc.notes ? String(loc.notes) : undefined,
          links: Array.isArray(loc.links) ? loc.links.map(String) : [],
        }))
      : [],
  }));

  const npcs = (await readJsonDir(path.join(config.dataDir, "npcs"))).map((n) => ({
    id: String(n.id ?? "npc"),
    name: String(n.name ?? "NPC"),
    type: String(n.type ?? "npc"),
    adventure: typeof n.adventure === "string" && n.adventure ? n.adventure : undefined,
    location: String(n.location ?? ""),
    description: String(n.description ?? ""),
    disposition: n.disposition ? String(n.disposition) : undefined,
    passivePerception: typeof n.passivePerception === "number" && Number.isFinite(n.passivePerception) ? Math.round(n.passivePerception) : 10,
    inventory: Array.isArray(n.inventory) ? n.inventory.map(String) : [],
    wants: Array.isArray(n.wants) ? n.wants.map(String) : [],
    knows: Array.isArray(n.knows) ? n.knows.map(String) : [],
    doesNotKnow: Array.isArray(n.doesNotKnow) ? n.doesNotKnow.map(String) : [],
    notes: n.notes ? String(n.notes) : undefined,
  }));

  const items = (await readJsonDir(path.join(config.dataDir, "items"))).map((i) => ({
    id: String(i.id ?? "item"),
    name: String(i.name ?? "Item"),
    type: String(i.type ?? "item"),
    location: String(i.location ?? ""),
    description: String(i.description ?? ""),
    notes: i.notes ? String(i.notes) : undefined,
  }));

  const rulesDir = path.join(config.dataDir, "rules");
  const rules: { name: string; content: string }[] = [];
  try {
    const entries = await fs.readdir(rulesDir);
    for (const entry of entries) {
      if (!/\.(md|txt)$/i.test(entry)) continue;
      const content = await fs.readFile(path.join(rulesDir, entry), "utf8");
      rules.push({ name: entry, content });
    }
  } catch {
    // ignore
  }

  return { maps, npcs, items, rules };
}

export type PublicWorldLocation = {
  id: string;
  name: string;
  type: string;
  hub?: boolean;
  x: number;
  y: number;
  w?: number;
  h?: number;
  stackWith?: string;
  level?: number;
  description: string;
  notes?: string;
  links: string[];
};

export type PublicWorldMap = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  description: string;
  hub: string | null;
  locations: PublicWorldLocation[];
};

export type PublicWorldNpc = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  location: string;
  description: string;
  disposition?: string;
  /** Sense DC for sneak/steal attempts */
  passivePerception?: number;
  /** What the NPC carries — shown when inspecting, targeted by steal/trade */
  inventory?: string[];
  /** Items this NPC will accept in a trade */
  wants?: string[];
};

export type PublicWorldItem = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
};

export type PublicWorld = {
  maps: PublicWorldMap[];
  npcs: PublicWorldNpc[];
  items: PublicWorldItem[];
  rules: { name: string; content: string }[];
};

/**
 * Player-safe projection of the world: drops DM-only fields (scene importance,
 * NPC knows/doesNotKnow/notes, item notes, scene objects) so the browser never
 * receives unrevealed case facts.
 */
export function publicWorld(world: WorldData): PublicWorld {
  return {
    maps: world.maps.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      ...(m.adventure ? { adventure: m.adventure } : {}),
      description: m.description,
      hub: m.hub,
      locations: m.locations.map((l) => ({
        id: l.id,
        name: l.name,
        type: l.type,
        hub: l.hub,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        stackWith: l.stackWith,
        level: l.level,
        description: l.description,
        notes: l.notes,
        links: l.links,
      })),
    })),
    npcs: world.npcs.map((n) => ({
      id: n.id,
      name: n.name,
      type: n.type,
      ...(n.adventure ? { adventure: n.adventure } : {}),
      location: n.location,
      description: n.description,
      disposition: n.disposition,
      passivePerception: n.passivePerception,
      inventory: n.inventory,
      wants: n.wants,
    })),
    items: world.items.map((i) => ({
      id: i.id,
      name: i.name,
      type: i.type,
      location: i.location,
      description: i.description,
    })),
    rules: world.rules,
  };
}

export function hubLocation(map: WorldMap): WorldLocation | null {
  if (!map.hub) return null;
  return map.locations.find((l) => l.id === map.hub) ?? null;
}

export function locationById(map: WorldMap, id: string): WorldLocation | null {
  return map.locations.find((l) => l.id === id) ?? null;
}

/** Scenes that belong to a location, ordered for the DM. */
export function scenesForLocation(map: WorldMap | null, locationId: string | null): WorldScene[] {
  if (!map || !locationId) return [];
  return map.scenes
    .filter((s) => s.location === locationId)
    .sort((a, b) => a.order - b.order);
}

/** NPCs at a location. */
export function npcsForLocation(npcs: WorldNpc[], locationId: string | null): WorldNpc[] {
  if (!locationId) return [];
  return npcs.filter((n) => n.location === locationId);
}

/** DM context block for the current location: what is important, what the NPCs know. */
export function formatLocationContext(map: WorldMap | null, npcs: WorldNpc[], locationId: string | null): string {
  if (!map || !locationId) return "";
  const loc = map.locations.find((l) => l.id === locationId);
  if (!loc) return "";
  const parts: string[] = [`Current location: ${loc.name} (${loc.type}). ${loc.description}`.trim()];

  const scenes = scenesForLocation(map, locationId);
  if (scenes.length > 0) {
    parts.push(
      ["What is important in this location (do not contradict, do not reveal secrets):"]
        .concat(scenes.map((s) => `- ${s.name}: ${s.importance || s.description || "(no importance note)"}`))
        .join("\n"),
    );
  }

  const here = npcsForLocation(npcs, locationId);
  if (here.length > 0) {
    parts.push(
      ["NPCs here — speak as they would, respecting what they know and don't know:"]
        .concat(here.map((n) => {
          const knows = n.knows.length ? `Knows: ${n.knows.join("; ")}` : "Knows: (nothing)";
          const doesNotKnow = n.doesNotKnow.length ? ` Does NOT know: ${n.doesNotKnow.join("; ")}` : "";
          return `- ${n.name} (${n.type}, ${n.location}): ${n.description} [${n.disposition ?? "uncertain"}] ${knows}${doesNotKnow}`;
        }))
        .join("\n"),
    );
  }

  return parts.join("\n\n");
}
