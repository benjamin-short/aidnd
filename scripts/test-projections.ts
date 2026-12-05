/**
 * Regression test for the player-safe projections.
 * Fails (exit 1) if either projection emits DM-only fields or unrevealed
 * case facts — the projections are the security boundary for /api/world
 * and /api/mysteries/:id.
 * Run via: npm run test:projections
 */
import { loadWorld, publicWorld } from "../src/server/world.js";
import { loadMystery, publicMystery } from "../src/server/mystery.js";
import { loadSceneLayout, publicSceneLayout, type SceneLayout } from "../src/server/sceneLayout.js";
import { loadNpc, npcLeaksSecret, npcSystemPrompt, type NpcIdentity } from "../src/server/npcChat.js";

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

// scene layouts: whitelist projection strips unknown (DM-only) fields, and
// clue hotspot text never contains unrevealed clue descriptions or secrets
const tavern = await loadSceneLayout("twisted-tea-kettle");
check("tavern layout not found", tavern !== null);
if (tavern) {
  const pubLayout = publicSceneLayout(tavern);
  check("layout projection drops id", pubLayout.id === tavern.id);
  check("layout projection drops name", pubLayout.name === tavern.name);

  // smuggle DM-only fields into the layout — the projection must drop them
  const dirty = {
    ...tavern,
    notes: "the killer is the courier",
    hotspots: tavern.hotspots.map((h) => ({ ...h, dmNote: "secret" })),
  } as SceneLayout;
  const pubDirty = publicSceneLayout(dirty);
  check("layout projection leaks top-level extra fields", !("notes" in (pubDirty as Record<string, unknown>)));
  check(
    "layout projection leaks hotspot extra fields",
    pubDirty.hotspots.every((h) => !("dmNote" in (h as Record<string, unknown>))),
  );

  // clue hotspot labels/prompts must not quote clue descriptions or secrets
  if (mystery) {
    const forbidden = [
      ...mystery.clues.map((c) => c.description),
      ...mystery.secrets.map((s) => s.description),
    ];
    for (const h of pubLayout.hotspots) {
      for (const text of [h.label, h.prompt]) {
        if (!text) continue;
        check(
          `hotspot "${h.id}" leaks case text`,
          forbidden.every((f) => !f || !text.includes(f)),
        );
      }
    }
  }
}

// NPC dialogue: the system prompt is secret-bounded, and the leak guard
// catches a reply that names something the NPC must not know.
const innkeeper = await loadNpc("innkeeper");
check("innkeeper npc not found", innkeeper !== null);
if (innkeeper) {
  const prompt = npcSystemPrompt(innkeeper, "Hero");
  // the prompt must include the knows/doesNotKnow lists and forbid leaking
  check("npc prompt omits knows", prompt.includes(innkeeper.knows[0] ?? ""));
  check("npc prompt omits doesNotKnow", prompt.includes(innkeeper.doesNotKnow[0] ?? ""));
  check("npc prompt lacks stay-in-character", prompt.includes("STAY IN CHARACTER"));
  // the leak guard flags a reply that names a forbidden fact
  const secret = innkeeper.doesNotKnow[0] ?? "";
  if (secret) {
    check("npc leak guard misses a secret", npcLeaksSecret(innkeeper, `Tell me about ${secret}.`) !== null);
    check("npc leak guard false-positives", npcLeaksSecret(innkeeper, "The night was quiet and the ale was good.") === null);
  }
  // a crafted NPC identity exercises the guard independent of data files
  const synthetic: NpcIdentity = {
    id: "synthetic",
    name: "Synthetic",
    type: "npc",
    location: "test",
    description: "test",
    knows: [],
    doesNotKnow: ["the ledger page name"],
  };
  check("synthetic leak guard misses", npcLeaksSecret(synthetic, "The ledger page name is everything.") !== null);
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  console.error(`\ntest-projections: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log("test-projections: ok — player-safe projections hold");
