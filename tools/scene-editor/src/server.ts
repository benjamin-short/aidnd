/**
 * Dev server for the scene editor.
 *
 * - Serves the editor's static assets (via Vite).
 * - Serves JSON API for reading/writing scene layouts and NPC/clue pickers.
 * - Binds to 127.0.0.1 only — this is a local authoring tool, not a public service.
 *
 * Run with `npm run dev` from this directory (see package.json).
 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..", ".."); // repo root
const editorRoot = path.resolve(here, "..");
const scenesDir = path.join(root, "data", "scenes");
const npcsDir = path.join(root, "data", "npcs");
const monstersDir = path.join(root, "data", "monsters");
const storyDir = path.join(root, "data", "story", "mysteries");
const mapsDir = path.join(root, "data", "maps");
const scenesFile = (id: string) => path.join(scenesDir, `${id}.json`);

const PORT = Number(process.env.PORT ?? 5174);
const HOST = "127.0.0.1";

function send(res: http.ServerResponse, status: number, body: unknown) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

function sendText(res: http.ServerResponse, status: number, text: string, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "content-type": type });
  res.end(text);
}

async function readJson(file: string) {
  const raw = await fs.readFile(file, "utf8");
  return JSON.parse(raw);
}

async function readScene(id: string) {
  return readJson(scenesFile(id));
}

async function listScenes() {
  const files = (await fs.readdir(scenesDir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const s = await readJson(path.join(scenesDir, f));
      out.push({
        id: f.replace(/\.json$/, ""),
        name: String(s.name ?? f),
        size: s.size ?? { width: 1280, height: 800 },
        hotspots: Array.isArray(s.hotspots) ? s.hotspots.length : 0,
        props: Array.isArray(s.props) ? s.props.length : 0,
        exits: Array.isArray(s.exits) ? s.exits.length : 0,
      });
    } catch {
      // unreadable scene — skip it rather than break the list
    }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

async function listNpcs() {
  const files = (await fs.readdir(npcsDir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const n = await readJson(path.join(npcsDir, f));
      out.push({ id: String(n.id ?? f.replace(/\.json$/, "")), name: String(n.name ?? f), type: n.type, disposition: n.disposition });
    } catch { /* skip */ }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

async function listClues() {
  const files = (await fs.readdir(storyDir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const m = await readJson(path.join(storyDir, f));
      for (const c of m.clues ?? []) {
        out.push({ id: String(c.id ?? ""), name: String(c.name ?? c.id ?? ""), description: c.description });
      }
    } catch { /* skip */ }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

async function listMonsters() {
  const files = (await fs.readdir(monstersDir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const m = await readJson(path.join(monstersDir, f));
      out.push({
        id: String(m.id ?? f.replace(/\.json$/, "")),
        name: String(m.name ?? f.replace(/\.json$/, "")),
        hp: m.hp,
        ac: m.ac,
      });
    } catch { /* skip */ }
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

async function listMapScenes() {
  const files = (await fs.readdir(mapsDir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const f of files) {
    try {
      const m = await readJson(path.join(mapsDir, f));
      for (const loc of m.locations ?? []) out.push(String(loc.id));
    } catch { /* skip */ }
  }
  return [...new Set(out)];
}

function validate(layout: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!layout || typeof layout !== "object") return ["scene is not an object"];
  if (typeof layout.name !== "string" || !layout.name.trim()) errors.push("name is required");
  const size = layout.size as Record<string, unknown> | undefined;
  if (!size || typeof size.width !== "number" || typeof size.height !== "number") errors.push("size.width and size.height are required");
  const w = Number(size?.width ?? 0), h = Number(size?.height ?? 0);
  if (w < 64 || h < 64) errors.push("size must be at least 64x64");
  if (w > 8192 || h > 8192) errors.push("size must be at most 8192x8192");
  if (!layout.spawn || typeof layout.spawn !== "object") errors.push("spawn point is required");
  else {
    const sp = layout.spawn as Record<string, number>;
    if (typeof sp.x !== "number" || typeof sp.y !== "number" || sp.x < 0 || sp.y < 0 || sp.x > w || sp.y > h)
      errors.push("spawn point must be inside the scene");
  }
  for (const prop of (layout.props ?? []) as Record<string, unknown>[]) {
    if (typeof prop.x !== "number" || typeof prop.y !== "number") errors.push(`prop "${prop.id ?? "?"}" needs x and y`);
  }
  for (const hot of (layout.hotspots ?? []) as Record<string, unknown>[]) {
    if (typeof hot.x !== "number" || typeof hot.y !== "number") errors.push(`hotspot "${hot.id ?? "?"}" needs x and y`);
    if (!hot.label || typeof hot.label !== "string") errors.push(`hotspot "${hot.id ?? "?"}" needs a label`);
    if (hot.kind === "npc" && !hot.refId) errors.push(`npc hotspot "${hot.id}" needs a refId (pick an NPC)`);
    if (hot.kind === "clue" && !hot.refId) errors.push(`clue hotspot "${hot.id}" needs a refId (pick a clue)`);
    if (hot.kind === "monster" && !hot.refId) errors.push(`monster hotspot "${hot.id}" needs a refId (pick a monster)`);
  }
  for (const exit of (layout.exits ?? []) as Record<string, unknown>[]) {
    if (!exit.to || typeof exit.to !== "string") errors.push(`exit "${exit.id ?? "?"}" needs a target scene`);
    if (typeof exit.x !== "number" || typeof exit.y !== "number" || typeof exit.w !== "number" || typeof exit.h !== "number")
      errors.push(`exit "${exit.id ?? "?"}" needs x/y/w/h`);
  }
  return errors;
}

/** The frontend POSTs a whole layout; this normalizes and validates it before writing. */
function normalize(raw: Record<string, unknown>): Record<string, unknown> {
  const size = (raw.size ?? {}) as Record<string, number>;
  const spawn = (raw.spawn ?? {}) as Record<string, number>;
  const viewport = (raw.viewport ?? {}) as Record<string, number>;
  const dm = (raw.dm ?? {}) as Record<string, number>;
  const floor = (raw.floor ?? {}) as Record<string, string>;
  return {
    id: String(raw.id ?? "").trim(),
    name: String(raw.name ?? "").trim(),
    size: { width: Math.round(Number(size.width) || 0), height: Math.round(Number(size.height) || 0) },
    ...(viewport.width && viewport.height ? { viewport: { width: Math.round(Number(viewport.width)), height: Math.round(Number(viewport.height)) } } : {}),
    ...(spawn.x != null && spawn.y != null ? { spawn: { x: Math.round(Number(spawn.x)), y: Math.round(Number(spawn.y)) } } : {}),
    ...(dm.x != null && dm.y != null ? { dm: { x: Math.round(Number(dm.x)), y: Math.round(Number(dm.y)) } } : {}),
    floor: { color: String(floor.color ?? "#2a2f28"), pattern: (floor.pattern as string) ?? "planks" },
    walls: Array.isArray(raw.walls) ? raw.walls : [],
    props: Array.isArray(raw.props) ? raw.props : [],
    hotspots: Array.isArray(raw.hotspots) ? raw.hotspots : [],
    exits: Array.isArray(raw.exits) ? raw.exits : [],
  };
}

/**
 * Serialize a layout the way the repo's scene files are hand-written:
 * objects/arrays whose members are all scalars stay on one line when the line
 * fits, longer ones are expanded. Also written without a trailing newline, to
 * match the existing files. Keeps editor saves from churning the file format.
 */
const INLINE_MAX = 132; // repo scene files keep one-line entries up to ~130 columns

function formatJson(value: unknown, indent = 0): string {
  const pad = " ".repeat(indent);
  const scalar = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every(scalar)) {
      const inline = "[ " + value.map((v) => JSON.stringify(v)).join(", ") + " ]";
      if (indent + inline.length <= INLINE_MAX) return inline;
    }
    const items = value.map((v) => pad + "  " + formatJson(v, indent + 2));
    return "[\n" + items.join(",\n") + "\n" + pad + "]";
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    if (entries.every(([, v]) => scalar(v))) {
      const inline = "{ " + entries.map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ") + " }";
      if (indent + inline.length <= INLINE_MAX) return inline;
    }
    const lines = entries.map(([k, v]) => pad + "  " + JSON.stringify(k) + ": " + formatJson(v, indent + 2));
    return "{\n" + lines.join(",\n") + "\n" + pad + "}";
  }
  return JSON.stringify(value);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body;
}

async function route(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${HOST}`);
  const p = url.pathname;

  if (req.method === "GET" && p === "/api/scenes") return send(res, 200, { scenes: await listScenes() });
  if (req.method === "GET" && p === "/api/scenes/targets") return send(res, 200, { scenes: await listMapScenes() });
  const getMatch = p.match(/^\/api\/scenes\/([a-z0-9_-]+)$/i);
  if (req.method === "GET" && getMatch) {
    try {
      return send(res, 200, { layout: await readScene(getMatch[1]) });
    } catch {
      return send(res, 404, { error: "scene not found" });
    }
  }
  if (req.method === "POST" && p === "/api/scenes") {
    const body = await readBody(req);
    let parsed;
    try { parsed = JSON.parse(body); } catch { return send(res, 400, { error: "invalid JSON" }); }
    const id = String(parsed?.id ?? "").trim();
    if (!/^[a-z0-9_-]+$/i.test(id)) return send(res, 400, { error: "id must be lowercase letters, digits, - or _" });
    const target = scenesFile(id);
    try { await fs.access(target); } catch { /* ok, new */ }
    const exists = await fs.stat(target).then(() => true).catch(() => false);
    if (exists) return send(res, 409, { error: "a scene with that id already exists" });
    const layout = {
      id,
      name: String(parsed?.name ?? id).trim(),
      size: { width: 1280, height: 800 },
      viewport: { width: 960, height: 624 },
      spawn: { x: 640, y: 400 },
      floor: { color: "#2a2f28", pattern: "planks" },
      walls: [],
      props: [],
      hotspots: [],
      exits: [],
    };
    await fs.writeFile(target, formatJson(layout), "utf8");
    return send(res, 201, { layout });
  }
  if (req.method === "PUT" && getMatch) {
    const id = getMatch[1]!;
    const body = await readBody(req);
    let parsed;
    try { parsed = JSON.parse(body); } catch { return send(res, 400, { error: "invalid JSON" }); }
    const layout = normalize(parsed as Record<string, unknown>);
    layout.id = id; // the file name wins
    const errors = validate(layout);
    if (errors.length) return send(res, 422, { error: "validation failed", errors });
    await fs.writeFile(scenesFile(id), formatJson(layout), "utf8");
    return send(res, 200, { layout });
  }
  if (req.method === "GET" && p === "/api/npcs") return send(res, 200, { npcs: await listNpcs() });
  if (req.method === "GET" && p === "/api/clues") return send(res, 200, { clues: await listClues() });
  if (req.method === "GET" && p === "/api/monsters") return send(res, 200, { monsters: await listMonsters() });
  return send(res, 404, { error: "not found" });
}

async function main() {
  const vite = await import("vite");
  const server = await vite.createServer({
    server: { middlewareMode: true },
    appType: "spa",
    root: editorRoot,
  });

  const httpServer = http.createServer((req, res) => {
    if (req.url?.startsWith("/api/")) {
      route(req, res).catch((err) => send(res, 500, { error: String(err?.message ?? err) }));
      return;
    }
    server.middlewares(req, res, () => sendText(res, 404, "not found"));
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`scene-editor dev server: http://${HOST}:${PORT}`);
    console.log(`writing scenes to: ${scenesDir}`);
  });

  const shutdown = async () => { await server.close(); httpServer.close(); process.exit(0); };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
