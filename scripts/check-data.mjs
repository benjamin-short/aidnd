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
for (const file of listJson(path.join(dataDir, "story", "mysteries"))) {
  const m = readJson(file);
  if (!m) continue;
  for (const clue of Array.isArray(m.clues) ? m.clues : []) {
    if (!locationIds.has(clue.location)) warnings.push(`${file}: clue "${clue.id}" location "${clue.location}" is not a known location id`);
  }
}

for (const w of warnings) console.warn(`warn: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`\ncheck-data: ${errors.length} error(s)`);
  process.exit(1);
}
console.log(`check-data: ok (${maps.length} map(s), ${locationIds.size} location(s), ${warnings.length} warning(s))`);
