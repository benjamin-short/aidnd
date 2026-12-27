import fs from "node:fs/promises";
import path from "node:path";
import type { Hono } from "hono";
import { config } from "./config.js";
import { authenticateTokenAsync, type User } from "./auth.js";
import { loadWorld } from "./world.js";
import { parseLayout, clearSceneLayoutCache } from "./sceneLayout.js";
import { createDefaultSceneLayout, ensureExitsForLocation, syncMapDoors, type MapLocRef } from "./sceneDoors.js";
import {
  listMonsters,
  saveMonster,
  deleteMonster,
  listClues,
  listMysteriesForAdmin,
  saveClue,
  deleteClue,
  placeHotspot,
  removeHotspot,
  type PlacementInput,
} from "./libraries.js";
import {
  loadSpriteCatalog,
  loadSpriteTargets,
  saveCustomSprite,
  deleteCustomSprite,
  saveSpriteRoutes,
  slugifySpriteId,
} from "./sprites.js";

function bearerToken(c: { req: { header: (n: string) => string | undefined } }): string | undefined {
  const auth = c.req.header("authorization");
  if (!auth) return undefined;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m?.[1];
}

function mapsDir(): string {
  return path.join(config.dataDir, "maps");
}

function npcsDir(): string {
  return path.join(config.dataDir, "npcs");
}

function scenesDir(): string {
  return path.join(config.dataDir, "scenes");
}

/** Every location id across every map — exits must point at one of these. */
async function knownLocationIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    for (const file of await fs.readdir(mapsDir())) {
      if (!file.endsWith(".json")) continue;
      const map = await readJsonFile(path.join(mapsDir(), file));
      for (const l of (map?.locations ?? []) as Record<string, unknown>[]) {
        if (typeof l?.id === "string") ids.add(l.id);
      }
    }
  } catch {
    // no maps dir — exits will be rejected, which is the safe outcome
  }
  return ids;
}

async function readJsonFile(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

type AdminError = { status: 401 | 403 | 400; message: string };

async function requireAdmin(c: { req: { header: (n: string) => string | undefined } }): Promise<
  { user: User; error?: never } | { user?: never; error: AdminError }
> {
  const user = await authenticateTokenAsync(bearerToken(c));
  if (!user) return { error: { status: 401, message: "Sign in to use the map builder." } };
  if (!user.admin) return { error: { status: 403, message: "Admin access required." } };
  return { user };
}

function asString(v: unknown): string {
  return v === undefined || v === null ? "" : String(v);
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map(String).filter((s) => s.trim());
}

function asNumber(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeLocations(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.map((loc) => {
    const l = (loc ?? {}) as Record<string, unknown>;
    return {
      id: slugify(asString(l.id) || slugify(asString(l.name)) || "location"),
      name: asString(l.name) || "Location",
      type: asString(l.type) || "room",
      hub: Boolean(l.hub),
      x: asNumber(l.x, 0.5),
      y: asNumber(l.y, 0.5),
      // Map-display hints: room footprint (fractions of the map) and stacking.
      w: typeof l.w === "number" && Number.isFinite(l.w) ? l.w : undefined,
      h: typeof l.h === "number" && Number.isFinite(l.h) ? l.h : undefined,
      stackWith: typeof l.stackWith === "string" && l.stackWith ? l.stackWith : undefined,
      level: typeof l.level === "number" && Number.isFinite(l.level) ? l.level : undefined,
      description: asString(l.description),
      notes: asString(l.notes) || undefined,
      links: asStringArray(l.links),
    };
  });
}

function normalizeScenes(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.map((sc) => {
    const s = (sc ?? {}) as Record<string, unknown>;
    return {
      id: slugify(asString(s.id) || slugify(asString(s.name)) || "scene"),
      location: asString(s.location),
      name: asString(s.name) || "Scene",
      type: asString(s.type) || "scene",
      description: asString(s.description),
      importance: asString(s.importance),
      order: asNumber(s.order, 0),
    };
  });
}

function normalizeNpc(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object") return null;
  const n = v as Record<string, unknown>;
  const id = slugify(asString(n.id) || slugify(asString(n.name)));
  if (!id) return null;
  return {
    id,
    name: asString(n.name) || "NPC",
    type: asString(n.type) || "npc",
    ...(asString(n.adventure) ? { adventure: asString(n.adventure) } : {}),
    location: asString(n.location),
    description: asString(n.description),
    disposition: asString(n.disposition) || undefined,
    knows: asStringArray(n.knows),
    doesNotKnow: asStringArray(n.doesNotKnow),
    notes: asString(n.notes) || undefined,
  };
}

export function adminRoutes(app: Hono): void {
  app.get("/api/admin/world", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const world = await loadWorld();
    for (const m of world.maps) {
      await syncMapDoors(m.locations as MapLocRef[]);
    }
    return c.json(world);
  });

  app.post("/api/admin/maps", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = await c.req.json().catch(() => ({}));
    const id = slugify(asString((body as Record<string, unknown>)?.id) || asString((body as Record<string, unknown>)?.name));
    if (!id) return c.json({ error: "Map id or name required." }, 400);
    const filePath = path.join(mapsDir(), `${id}.json`);
    if (await readJsonFile(filePath)) return c.json({ error: "A map with that id already exists." }, 409);
    const map = {
      id,
      name: asString((body as Record<string, unknown>)?.name) || id,
      type: asString((body as Record<string, unknown>)?.type) || "city",
      ...(asString((body as Record<string, unknown>)?.adventure)
        ? { adventure: asString((body as Record<string, unknown>)?.adventure) }
        : {}),
      description: asString((body as Record<string, unknown>)?.description),
      hub: null,
      locations: [],
      scenes: [],
    };
    await writeJsonFile(filePath, map);
    return c.json({ ok: true, map });
  });

  app.delete("/api/admin/maps/:mapId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("mapId"));
    const filePath = path.join(mapsDir(), `${id}.json`);
    if (!(await readJsonFile(filePath))) return c.json({ error: "Map not found." }, 404);
    await fs.unlink(filePath);
    return c.json({ ok: true });
  });

  app.put("/api/admin/maps/:mapId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("mapId"));
    const filePath = path.join(mapsDir(), `${id}.json`);
    const existing = await readJsonFile(filePath);
    if (!existing) return c.json({ error: "Map not found." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const b = body as Record<string, unknown>;
    const locations = normalizeLocations(b.locations);
    const scenes = normalizeScenes(b.scenes);

    const locationIds = new Set(locations.map((l) => l.id as string));
    for (const l of locations) {
      for (const link of l.links as string[]) {
        if (!locationIds.has(link)) {
          return c.json({ error: `Location "${l.name}" links to unknown location "${link}".` }, 400);
        }
      }
    }
    for (const s of scenes) {
      if (!locationIds.has(s.location as string)) {
        return c.json({ error: `Scene "${s.name}" references unknown location "${s.location}".` }, 400);
      }
    }

    const hub = asString(b.hub) || (existing.hub ? String(existing.hub) : null);
    if (hub && !locationIds.has(hub)) {
      return c.json({ error: `Hub "${hub}" is not a location on this map.` }, 400);
    }

    const adventure = asString(b.adventure) || (existing.adventure ? String(existing.adventure) : undefined);
    const map = {
      ...existing,
      id,
      name: asString(b.name) || (existing.name ? String(existing.name) : id),
      type: asString(b.type) || (existing.type ? String(existing.type) : "city"),
      ...(adventure ? { adventure } : {}),
      description: asString(b.description),
      hub: hub || null,
      locations,
      scenes,
    };
    // Ensure hub flag consistency
    for (const l of map.locations as Record<string, unknown>[]) {
      l.hub = Boolean(hub && l.id === hub);
    }
    await writeJsonFile(filePath, map);
    await syncMapDoors(locations as MapLocRef[]);
    return c.json({ ok: true, map });
  });

  app.post("/api/admin/npcs", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = await c.req.json().catch(() => ({}));
    const npc = normalizeNpc(body);
    if (!npc) return c.json({ error: "NPC id or name required." }, 400);
    const filePath = path.join(npcsDir(), `${npc.id}.json`);
    if (await readJsonFile(filePath)) return c.json({ error: "An NPC with that id already exists." }, 409);
    await writeJsonFile(filePath, npc);
    return c.json({ ok: true, npc });
  });

  app.put("/api/admin/npcs/:npcId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("npcId"));
    const filePath = path.join(npcsDir(), `${id}.json`);
    const existing = await readJsonFile(filePath);
    if (!existing) return c.json({ error: "NPC not found." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const npc = normalizeNpc({ ...existing, ...(body as Record<string, unknown>), id });
    if (!npc) return c.json({ error: "NPC invalid." }, 400);
    await writeJsonFile(filePath, npc);
    return c.json({ ok: true, npc });
  });

  app.delete("/api/admin/npcs/:npcId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("npcId"));
    const filePath = path.join(npcsDir(), `${id}.json`);
    if (!(await readJsonFile(filePath))) return c.json({ error: "NPC not found." }, 404);
    await fs.unlink(filePath);
    return c.json({ ok: true });
  });

  // --- scene playfields (walls, props, hotspots, exits, lighting) ---
  app.get("/api/admin/scenes/:sceneId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("sceneId"));
    const filePath = path.join(scenesDir(), `${id}.json`);
    let raw = await readJsonFile(filePath);
    const world = await loadWorld();
    const map = world.maps.find((m) => m.locations.some((l) => l.id === id));
    const loc = map?.locations.find((l) => l.id === id);
    if (map && loc) {
      const parsed = raw ? parseLayout({ ...raw, id }) : createDefaultSceneLayout(id, loc.name);
      if (parsed) {
        const { layout: synced, changed } = ensureExitsForLocation(parsed, loc as MapLocRef, map.locations as MapLocRef[]);
        if (!raw || changed) {
          await writeJsonFile(filePath, synced);
          clearSceneLayoutCache();
          raw = synced as unknown as Record<string, unknown>;
        }
      }
    }
    return c.json({ layout: raw });
  });

  app.put("/api/admin/scenes/:sceneId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("sceneId"));
    const body = await c.req.json().catch(() => null);
    const layout = parseLayout({ ...(body as Record<string, unknown>), id });
    if (!layout) return c.json({ error: "Scene layout is missing an id or is not valid JSON." }, 400);
    const locations = await knownLocationIds();
    for (const exit of layout.exits) {
      if (!locations.has(exit.to)) {
        return c.json({ error: `Exit "${exit.id}" leads to unknown location "${exit.to}".` }, 400);
      }
    }
    const ids = new Set<string>();
    for (const item of [...layout.props, ...layout.hotspots]) {
      if (ids.has(item.id)) return c.json({ error: `Duplicate id "${item.id}" in the scene.` }, 400);
      ids.add(item.id);
    }
    await writeJsonFile(path.join(scenesDir(), `${id}.json`), layout);
    clearSceneLayoutCache();
    return c.json({ ok: true, layout });
  });

  app.delete("/api/admin/scenes/:sceneId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugify(c.req.param("sceneId"));
    const filePath = path.join(scenesDir(), `${id}.json`);
    if (!(await readJsonFile(filePath))) return c.json({ error: "Playfield not found." }, 404);
    await fs.unlink(filePath);
    clearSceneLayoutCache();
    return c.json({ ok: true });
  });

  // --- custom sprites & routing ---
  app.get("/api/admin/sprites", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const [catalog, targets] = await Promise.all([loadSpriteCatalog(), loadSpriteTargets()]);
    return c.json({ ...catalog, targets });
  });

  app.post("/api/admin/sprites", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = slugifySpriteId(String(body.id ?? body.name ?? ""));
    if (!id || id === "routes") return c.json({ error: "Sprite id or name required." }, 400);
    const { sprites } = await loadSpriteCatalog();
    if (sprites.some((s) => s.id === id)) return c.json({ error: "A sprite with that id already exists." }, 409);
    const sprite = await saveCustomSprite(body, id);
    if (!sprite) return c.json({ error: "Invalid sprite payload." }, 400);
    return c.json({ ok: true, sprite });
  });

  app.put("/api/admin/sprites/routes", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = await c.req.json().catch(() => ({}));
    const routes = await saveSpriteRoutes(body);
    return c.json({ ok: true, routes });
  });

  app.put("/api/admin/sprites/:spriteId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const id = slugifySpriteId(c.req.param("spriteId"));
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const sprite = await saveCustomSprite(body, id);
    if (!sprite) return c.json({ error: "Invalid sprite payload." }, 400);
    return c.json({ ok: true, sprite });
  });

  app.delete("/api/admin/sprites/:spriteId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const ok = await deleteCustomSprite(c.req.param("spriteId"));
    if (!ok) return c.json({ error: "Sprite not found." }, 404);
    return c.json({ ok: true });
  });

  // --- monster library ---
  app.get("/api/admin/monsters", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    return c.json({ monsters: await listMonsters() });
  });

  app.post("/api/admin/monsters", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = slugifySpriteId(String(body.id ?? body.name ?? ""));
    if (!id) return c.json({ error: "Monster name required." }, 400);
    if ((await listMonsters()).some((m) => m.id === id)) return c.json({ error: "A monster with that id already exists." }, 409);
    const monster = await saveMonster(body, id);
    return c.json({ ok: true, monster });
  });

  app.put("/api/admin/monsters/:monsterId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const monster = await saveMonster(body, c.req.param("monsterId"));
    if (!monster) return c.json({ error: "Invalid monster." }, 400);
    return c.json({ ok: true, monster });
  });

  app.delete("/api/admin/monsters/:monsterId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const ok = await deleteMonster(c.req.param("monsterId"));
    if (!ok) return c.json({ error: "Monster not found." }, 404);
    return c.json({ ok: true });
  });

  // --- clue library (lives inside mystery files) ---
  app.get("/api/admin/clues", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    return c.json({ clues: await listClues(), mysteries: await listMysteriesForAdmin() });
  });

  app.post("/api/admin/clues", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const mysteryId = String(body.mysteryId ?? "");
    const clue = await saveClue(mysteryId, String(body.id ?? body.name ?? ""), body);
    if (!clue) return c.json({ error: "Mystery or clue id required." }, 400);
    return c.json({ ok: true, clue });
  });

  app.put("/api/admin/clues/:clueId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const clue = await saveClue(String(body.mysteryId ?? ""), c.req.param("clueId"), body);
    if (!clue) return c.json({ error: "Mystery or clue invalid." }, 400);
    return c.json({ ok: true, clue });
  });

  app.delete("/api/admin/clues/:clueId", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const mysteryId = c.req.query("mystery") ?? "";
    const ok = await deleteClue(mysteryId, c.req.param("clueId"));
    if (!ok) return c.json({ error: "Clue not found." }, 404);
    return c.json({ ok: true });
  });

  // --- placement: place library entries directly into a room's playfield ---
  app.post("/api/admin/placement", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const body = (await c.req.json().catch(() => ({}))) as PlacementInput;
    const result = await placeHotspot(body);
    if (!result) return c.json({ error: "Unknown room, kind, or ref id." }, 400);
    return c.json({ ok: true, ...result });
  });

  app.delete("/api/admin/placement", async (c) => {
    const { error } = await requireAdmin(c);
    if (error) return c.json({ error: error.message }, error.status);
    const roomId = c.req.query("room") ?? "";
    const hotspotId = c.req.query("hotspot") ?? "";
    const layout = await removeHotspot(roomId, hotspotId);
    if (!layout) return c.json({ error: "Playfield not found." }, 404);
    return c.json({ ok: true, layout });
  });
}
