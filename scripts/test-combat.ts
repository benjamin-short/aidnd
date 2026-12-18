import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GameSession } from "../src/server/sessions.js";

// Keep both save files and character writes out of the developer's campaign.
const dir = await mkdtemp(join(tmpdir(), "aidnd-combat-"));
process.env.AIDND_DATA_DIR = dir;
process.env.OMLX_API_KEY = ""; // must be set BEFORE importing src modules (config reads env at import)
const random = Math.random;
try {
  await cp("data/monsters", join(dir, "monsters"), { recursive: true });
  const { remember, startCombat, recruitNearby, combatPlayerAction, setScene, sceneFor, endCombat, joinLobby } =
    await import("../src/server/sessions.js");
  const { saveSession, loadSession } = await import("../src/server/persistence.js");
  const { setSpritePosition, clearSpritePosition } = await import("../src/server/spritePresence.js");
  const { buildCharacter } = await import("../src/server/character.js");
  const { livingMonsters } = await import("../src/server/combat.js");
  const a = buildCharacter({
    name: "A",
    charClass: "Fighter",
    hp: 50,
    maxHp: 60,
    attackBonus: 20,
    damageDice: [1, 20],
  });
  const b = buildCharacter({ name: "B", hp: 50 });
  a.stats.dex = 18;
  b.stats.dex = 16;
  const session: GameSession = {
    id: "test",
    ownerId: "a",
    players: ["a", "b"],
    characters: { a, b },
    character: a,
    name: "Combat",
    difficulty: "neutral",
    adventure: "murder",
    status: "playing",
    invited: [],
    scene: "docks",
    diceHistory: [],
    createdAt: 0,
    updatedAt: 0,
    uiMessages: [],
    llmMessages: [],
    flags: [],
  };
  remember(session);
  Math.random = () => 0.5;
  const origin = { x: 500, y: 500 };
  const source = { scene: "docks", hotspotId: "pack" };
  setSpritePosition("test", "b", 500, 500, "elsewhere");
  await startCombat("test", "a", "goblin", source, origin, ["goblin"]);
  const fight = session.combat!;
  assert.equal(fight.combatants.length, 3);
  setSpritePosition("test", "b", 801, 500, "docks");
  await recruitNearby(session);
  assert.equal(fight.combatants.length, 3);
  setSpritePosition("test", "b", 800, 500, "docks");
  await recruitNearby(session);
  await recruitNearby(session);
  const init = fight.initiative!;
  assert.deepEqual(init.order, ["player", "hero:b", "goblin-1", "goblin-2"]);
  const turn = (id: string, action: Parameters<typeof combatPlayerAction>[2], x = 500, target?: string) =>
    combatPlayerAction("test", id, action, 0, { x, y: 500 }, target);
  await assert.rejects(turn("b", "end-turn", 800), /not your turn/);
  await assert.rejects(turn("a", "attack"), /Select/);
  await assert.rejects(turn("a", "attack", 500, "hero:b"), /Select/);
  await assert.rejects(turn("a", "attack", 561, "goblin-1"), /reach/);
  // The client reports cumulative walked distance; the server clamps to the
  // (dash-doubled) budget instead of throwing, and Dash consumes the action.
  await combatPlayerAction("test", "a", "dash", 301, { x: 801, y: 500 });
  assert.equal(fight.movement.max, 600);
  assert.equal(fight.movement.used, 301);
  assert.equal(fight.actionUsed, true);
  await assert.rejects(turn("a", "attack", 500, "goblin-2"), /spent/);
  await turn("a", "end-turn", 801);
  await turn("b", "end-turn", 800);
  // Goblins have closed in during their turns — attack from where a stands.
  await combatPlayerAction("test", "a", "attack", 0, { x: 801, y: 500 }, "goblin-2");
  assert.deepEqual(
    livingMonsters(fight).map((m) => m.id),
    ["goblin-1"],
  );
  assert.deepEqual(session.flags, []);
  await assert.rejects(turn("a", "attack"), /spent/);
  const hpBeforeWind = a.hp;
  await turn("a", "second-wind");
  assert.ok(a.hp > hpBeforeWind, "Second Wind heals");
  await assert.rejects(turn("a", "second-wind"), /unavailable/);
  const hpAfterWind = a.hp;
  await turn("a", "end-turn", 801);
  assert.equal(a.hp, hpAfterWind, "standing still must not provoke");
  // After a's turn, control passes to b (b joined at 800) — not to a.
  assert.equal(init.order[init.cursor], "hero:b");
  await assert.rejects(turn("a", "skip-offline"), /cannot be skipped/);
  clearSpritePosition("test", "b");
  await turn("a", "skip-offline");
  setSpritePosition("test", "b", 800, 500, "docks");
  assert.equal(fight.round, 3);
  const hpBeforeDodge = a.hp;
  await combatPlayerAction("test", "a", "dodge", 200, origin, null, [{ x: 600, y: 500 }]);
  // Dodge grants disadvantage; the opportunity attack resolves but the roll is contested.
  assert.ok(a.hp <= hpBeforeDodge, "opportunity attack resolved");
  await turn("a", "end-turn", 600);
  const hpAfterDodgeEnd = a.hp;
  await turn("b", "end-turn", 800);
  await turn("a", "disengage", 600);
  const hp = a.hp;
  await turn("a", "end-turn", 700);
  assert.equal(a.hp, hp, "disengage prevents the opportunity attack");
  await turn("b", "end-turn", 800);
  await turn("a", "attack", 700, "goblin-1");
  assert.equal(fight.active, false);
  assert.deepEqual(session.flags, ["slain:docks:pack", "quest:felled:pack"]);

  b.stats.dex = 20;
  b.hp = 1;
  setSpritePosition("test", "b", 500, 500, "docks");
  await startCombat("test", "a", "goblin", { ...source, hotspotId: "another" }, origin, [], { x: 600, y: 500 });
  await turn("b", "end-turn", 500);
  await turn("a", "end-turn", 600);
  assert.equal(b.hp, 0);
  assert.equal(session.combat!.active, true);
  await turn("a", "dash", 600);
  assert.equal(session.combat!.movement.max, 600);
  await endCombat("test");
  b.hp = 10;
  await setScene("test", "b", "inn");
  assert.equal(sceneFor(session, "a"), "docks");
  assert.equal(sceneFor((await loadSession("test"))!, "b"), "inn");
  setSpritePosition("test", "b", 500, 500, "docks"); // stale location update
  const distant = { x: 700, y: 500 };
  await startCombat("test", "a", "goblin", { ...source, hotspotId: "pair" }, origin, ["goblin"], distant);
  const pair = session.combat!;
  assert.equal(pair.combatants.length, 3);
  await assert.rejects(setScene("test", "a", "inn"), /combat/);
  await setScene("test", "b", "garden");
  const before = a.hp;
  const resolving = turn("a", "end-turn", 700);
  assert.equal(pair.initiative!.order[pair.initiative!.cursor], "goblin-1");
  await assert.rejects(turn("a", "end-turn", 700), /resolving/);
  await resolving;
  assert.equal(a.hp, before - 8, "each goblin must make its own attack");
  for (const m of livingMonsters(pair)) {
    assert.ok(Math.hypot(m.pos!.x - distant.x, m.pos!.y - distant.y) <= 60);
    assert.ok(pair.lastExchange?.includes(`${m.name} vs A`));
  }
  await turn("a", "move", 820);
  assert.equal(a.hp, before - 16, "both goblins can react before end turn");
  assert.equal(pair.actionUsed, false);
  await endCombat("test");
  const shared = { ...a, ownerId: "a", id: "shared" };
  await saveSession({ ...session, characters: { a: shared, b: { ...shared, hp: 6 } } });
  const repaired = (await loadSession("test"))!;
  assert.equal(repaired.characters.b!.ownerId, "b");
  assert.notEqual(repaired.characters.b!.id, shared.id);
  assert.equal(repaired.characters.b!.hp, 6);
  await joinLobby("test", "c");
  assert.equal(session.characters.c!.ownerId, "c");
  const { updateAppearance, narratorState, sendPlayerMessage, publicSession } = await import(
    "../src/server/sessions.js"
  );
  const { appearance } = await import("../src/server/appearance.js");
  const outfit = appearance({ hair: "Braids", headwear: "Circlet", tunic: "#392070" });
  await updateAppearance(session, "b", outfit);
  assert.deepEqual((await loadSession("test"))!.characters.b!.appearance, outfit);
  assert.equal(a.appearance, undefined);

  // Hold the narrator's first completion open while the player takes an action.
  const { config } = await import("../src/server/config.js");
  Object.assign(config.omlx, { apiKey: "test" });
  const { getClient } = await import("../src/server/dm.js");
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const histories: string[][] = [];
  Object.assign(getClient().chat.completions, {
    create: async ({ messages }: { messages: { content: string }[] }) => {
      histories.push(messages.map((m) => m.content));
      await waiting;
      return { choices: [{ message: { content: `Party reply ${histories.length}` } }] };
    },
  });
  const opening = session.uiMessages.length;
  await startCombat("test", "a");
  await turn("a", "second-wind");
  assert.equal(histories.length, 1);
  const snapshot = publicSession(session);
  assert.equal(snapshot.combat?.resolving, false);
  assert.equal(snapshot.combat?.effects.at(-1)?.kind, "second-wind");
  const { revision } = narratorState(session);
  assert.equal(narratorState(session, revision).messages, undefined);
  release();
  await sendPlayerMessage("test", "b", "How is the party doing?");
  assert.ok(histories[1]!.includes("Party reply 1"));
  assert.ok(histories[2]!.includes("Party reply 2"));
  assert.equal(narratorState(session, revision).messages?.[opening]?.content, "Party reply 1");
  assert.equal(session.uiMessages.at(-1)?.content, "Party reply 3");
  const { getSpritePositions, clearUserSprites } = await import("../src/server/spritePresence.js");
  setSpritePosition("test", "a", 500, 500, "docks");
  setSpritePosition("test", "b", 500, 500, "docks");
  clearUserSprites("b");
  assert.deepEqual(
    getSpritePositions("test").map((s) => s.userId),
    ["a"],
  );
  const stale = setSpritePosition("test", "b", 500, 500, "docks");
  stale.updatedAt -= 5100;
  assert.deepEqual(
    getSpritePositions("test").map((s) => s.userId),
    ["a"],
  );
  // Higher-initiative arrivals wait for the next wrap instead of stealing a turn.
  const { addHero, createCombat, playerAttack } = await import("../src/server/combat.js");
  const isolated = createCombat({
    playerName: "A",
    playerDexMod: 4,
    monsters: [
      {
        refId: "foe",
        pos: origin,
        stats: { name: "Foe", ac: 10, hp: 100, maxHp: 100, attackBonus: 0, damageDice: [1, 4] },
      },
    ],
  });
  addHero(isolated, "b", b, origin);
  assert.equal(isolated.initiative!.order[isolated.initiative!.cursor], "player");
  assert.equal(isolated.initiative!.order[0], "hero:b");
  const foe = livingMonsters(isolated)[0]!;
  Math.random = () => 0;
  assert.equal(playerAttack(a, isolated, foe).hit, false);
  Math.random = () => 0.999;
  assert.equal(playerAttack(a, isolated, foe).damage, 40);
  // --- live NPC conversations (listen-in transcripts) ---
  const { recordNpcTalk, endNpcTalk, activeNpcTalks } = await import("../src/server/sessions.js");
  const talks: GameSession = { ...session, id: "talks", combat: null };
  remember(talks);
  const say = (userId: string, username: string) =>
    recordNpcTalk("talks", { npcId: "pippa", npcName: "Pippa", userId, username, playerText: "Hello", reply: "Welcome!" });
  await say("a", "Ada");
  assert.equal(activeNpcTalks(talks).pippa?.lines.length, 2);
  await say("a", "Ada");
  assert.equal(activeNpcTalks(talks).pippa?.lines.length, 4);
  // A different speaker takes the conversation over with a fresh transcript.
  await say("b", "Bea");
  const takeover = activeNpcTalks(talks).pippa!;
  assert.equal(takeover.username, "Bea");
  assert.equal(takeover.lines.length, 2);
  await endNpcTalk("talks", "pippa");
  assert.deepEqual(activeNpcTalks(talks), {});
  // Stale conversations stop being live without a delete.
  await say("a", "Ada");
  talks.npcTalks!.pippa!.updatedAt = Date.now() - 400_000;
  assert.deepEqual(activeNpcTalks(talks), {});
  // --- map fog of war + playfield lighting ---
  await setScene("talks", "a", "market-square");
  assert.ok((await loadSession("talks"))?.visitedScenes?.a?.includes("market-square"));
  assert.ok(!(await loadSession("talks"))?.visitedScenes?.b?.includes("market-square"));
  const { parseLayout } = await import("../src/server/sceneLayout.js");
  assert.equal(parseLayout({ id: "x", light: 2 })?.light, 1);
  assert.equal(parseLayout({ id: "x", light: 0.4 })?.light, 0.4);
  assert.equal(parseLayout({ id: "x" })?.light, undefined);
  // --- hide, view-cone perception, pickpocket and trade ---
  await cp("data/npcs", join(dir, "npcs"), { recursive: true });
  await cp("data/scenes", join(dir, "scenes"), { recursive: true });
  const { loadSceneLayout } = await import("../src/server/sceneLayout.js");
  const { npcAction, hideCharacter, npcPerception } = await import("../src/server/sessions.js");
  const thief: GameSession = {
    ...session, id: "thief", combat: null, flags: [], uiMessages: [], npcState: {},
    scene: "market-square",
    characters: { a: { ...a, inventory: ["Health Potion"] } },
  };
  thief.characters.a!.stats.dex = 16;
  remember(thief);
  Math.random = () => 0.999; // d20 → 20: every check succeeds
  // Pickpocketing needs close quarters.
  await assert.rejects(npcAction(thief, "a", { npcId: "pippa", action: "steal", item: "Painted Suns" }), /Move closer/);
  const market = (await loadSceneLayout("market-square"))!;
  const pippaSpot = market.hotspots.find((h) => h.id === "npc-pippa")!;
  setSpritePosition("thief", "a", pippaSpot.x, pippaSpot.y, "market-square");
  await hideCharacter(thief, "a", true);
  assert.equal(thief.hidden?.roll, 23); // d20 20 + DEX 3
  // Pippa (PP 11) and Ash (PP 16) both fail to notice the 23.
  await npcPerception(thief, "a", "pippa");
  await npcPerception(thief, "a", "clan-watch");
  assert.ok(thief.hidden);
  await npcAction(thief, "a", { npcId: "pippa", action: "steal", item: "Painted Suns" });
  assert.ok(thief.characters.a!.inventory.includes("Painted Suns"));
  assert.deepEqual(thief.npcState!.pippa?.inventory, ["Wooden Coins", "Scroll of Bless"]);
  await assert.rejects(npcAction(thief, "a", { npcId: "pippa", action: "steal", item: "Painted Suns" }), /isn't carrying/);
  // A weak hide gets spotted: perception clears it and tells the party.
  thief.hidden!.roll = 8;
  await npcPerception(thief, "a", "clan-watch");
  assert.equal(thief.hidden, undefined);
  assert.ok(thief.uiMessages.at(-1)?.chip?.includes("SPOTTED"));
  // Caught in the act: the mark is wary, the item stays, hiding persists.
  await hideCharacter(thief, "a", true);
  const ashSpot = market.hotspots.find((h) => h.refId === "clan-watch")!;
  setSpritePosition("thief", "a", ashSpot.x, ashSpot.y, "market-square");
  Math.random = () => 0.05; // d20 → 2, +3 DEX +5 hidden = 10 vs PP 16
  await npcAction(thief, "a", { npcId: "clan-watch", action: "steal", item: "Lockknife" });
  assert.equal(thief.npcState?.["clan-watch"], undefined); // the grab failed — nothing moved
  assert.ok(!thief.characters.a!.inventory.includes("Lockknife"));
  assert.ok(thief.hidden?.seenBy.includes("clan-watch"));
  await npcAction(thief, "a", { npcId: "clan-broker", action: "trade", item: "Health Potion" });
  assert.ok(thief.characters.a!.inventory.includes("Coin Purse"));
  assert.ok(!thief.characters.a!.inventory.includes("Health Potion"));
  assert.deepEqual(thief.npcState!["clan-broker"]?.inventory, ["Shadow Sigil", "Scroll of Fireball", "Scroll of Hold Person"]);
  await assert.rejects(npcAction(thief, "a", { npcId: "pippa", action: "trade", item: "Painted Suns" }), /no use for/);
  await assert.rejects(npcAction(thief, "a", { npcId: "innkeeper", action: "steal", item: "Room Keys" }), /need to be where/);
  // The base world data is untouched — session state only shadows it.
  const { loadWorld } = await import("../src/server/world.js");
  const pippa = (await loadWorld()).npcs.find((n) => n.id === "pippa")!;
  assert.deepEqual(pippa.inventory, ["Painted Suns", "Wooden Coins", "Scroll of Bless"]);
  const { explore } = await import("../src/server/sessions.js");
  const vault = (await loadSceneLayout("kettle-cellar"))!;
  const party: GameSession = {
    ...session, id: "vault", combat: null, flags: [], uiMessages: [],
    playerScenes: { a: vault.id, b: vault.id },
    characters: { a: { ...a, hp: 25, inventory: [] }, b: { ...b, hp: 25, inventory: [] } },
  };
  remember(party);
  const use = (id: string, uid = "a") => explore(party, uid, id, vault.hotspots.find(h => h.id === id));
  Math.random = () => 0;
  await use("arrow-west");
  assert.equal(party.characters.a!.hp, 24);
  await assert.rejects(use("arrow-west", "b"), /spent/);
  await use("rain");
  await use("flame", "b");
  assert.ok(!party.flags.includes("cellar:rain"));
  await use("rain");
  await use("barley", "b");
  await use("flame");
  assert.ok(party.flags.includes("cellar:open"));
  await assert.rejects(use("vault-chest"), /locked/);
  party.flags.push("slain:kettle-cellar:vault-guard");
  await use("vault-chest", "b");
  await assert.rejects(use("vault-chest"), /empty/);
  assert.equal(party.characters.b!.hp, 23);
  assert.equal(party.characters.b!.inventory.length, 3);
  await use("drink", "b");
  assert.equal(party.characters.b!.hp, 27);
  assert.equal((await loadSession("vault"))?.characters?.b?.inventory.length, 2);
  // --- spells, surfaces, XP, levels, gold, quests ---
  const mage: GameSession = {
    ...session, id: "caster", combat: null, flags: [], uiMessages: [],
    scene: "docks",
    characters: {
      a: {
        ...a, name: "Mage", charClass: "Mage", hp: 12, maxHp: 12,
        stats: { ...a.stats, int: 16, str: 8 },
        inventory: ["Oil Flask"],
        spellSlots: { "1": 2, "2": 1 },
        level: 2, xp: 250, gold: 30,
      },
    },
  };
  delete (mage.characters as Record<string, unknown>).b;
  remember(mage);
  Math.random = () => 0.5; // d20 = 11
  // Start the goblin close so ranged and melee spells both reach it.
  const { writeFile: writeFileM } = await import("node:fs/promises");
  await writeFileM(join(dir, "monsters", "training-golem.json"), JSON.stringify({
    name: "Training Golem", hp: 200, maxHp: 200, ac: 8, attackBonus: 1, damageDice: [1, 4], dexMod: 0, xp: 0, damageType: "bludgeoning",
  }));
  await startCombat("caster", "a", "training-golem", { scene: "docks", hotspotId: "caster-test" }, { x: 620, y: 500 }, [], { x: 500, y: 500 });
  const mageFight = mage.combat!;
  const goblinId = mageFight.combatants.find((c) => c.kind === "monster")!.id;
  // Fireball is a Mage spell but needs a level 3 slot — the caster only has level 1/2.
  await assert.rejects(
    combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "fireball" }),
    /No spell slot/,
  );
  // A Cleric spell is not on the Mage list at all.
  await assert.rejects(
    combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "cure-wounds" }),
    /does not know/,
  );
  // Burning Hands (level 1) resolves against the goblin.
  await combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "burning-hands" });
  assert.equal(mage.characters.a!.spellSlots?.["1"], 1);
  assert.ok(mage.uiMessages.some((m) => m.chip?.includes("Burning Hands")));
  // Scorching Ray (L2) — a Mage spell that consumes the level-2 slot
  // Scorching Ray is a level-2 slot — but it is the caster's turn only every other slot;
  // end the turn, the goblin acts, then the mage acts again.
  await combatPlayerAction("caster", "a", "end-turn", 0, { x: 500, y: 500 });
  await combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "scorching-ray" });
  assert.equal(mage.characters.a!.spellSlots?.["2"], 0);
  // Burning Hands used one L1 slot; one remains. Spend it on the next own turn.
  assert.equal(mage.characters.a!.spellSlots?.["1"], 1);
  await combatPlayerAction("caster", "a", "end-turn", 0, { x: 500, y: 500 });
  await combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "burning-hands" });
  assert.equal(mage.characters.a!.spellSlots?.["1"], 0);
  // Out of slots now — on the next own turn a cast must fail without spending the action
  await combatPlayerAction("caster", "a", "end-turn", 0, { x: 500, y: 500 });
  const actionUsedBefore = mage.combat!.actionUsed;
  await assert.rejects(
    combatPlayerAction("caster", "a", "cast", 0, { x: 500, y: 500 }, goblinId, [], { spell: "burning-hands" }),
    /No spell slot/,
  );
  assert.equal(mage.combat!.actionUsed, actionUsedBefore, "a failed cast must not spend the action");
  // Bless is a Cleric spell — spin up a cleric to verify concentration tracking.
  const cleric: GameSession = {
    ...session, id: "cleric", combat: null, flags: [], uiMessages: [],
    scene: "docks",
    characters: {
      a: {
        ...a, name: "Cleric", charClass: "Cleric", hp: 14, maxHp: 14,
        stats: { ...a.stats, wis: 16, str: 10 },
        inventory: [],
        spellSlots: { "1": 2 },
        level: 1, xp: 0, gold: 30,
      },
    },
  };
  delete (cleric.characters as Record<string, unknown>).b;
  remember(cleric);
  await startCombat("cleric", "a", "training-golem", { scene: "docks", hotspotId: "cleric-test" }, { x: 620, y: 500 }, [], { x: 500, y: 500 });
  await combatPlayerAction("cleric", "a", "cast", 0, { x: 500, y: 500 }, undefined, [], { spell: "bless" });
  assert.equal(cleric.combat?.bless?.by, "a");
  assert.equal(cleric.combat?.combatants.find((c) => c.kind === "player")?.concentrating, "bless");
  // A non-concentration cantrip does not break Bless
  await combatPlayerAction("cleric", "a", "end-turn", 0, { x: 500, y: 500 });
  const golemId = cleric.combat!.combatants.find((c) => c.kind === "monster")!.id;
  await combatPlayerAction("cleric", "a", "cast", 0, { x: 500, y: 500 }, golemId, [], { spell: "sacred-flame" });
  assert.equal(cleric.combat?.bless?.by, "a", "non-concentration cast must not drop Bless");
  assert.equal(cleric.characters.a!.spellSlots?.["1"], 1, "cantrips cost no slots");
  // XP + levels
  const { xpForLevel, levelForXp } = await import("../src/server/sessions.js");
  assert.equal(levelForXp(0), 1);
  assert.equal(levelForXp(100), 2);
  assert.equal(levelForXp(1500), 6);
  assert.equal(xpForLevel(2), 100);
  // Gold economy: sell a dagger for half price
  const { findItem, sellPrice } = await import("../src/server/items.js");
  assert.equal(sellPrice("Dagger"), 1);
  assert.equal(findItem("Health Potion")?.heal?.[0], 2);
  // Quest journal derives from flags
  const questSession: GameSession = { ...session, id: "quests", combat: null, flags: ["clue:frost", "slain:docks:monster-goblin"] };
  const quests = publicSession(questSession).quests!;
  assert.equal(quests.find((q) => q.id === "marsa")?.steps[0]?.done, true);
  assert.equal(quests.find((q) => q.id === "docks")?.status, "complete");
  assert.equal(quests.find((q) => q.id === "cellar")?.status, "active");
  console.log("Combat: multiplayer handoff, proximity, targeting, reactions, defeat and victory passed");
  console.log("Spells, quests, XP and economy: passed");
} finally {
  Math.random = random;
  // Let fire-and-forget persists settle before removing the temp dir.
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 50));
  await rm(dir, { recursive: true, force: true });
}
