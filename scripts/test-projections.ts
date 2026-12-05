/**
 * Regression test for the player-safe projections.
 * Fails (exit 1) if either projection emits DM-only fields or unrevealed
 * case facts — the projections are the security boundary for /api/world
 * and /api/mysteries/:id.
 * Run via: npm run test:projections
 */
import { loadWorld, publicWorld } from "../src/server/world.js";
import { loadMystery, publicMystery } from "../src/server/mystery.js";

const failures: string[] = [];

function check(label: string, cond: boolean) {
  if (!cond) failures.push(label);
}

const world = await loadWorld();
const pub = publicWorld(world);

// maps: no scenes, locations carry only player-safe fields
for (const m of pub.maps) {
  check(`map "${m.id}" leaks scenes`, !("scenes" in m));
  for (const loc of m.locations) {
    check(
      `map "${m.id}" location "${loc.id}" leaks DM-only fields`,
      !("importance" in loc) && !("knows" in loc) && !("doesNotKnow" in loc),
    );
  }
}

// npcs: no knows/doesNotKnow/notes
for (const n of pub.npcs) {
  check(`npc "${n.id}" leaks knows`, !("knows" in n));
  check(`npc "${n.id}" leaks doesNotKnow`, !("doesNotKnow" in n));
  check(`npc "${n.id}" leaks notes`, !("notes" in n));
}

// items: no notes
for (const i of pub.items) {
  check(`item "${i.id}" leaks notes`, !("notes" in i));
}

// rules are player-visible (present) but must not contain the secrets
const rulesText = pub.rules.map((r) => r.content).join("\n");
for (const secret of ["crystalline frost", "frost-giver", "Sky Wardens are complicit", "name in the missing ledger page", "looking back"]) {
  check(`rules contain secret "${secret}"`, !rulesText.includes(secret));
}

// mystery: secrets only revealToPlayer: true; descriptions only for known clues
const mystery = await loadMystery("marsa-vanily");
check("mystery not found", mystery !== null);
if (mystery) {
  const pubM = publicMystery(mystery, []);
  check("mystery leaks revealToPlayer:false secrets", pubM.secrets.every((s) => !("revealToPlayer" in s)));
  check("mystery leaks a revealToPlayer:false secret", pubM.secrets.every((s) => {
    const src = mystery.secrets.find((x) => x.id === s.id);
    return src?.revealToPlayer === true;
  }));
  for (const clue of pubM.clues) {
    check(`undiscovered clue "${clue.id}" has a description`, clue.description === undefined || clue.found);
    check(`undiscovered clue "${clue.id}" leaks tags`, clue.tags === undefined || clue.tags.length === 0 || clue.found);
  }
  // the courier secret (revealToPlayer: true) is present and the other three are not
  check("courier-suspect secret missing", pubM.secrets.some((s) => s.id === "courier-suspect"));
  check("unrevealed secret leaked", pubM.secrets.every((s) => !["frost-method", "sky-wardens-complicit", "ledger-name"].includes(s.id)));
  // fully-discovered case: descriptions appear
  const allKnown = mystery.clues.map((c) => c.id);
  const pubAll = publicMystery(mystery, allKnown);
  check("known clue loses its description", pubAll.clues.every((c) => c.description !== undefined));
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  console.error(`\ntest-projections: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log("test-projections: ok — player-safe projections hold");
