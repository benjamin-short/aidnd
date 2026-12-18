/**
 * Data consistency check for the aidnd world/story data.
 * Exits non-zero if any file is malformed or any cross-reference dangles.
 * Run via: npm run check:data
 */
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.AIDND_DATA_DIR
  ? path.resolve(process.env.AIDND_DATA_DIR)
  : path.resolve("data");

const errors = [];
const warnings = [];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    errors.push(`${file}: invalid JSON — ${err.message}`);
    return null;
  }
}

function listJson(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(dir, f));
}

function isString(v) { return typeof v === "string" && v.trim().length > 0; }

// --- maps ---
const maps = listJson(path.join(dataDir, "maps"))
  .map((f) => ({ file: f, data: readJson(f) }))
  .filter((x) => x.data);

const locationIds = new Set();
for (const { file, data: map } of maps) {
  if (!isString(map.id)) errors.push(`${file}: missing map id`);
  if (!isString(map.name)) errors.push(`${file}: missing map name`);
  if (!Array.isArray(map.locations)) errors.push(`${file}: locations must be an array`);
  if (!Array.isArray(map.scenes)) errors.push(`${file}: scenes must be an array`);

  const locIds = new Set();
  for (const loc of Array.isArray(map.locations) ? map.locations : []) {
    if (!isString(loc.id)) errors.push(`${file}: location missing id`);
    if (!isString(loc.name)) errors.push(`${file}: location "${loc.id}" missing name`);
    if (!isString(loc.type)) errors.push(`${file}: location "${loc.id}" missing type`);
    if (typeof loc.x !== "number" || loc.x < 0 || loc.x > 1) errors.push(`${file}: location "${loc.id}" x must be a number in [0,1]`);
    if (typeof loc.y !== "number" || loc.y < 0 || loc.y > 1) errors.push(`${file}: location "${loc.id}" y must be a number in [0,1]`);
    if (!Array.isArray(loc.links)) errors.push(`${file}: location "${loc.id}" links must be an array`);
    locIds.add(loc.id);
    locationIds.add(loc.id);
  }

  if (map.hub && !locIds.has(map.hub)) errors.push(`${file}: hub "${map.hub}" does not match any location`);
  for (const loc of Array.isArray(map.locations) ? map.locations : []) {
    for (const target of Array.isArray(loc.links) ? loc.links : []) {
      if (!locIds.has(target)) errors.push(`${file}: location "${loc.id}" links to unknown location "${target}"`);
      else {
        const back = (Array.isArray(map.locations) ? map.locations : []).find((l) => l.id === target);
        if (back && !(back.links ?? []).includes(loc.id)) warnings.push(`${file}: links are not reciprocal — "${loc.id}" → "${target}" but not the reverse`);
      }
    }
  }

  for (const scene of Array.isArray(map.scenes) ? map.scenes : []) {
    if (!isString(scene.id)) errors.push(`${file}: scene missing id`);
    if (!locIds.has(scene.location)) errors.push(`${file}: scene "${scene.id}" location "${scene.location}" does not match any location in this map`);
    if (typeof scene.order !== "number") warnings.push(`${file}: scene "${scene.id}" has no numeric order`);
  }
}

// --- npcs ---
for (const file of listJson(path.join(dataDir, "npcs"))) {
  const npc = readJson(file);
  if (!npc) continue;
  if (!isString(npc.id)) errors.push(`${file}: NPC missing id`);
  if (!isString(npc.name)) errors.push(`${file}: NPC "${npc.id}" missing name`);
  if (!isString(npc.type)) errors.push(`${file}: NPC "${npc.id}" missing type`);
  if (!isString(npc.description)) errors.push(`${file}: NPC "${npc.id}" missing description`);
  if (!isString(npc.location)) errors.push(`${file}: NPC "${npc.id}" missing location`);
  else if (!locationIds.has(npc.location)) errors.push(`${file}: NPC "${npc.id}" location "${npc.location}" is not a known location id`);
  if (!Array.isArray(npc.knows)) errors.push(`${file}: NPC "${npc.id}" knows must be an array`);
  if (!Array.isArray(npc.doesNotKnow)) errors.push(`${file}: NPC "${npc.id}" doesNotKnow must be an array`);
}

// --- items ---
for (const file of listJson(path.join(dataDir, "items"))) {
  const item = readJson(file);
  if (!item) continue;
  if (!isString(item.id)) errors.push(`${file}: item missing id`);
  if (!isString(item.name)) errors.push(`${file}: item "${item.id}" missing name`);
  if (!isString(item.type)) errors.push(`${file}: item "${item.id}" missing type`);
  if (!isString(item.description)) errors.push(`${file}: item "${item.id}" missing description`);
  if (!isString(item.location)) errors.push(`${file}: item "${item.id}" missing location`);
  else if (!locationIds.has(item.location)) errors.push(`${file}: item "${item.id}" location "${item.location}" is not a known location id`);
}

// --- rules ---
const rulesDir = path.join(dataDir, "rules");
for (const entry of fs.existsSync(rulesDir) ? fs.readdirSync(rulesDir) : []) {
  if (!/\.(md|txt)$/i.test(entry)) continue;
  const content = fs.readFileSync(path.join(rulesDir, entry), "utf8").trim();
  if (!content) errors.push(`${entry}: rule file is empty`);
}

// --- mysteries (clue locations should be location ids, not map ids) ---
const mysteryClueIds = new Set();
const mysteryNpcIds = new Set();
const caseSecrets = []; // strings that must never appear in player-facing data
for (const file of listJson(path.join(dataDir, "story", "mysteries"))) {
  const m = readJson(file);
  if (!m) continue;
  for (const clue of Array.isArray(m.clues) ? m.clues : []) {
    if (!locationIds.has(clue.location)) warnings.push(`${file}: clue "${clue.id}" location "${clue.location}" is not a known location id`);
    mysteryClueIds.add(clue.id);
    if (isString(clue.description)) caseSecrets.push(clue.description);
  }
  for (const n of Array.isArray(m.npcs) ? m.npcs : []) mysteryNpcIds.add(n.id);
  for (const s of Array.isArray(m.secrets) ? m.secrets : []) {
    if (isString(s.description)) caseSecrets.push(s.description);
  }
}

// --- npc ids (for scene hotspot refs) ---
const worldNpcIds = new Set();
for (const file of listJson(path.join(dataDir, "npcs"))) {
  const npc = readJson(file);
  if (npc && isString(npc.id)) worldNpcIds.add(npc.id);
}

// --- monster ids (for scene monster hotspot refs; file name is the id) ---
const monsterIds = new Set();
for (const file of listJson(path.join(dataDir, "monsters"))) {
  const monster = readJson(file);
  if (!monster) continue;
  const id = isString(monster.id) ? monster.id : path.basename(file, ".json");
  if (!isString(monster.name)) errors.push(`${file}: monster missing name`);
  monsterIds.add(id);
}

// --- scene layouts (walkable playfields) ---
const PROP_KINDS = new Set(["rect", "circle", "ellipse", "table", "rug", "fireplace", "bar", "shelf", "crate", "barrel", "stall", "tree", "fountain", "lamp", "crate-stack", "ledge"]);
const HOTSPOT_KINDS = new Set(["npc", "clue", "sign", "monster"]);
const FLOOR_PATTERNS = new Set(["planks", "stones", "tiles", "grass", "sand", "none"]);

function leaksSecret(where, text) {
  if (!isString(text)) return;
  for (const secret of caseSecrets) {
    if (secret && text.includes(secret)) {
      errors.push(`${where}: player-facing text contains a case secret ("${secret.slice(0, 40)}…")`);
    }
  }
}

for (const file of listJson(path.join(dataDir, "scenes"))) {
  const layout = readJson(file);
  if (!layout) continue;
  const locId = path.basename(file, ".json");
  if (layout.id !== locId) errors.push(`${file}: layout id "${layout.id}" does not match file name "${locId}"`);
  if (!locationIds.has(layout.id)) errors.push(`${file}: layout "${locId}" is not a known location id`);

  const size = layout.size ?? {};
  if (typeof size.width !== "number" || size.width <= 0) errors.push(`${file}: size.width must be a positive number`);
  if (typeof size.height !== "number" || size.height <= 0) errors.push(`${file}: size.height must be a positive number`);

  const floorPattern = layout.floor?.pattern;
  if (floorPattern !== undefined && !FLOOR_PATTERNS.has(floorPattern)) {
    errors.push(`${file}: floor.pattern "${floorPattern}" is not a known pattern`);
  }

  for (const wall of Array.isArray(layout.walls) ? layout.walls : []) {
    for (const key of ["x", "y", "w", "h"]) {
      if (typeof wall[key] !== "number") errors.push(`${file}: wall "${wall.id ?? "?"}" ${key} must be a number`);
    }
  }

  for (const prop of Array.isArray(layout.props) ? layout.props : []) {
    if (!PROP_KINDS.has(prop.kind)) errors.push(`${file}: prop "${prop.id}" has unknown kind "${prop.kind}"`);
    if (typeof prop.x !== "number" || typeof prop.y !== "number") errors.push(`${file}: prop "${prop.id}" needs numeric x/y`);
    leaksSecret(`${file}: prop "${prop.id}" label`, prop.label);
  }

  for (const h of Array.isArray(layout.hotspots) ? layout.hotspots : []) {
    if (!HOTSPOT_KINDS.has(h.kind)) errors.push(`${file}: hotspot "${h.id}" has unknown kind "${h.kind}"`);
    if (typeof h.x !== "number" || typeof h.y !== "number") errors.push(`${file}: hotspot "${h.id}" needs numeric x/y`);
    if (h.kind === "clue" && !mysteryClueIds.has(h.refId)) {
      errors.push(`${file}: clue hotspot "${h.id}" references unknown clue "${h.refId}"`);
    }
    if (h.kind === "npc" && h.refId && !worldNpcIds.has(h.refId) && !mysteryNpcIds.has(h.refId)) {
      errors.push(`${file}: npc hotspot "${h.id}" references unknown npc "${h.refId}"`);
    }
    if (h.kind === "monster") {
      if (!h.refId) errors.push(`${file}: monster hotspot "${h.id}" needs a refId (pick a monster)`);
      else if (!monsterIds.has(h.refId)) errors.push(`${file}: monster hotspot "${h.id}" references unknown monster "${h.refId}"`);
      for (const g of Array.isArray(h.group) ? h.group : []) {
        if (!monsterIds.has(g)) errors.push(`${file}: monster hotspot "${h.id}" group references unknown monster "${g}"`);
      }
    }
    leaksSecret(`${file}: hotspot "${h.id}" label`, h.label);
    leaksSecret(`${file}: hotspot "${h.id}" prompt`, h.prompt);
  }

  for (const e of Array.isArray(layout.exits) ? layout.exits : []) {
    if (!locationIds.has(e.to)) errors.push(`${file}: exit "${e.id}" leads to unknown location "${e.to}"`);
    for (const key of ["x", "y", "w", "h"]) {
      if (typeof e[key] !== "number") errors.push(`${file}: exit "${e.id}" ${key} must be a number`);
    }
    leaksSecret(`${file}: exit "${e.id}" label`, e.label);
  }
}

for (const w of warnings) console.warn(`warn: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`\ncheck-data: ${errors.length} error(s)`);
  process.exit(1);
}
console.log(`check-data: ok (${maps.length} map(s), ${locationIds.size} location(s), ${warnings.length} warning(s))`);
