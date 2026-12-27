/**
 * Regression tests for the admin / world-builder server features:
 * scene doorway carving (sceneDoors), monster/clue libraries and hotspot
 * placement (libraries), the custom sprite catalog (sprites), the
 * player-safe layout projection (sceneLayout), and admin route auth.
 *
 * Everything runs against a throwaway data dir — no oMLX calls and no
 * listening sockets (HTTP routes are driven through Hono's app.fetch).
 * Run via: npm run test:admin
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MapLocRef } from "../src/server/sceneDoors.js";
import type { SceneHotspot, SceneLayout } from "../src/server/sceneLayout.js";

const failures: string[] = [];

function check(label: string, cond: boolean): void {
  if (!cond) failures.push(label);
}

/** True when a wall intersects (or sits inside) a rect grown by `pad` px. */
function wallOverlapsRect(
  wall: { x: number; y: number; w: number; h: number },
  rect: { x: number; y: number; w: number; h: number },
  pad = 0,
): boolean {
  return (
    wall.x < rect.x + rect.w + pad &&
    wall.x + wall.w > rect.x - pad &&
    wall.y < rect.y + rect.h + pad &&
    wall.y + wall.h > rect.y - pad
  );
}

// config.ts captures AIDND_DATA_DIR at import time, so the override must be in
// place before any src/server module loads — hence the dynamic imports below.
const preferredTmp = "/private/var/folders/_w/x1cnb2vs7910773mv2p9cywc00_rxx/T/opencode";
const dataDir = await mkdtemp(path.join(existsSync(preferredTmp) ? preferredTmp : tmpdir(), "aidnd-admin-"));
process.env.AIDND_DATA_DIR = dataDir;
process.env.ADMIN_USERS = "test-admin"; // deterministic admin list for route tests
process.env.OMLX_API_KEY = ""; // belt and braces: these tests never talk to oMLX

const CLUE_SECRET = "The butler refilled the kettle with nightshade.";

try {
  // --- seed a tiny world: two linked rooms plus one isolated room ---
  await mkdir(path.join(dataDir, "maps"), { recursive: true });
  await mkdir(path.join(dataDir, "story", "mysteries"), { recursive: true });
  await writeFile(
    path.join(dataDir, "maps", "test-map.json"),
    JSON.stringify({
      id: "test-map",
      name: "Test Map",
      type: "city",
      description: "",
      hub: "chamber",
      locations: [
        { id: "chamber", name: "Test Chamber", type: "room", x: 0.2, y: 0.5, links: ["hall"], description: "" },
        { id: "hall", name: "Test Hall", type: "room", x: 0.8, y: 0.5, links: ["chamber"], description: "" },
        { id: "pit", name: "Lone Pit", type: "room", x: 0.5, y: 0.9, links: [], description: "" },
      ],
      scenes: [],
    }),
  );
  await writeFile(
    path.join(dataDir, "story", "mysteries", "test-mystery.json"),
    JSON.stringify({ id: "test-mystery", title: "Test Mystery", status: "open", clues: [] }),
  );

  const { createDefaultSceneLayout, ensureExitsForLocation, syncMapDoors } = await import("../src/server/sceneDoors.js");
  const { parseLayout, publicSceneLayout, loadSceneLayout } = await import("../src/server/sceneLayout.js");
  const {
    listMonsters,
    saveMonster,
    deleteMonster,
    listClues,
    listMysteriesForAdmin,
    saveClue,
    deleteClue,
    placeHotspot,
    removeHotspot,
  } = await import("../src/server/libraries.js");
  const {
    saveCustomSprite,
    deleteCustomSprite,
    saveSpriteRoutes,
    loadSpriteCatalog,
    slugifySpriteId,
    normalizeCustomSprite,
  } = await import("../src/server/sprites.js");
  const { adminRoutes } = await import("../src/server/admin.js");
  const { registerUser } = await import("../src/server/auth.js");
  const { Hono } = await import("hono");

  const chamberLoc: MapLocRef = { id: "chamber", name: "Test Chamber", x: 0.2, y: 0.5, links: ["hall"] };
  const hallLoc: MapLocRef = { id: "hall", name: "Test Hall", x: 0.8, y: 0.5, links: ["chamber"] };
  const pitLoc: MapLocRef = { id: "pit", name: "Lone Pit", x: 0.5, y: 0.9, links: [] };
  const allLocations = [chamberLoc, hallLoc, pitLoc];

  // --- 1. sceneDoors: default layouts, doorway carving, syncMapDoors ---

  const def = createDefaultSceneLayout("chamber", "Test Chamber");
  const reparsed = parseLayout(JSON.parse(JSON.stringify(def)) as Record<string, unknown>);
  check("default layout survives a parseLayout round trip", reparsed !== null);
  check("default layout keeps its id", reparsed?.id === "chamber");
  check("default layout has four border walls", def.walls.length === 4);
  check("default layout has no exits yet", def.exits.length === 0);
  check(
    "default spawn sits inside walkable bounds",
    def.spawn !== undefined && def.spawn.x > 32 && def.spawn.x < def.size.width - 32,
  );

  // Synthetic layout: an interior wall segment sits right on top of where the
  // auto-generated right-edge doorway will go. The carve must split/trim it so
  // the exit rect is actually walkable.
  const blocker = { x: 930, y: 250, w: 30, h: 140 };
  const blocked = { ...def, walls: [...def.walls, blocker] };
  const { layout: carved, changed } = ensureExitsForLocation(blocked, chamberLoc, allLocations);
  check("ensureExitsForLocation reports a change", changed);
  const toHall = carved.exits.find((e) => e.to === "hall");
  check("missing exit to the linked hall is added", toHall !== undefined);
  if (toHall) {
    check("auto exit sits on the right map edge", toHall.x + toHall.w === carved.size.width);
    check("doorway rect is clear of walls (doorway + 6px pad)", carved.walls.every((w) => !wallOverlapsRect(w, toHall, 6)));
    check(
      "blocking wall no longer present as a single piece",
      carved.walls.every((w) => !(w.x === blocker.x && w.y === blocker.y && w.w === blocker.w && w.h === blocker.h)),
    );
    check("carving split the border wall into more pieces", carved.walls.length > blocked.walls.length);
  }

  // Re-running with everything in place must be a no-op.
  const again = ensureExitsForLocation(carved, chamberLoc, allLocations);
  check("ensureExitsForLocation is idempotent", again.changed === false);

  // Dropping the link must remove the stale auto-generated door.
  const unlinked = ensureExitsForLocation(carved, { ...chamberLoc, links: [] }, allLocations);
  check("stale auto-exit removed when the link is deleted", unlinked.changed && !unlinked.layout.exits.some((e) => e.id.startsWith("auto-exit-")));

  // syncMapDoors writes scene files into the (temp) data dir.
  await syncMapDoors(allLocations);
  const scenesDir = path.join(dataDir, "scenes");
  check("syncMapDoors creates the chamber scene file", existsSync(path.join(scenesDir, "chamber.json")));
  check("syncMapDoors creates the hall scene file", existsSync(path.join(scenesDir, "hall.json")));
  check("syncMapDoors skips locations with no links", !existsSync(path.join(scenesDir, "pit.json")));
  const chamberFile = JSON.parse(await readFile(path.join(scenesDir, "chamber.json"), "utf8")) as Record<string, unknown>;
  const chamberParsed = parseLayout(chamberFile);
  check("written chamber scene parses", chamberParsed !== null);
  check("chamber scene has a door to the hall", chamberParsed?.exits.some((e) => e.to === "hall") ?? false);
  const hallFile = JSON.parse(await readFile(path.join(scenesDir, "hall.json"), "utf8")) as Record<string, unknown>;
  check("hall scene has a door back to the chamber", parseLayout(hallFile)?.exits.some((e) => e.to === "chamber") ?? false);

  // --- 2. libraries: monsters, clues, hotspot placement ---

  const saved = await saveMonster({ name: "Goblin King!", hp: "42", ac: "broken", damageDice: "nope", xp: "abc" });
  check("monster id slugified from name", saved?.id === "goblin-king");
  check("numeric string coerced to number", saved?.hp === 42);
  check("non-numeric ac falls back to the default", saved?.ac === 15);
  check("bad damage dice fall back to [1,6]", JSON.stringify(saved?.damageDice) === "[1,6]");
  check("non-numeric xp falls back to the default", saved?.xp === 100);
  check("saveMonster rejects empty input", (await saveMonster({})) === null);
  let monsters = await listMonsters();
  check("saved monster appears in the list", monsters.some((m) => m.id === "goblin-king" && m.hp === 42));

  const updated = await saveMonster({ id: "goblin-king", name: "Goblin King", hp: 99 }, "goblin-king");
  monsters = await listMonsters();
  check("monster update overwrites in place (no duplicate)", updated?.id === "goblin-king" && monsters.filter((m) => m.id === "goblin-king").length === 1);
  check("monster update round-trips hp", monsters.find((m) => m.id === "goblin-king")?.hp === 99);
  check("deleting the monster succeeds", await deleteMonster("goblin-king"));
  check("deleted monster is gone from the list", !(await listMonsters()).some((m) => m.id === "goblin-king"));
  check("deleting a missing monster fails", !(await deleteMonster("goblin-king")));

  check("admin mystery list finds the seeded mystery", (await listMysteriesForAdmin()).some((m) => m.id === "test-mystery"));
  check("saveClue rejects an unknown mystery", (await saveClue("no-such-mystery", "x", {})) === null);
  const clue = await saveClue("test-mystery", "Torn Ledger Page", {
    name: "Torn Ledger Page",
    description: CLUE_SECRET,
    location: "chamber",
    tagsText: "paper, document",
  });
  check("clue id slugified", clue?.id === "torn-ledger-page");
  check("tags parsed from tagsText", JSON.stringify(clue?.tags) === '["paper","document"]');
  check("clue carries its mystery title", clue?.mysteryTitle === "Test Mystery");
  let clues = await listClues();
  check("saved clue appears in the list once", clues.filter((c) => c.id === "torn-ledger-page").length === 1);

  await saveClue("test-mystery", "torn-ledger-page", { name: "Torn Ledger Page", description: CLUE_SECRET, location: "hall", tags: ["paper"] });
  clues = await listClues();
  const updatedClue = clues.find((c) => c.id === "torn-ledger-page");
  check("clue update does not duplicate", clues.filter((c) => c.id === "torn-ledger-page").length === 1);
  check("clue update round-trips", updatedClue?.location === "hall" && JSON.stringify(updatedClue?.tags) === '["paper"]');

  // Placement: unknown rooms / bad kinds are rejected outright.
  check("placement rejects an unknown room", (await placeHotspot({ roomId: "nowhere", kind: "clue", refId: "x" })) === null);
  check(
    "placement rejects an unknown hotspot kind",
    (await placeHotspot({ roomId: "chamber", kind: "item" as unknown as SceneHotspot["kind"], refId: "x" })) === null,
  );

  const placed = await placeHotspot({ roomId: "chamber", kind: "clue", refId: "torn-ledger-page", label: "Torn Page" });
  check("clue hotspot placed into the chamber", placed !== null);
  if (placed) {
    check("placed hotspot keeps kind/refId", placed.hotspot.kind === "clue" && placed.hotspot.refId === "torn-ledger-page");
    const sceneText = await readFile(path.join(scenesDir, "chamber.json"), "utf8");
    check("scene file contains the new hotspot", sceneText.includes(placed.hotspot.id));
    check("scene file does not embed the clue secret", !sceneText.includes(CLUE_SECRET));
    const loaded = await loadSceneLayout("chamber");
    check("hotspot survives a reload", loaded?.hotspots.some((h) => h.id === placed.hotspot.id) ?? false);
    if (loaded) {
      const projected = JSON.stringify(publicSceneLayout(loaded));
      check("projected layout does not contain the clue secret", !projected.includes(CLUE_SECRET));
    }
    check("hotspot label is clue-secret-free", !placed.hotspot.label.includes(CLUE_SECRET));
    check("hotspot prompt is clue-secret-free", !(placed.hotspot.prompt ?? "").includes(CLUE_SECRET));

    const afterRemove = await removeHotspot("chamber", placed.hotspot.id);
    check("removeHotspot drops the hotspot", afterRemove !== null && !afterRemove.hotspots.some((h) => h.id === placed.hotspot.id));
    const reloaded = await loadSceneLayout("chamber");
    check("hotspot removal persists to disk", reloaded !== null && !reloaded.hotspots.some((h) => h.id === placed.hotspot.id));
  }
  check("removeHotspot rejects an unknown room", (await removeHotspot("no-such-room", "hs-x")) === null);

  check("deleting the clue succeeds", await deleteClue("test-mystery", "torn-ledger-page"));
  check("deleted clue is gone from the list", !(await listClues()).some((c) => c.id === "torn-ledger-page"));
  check("deleting a missing clue fails", !(await deleteClue("test-mystery", "torn-ledger-page")));
  check("deleting from a missing mystery fails", !(await deleteClue("no-such-mystery", "x")));

  // --- 3. sprites: validation, slugification, routes, deletion ---

  const atLimit = "data:image/png;base64," + "A".repeat(349_978); // exactly 350_000 chars
  const overLimit = atLimit + "AA"; // over MAX_FRAME_LEN
  const sprite = await saveCustomSprite({
    id: "Frost Golem!",
    name: "Frost Golem",
    width: 40,
    height: 40,
    playable: true,
    fps: 120,
    frames: {
      idle: "data:image/png;base64,AAAA", // valid
      walkA: "https://evil.example/frame.png", // not a data URL
      walkB: "data:text/plain;base64,AAAA", // not an image
      sideIdle: overLimit, // oversized
      sideA: atLimit, // exactly at the limit
    },
  });
  check("sprite id slugified", sprite?.id === "frost-golem");
  check("valid frame kept", sprite?.frames.idle !== undefined);
  check("http frame rejected", sprite?.frames.walkA === undefined);
  check("non-image data URL rejected", sprite?.frames.walkB === undefined);
  check("oversized frame rejected", sprite?.frames.sideIdle === undefined);
  check("frame at MAX_FRAME_LEN kept", (sprite?.frames.sideA ?? "").length === 350_000);
  check("sprite 'routes' id refused via forceId", (await saveCustomSprite({ name: "Routes" }, "routes")) === null);
  check("sprite 'routes' id refused via payload", (await saveCustomSprite({ id: "routes" })) === null);
  check("normalizeCustomSprite refuses 'routes'", normalizeCustomSprite({ id: "routes" }) === null);
  check("slugifySpriteId slugifies and trims", slugifySpriteId("  Frost Golem!  ") === "frost-golem");
  check("slugifySpriteId returns empty for symbols", slugifySpriteId("!!!") === "");

  const catalog = await loadSpriteCatalog();
  check("catalog lists the saved sprite", catalog.sprites.some((s) => s.id === "frost-golem"));
  check("routes.json is not treated as a sprite", catalog.sprites.every((s) => s.id !== "routes"));

  const routes = await saveSpriteRoutes({
    npcs: { "Inn Keeper": "Frost Golem!" },
    monsters: { goblin: "" },
    races: { Elf: 5 },
  });
  check("route targets slugified", routes.npcs["Inn Keeper"] === "frost-golem");
  check("empty route value dropped", !("goblin" in routes.monsters));
  check("non-string route value dropped", !("Elf" in routes.races));
  const routed = await loadSpriteCatalog();
  check("routes round-trip through disk", routed.routes.npcs["Inn Keeper"] === "frost-golem");

  check("sprite deletion succeeds", await deleteCustomSprite("Frost Golem!"));
  const afterDelete = await loadSpriteCatalog();
  check("deleted sprite is gone from the catalog", !afterDelete.sprites.some((s) => s.id === "frost-golem"));
  check("routes referencing a deleted sprite are cleaned up", afterDelete.routes.npcs["Inn Keeper"] === undefined);
  check("deleting a missing sprite fails", !(await deleteCustomSprite("frost-golem")));
  check("deleting the reserved 'routes' id fails", !(await deleteCustomSprite("routes")));

  // --- 4. projection safety: every scene layout in the temp data dir ---

  const sceneFiles = (await readdir(scenesDir)).filter((f) => f.endsWith(".json"));
  check("temp data dir holds scene layouts", sceneFiles.length >= 2);
  for (const file of sceneFiles) {
    const id = path.basename(file, ".json");
    const layout = await loadSceneLayout(id);
    check(`layout "${id}" loads`, layout !== null);
    if (!layout) continue;
    const rawText = await readFile(path.join(scenesDir, file), "utf8");
    check(`scene file "${file}" does not embed the clue secret`, !rawText.includes(CLUE_SECRET));

    const dirty = {
      ...layout,
      notes: "DM-ONLY-TOP-LEVEL-NOTE",
      // guarantee at least one hotspot so the dmNote check can never be vacuous
      hotspots: [
        ...layout.hotspots,
        { id: "hs-smuggle", kind: "sign", x: 10, y: 10, label: "Smuggled", dmNote: "DM-ONLY-HOTSPOT-NOTE" },
      ],
    } as unknown as SceneLayout;
    const pub = publicSceneLayout(dirty) as unknown as Record<string, unknown>;
    const pubHotspots = pub.hotspots as Record<string, unknown>[];
    check(`projection of "${id}" keeps its id`, pub.id === layout.id);
    check(`projection of "${id}" drops top-level notes`, !("notes" in pub));
    check(`projection of "${id}" drops smuggled DM text`, !JSON.stringify(pub).includes("DM-ONLY-"));
    check(
      `projection of "${id}" drops hotspot dmNote`,
      pubHotspots.some((h) => h.id === "hs-smuggle") && pubHotspots.every((h) => !("dmNote" in h)),
    );
  }
  // parseLayout (used by the admin PUT route) is also a field whitelist.
  const parsedDirty = parseLayout({ id: "smuggled", name: "Smuggled", notes: "DM-ONLY", dmNote: "DM-ONLY", light: 0.5 });
  check("parseLayout keeps valid fields", parsedDirty?.id === "smuggled" && parsedDirty?.light === 0.5);
  check(
    "parseLayout drops unknown top-level fields",
    parsedDirty !== null && !("notes" in parsedDirty) && !("dmNote" in parsedDirty),
  );

  // --- 5. route-level: admin auth (401 / 403 / 200) ---

  const app = new Hono();
  adminRoutes(app);
  const adminFetch = async (
    pathname: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    return await app.fetch(
      new Request(`http://127.0.0.1${pathname}`, {
        method: opts.method ?? "GET",
        headers,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      }),
    );
  };

  check("unauthenticated admin read is 401", (await adminFetch("/api/admin/monsters")).status === 401);
  check("unauthenticated world builder is 401", (await adminFetch("/api/admin/world")).status === 401);
  check("unauthenticated admin write is 401", (await adminFetch("/api/admin/monsters", { method: "POST", body: { name: "Nope" } })).status === 401);

  const { user: adminUser, token: adminToken } = await registerUser("test-admin", "test-pass");
  check("ADMIN_USERS grants admin on registration", adminUser.admin === true);
  const { user: plainUser, token: plainToken } = await registerUser("plain-user", "test-pass");
  check("other users are not admin", plainUser.admin !== true);

  check("non-admin token gets 403", (await adminFetch("/api/admin/monsters", { token: plainToken })).status === 403);
  check("non-admin write gets 403", (await adminFetch("/api/admin/monsters", { method: "POST", token: plainToken, body: { name: "Nope" } })).status === 403);
  check("garbage bearer token gets 401", (await adminFetch("/api/admin/monsters", { token: "not-a-real-token" })).status === 401);

  const adminRead = await adminFetch("/api/admin/monsters", { token: adminToken });
  check("admin read succeeds", adminRead.status === 200);
  const adminReadBody = (await adminRead.json()) as { monsters: { id: string }[] };
  check("admin read returns a monster list", Array.isArray(adminReadBody.monsters));

  const adminWrite = await adminFetch("/api/admin/monsters", { method: "POST", token: adminToken, body: { name: "HTTP Horror", hp: 12 } });
  check("admin can create a monster over HTTP", adminWrite.status === 200);
  check("HTTP-created monster is persisted", (await listMonsters()).some((m) => m.id === "http-horror"));

  const sceneRead = await adminFetch("/api/admin/scenes/chamber", { token: adminToken });
  check("admin can read a scene layout", sceneRead.status === 200);
  const sceneBody = (await sceneRead.json()) as { layout?: { exits?: unknown[] } };
  check("scene read returns the layout with its exits", Array.isArray(sceneBody.layout?.exits));

  // Validation runs before any write: unknown exit targets and duplicate ids 400.
  const badExitPut = await adminFetch("/api/admin/scenes/chamber", {
    method: "PUT",
    token: adminToken,
    body: { id: "chamber", name: "Test Chamber", size: { width: 960, height: 624 }, floor: {}, walls: [], props: [], hotspots: [], exits: [{ id: "e1", to: "nowhere", x: 0, y: 0, w: 10, h: 10, label: "x" }] },
  });
  check("scene PUT rejects an unknown exit target", badExitPut.status === 400);
  const dupPut = await adminFetch("/api/admin/scenes/chamber", {
    method: "PUT",
    token: adminToken,
    body: { id: "chamber", name: "Test Chamber", size: { width: 960, height: 624 }, floor: {}, walls: [], hotspots: [], exits: [], props: [{ id: "p1", kind: "crate", x: 1, y: 1 }, { id: "p1", kind: "crate", x: 2, y: 2 }] },
  });
  check("scene PUT rejects duplicate prop/hotspot ids", dupPut.status === 400);
  const unauthScenePut = await adminFetch("/api/admin/scenes/chamber", {
    method: "PUT",
    body: { id: "chamber", name: "Test Chamber", size: { width: 960, height: 624 }, floor: {}, walls: [], props: [], hotspots: [], exits: [] },
  });
  check("unauthenticated scene write is 401", unauthScenePut.status === 401);
} finally {
  await rm(dataDir, { recursive: true, force: true });
}

if (failures.length) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  console.error(`\ntest-admin: ${failures.length} failure(s)`);
  process.exitCode = 1;
} else {
  console.log("test-admin: ok — admin routes, libraries, doorway carving, sprite validation and layout projections hold");
}
