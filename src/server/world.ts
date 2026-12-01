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
  description: string;
  notes?: string;
  links: string[];
};

export type WorldMap = {
  id: string;
  name: string;
  type: string;
  description: string;
  hub: string | null;
  locations: WorldLocation[];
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
  location: string;
  description: string;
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
    description: String(m.description ?? ""),
    hub: m.hub ? String(m.hub) : null,
    locations: Array.isArray(m.locations)
      ? (m.locations as WorldLocation[]).map((loc) => ({
          id: String(loc.id ?? "location"),
          name: String(loc.name ?? "Location"),
          type: String(loc.type ?? "location"),
          hub: Boolean(loc.hub),
          x: Number(loc.x ?? 0.5),
          y: Number(loc.y ?? 0.5),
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
    location: String(n.location ?? ""),
    description: String(n.description ?? ""),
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

export function hubLocation(map: WorldMap): WorldLocation | null {
  if (!map.hub) return null;
  return map.locations.find((l) => l.id === map.hub) ?? null;
}

export function locationById(map: WorldMap, id: string): WorldLocation | null {
  return map.locations.find((l) => l.id === id) ?? null;
}
