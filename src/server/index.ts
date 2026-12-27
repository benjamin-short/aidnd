import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import { getOrCreateHero, createCharacter } from "./character.js";
import {
  listRoster,
  loadRosterCharacter,
  saveCharacterToRoster,
} from "./characterStore.js";
import { listSessions, loadCurrentSession, loadSession, deleteSession } from "./persistence.js";
import {
  loadOrRemember,
  findByShareCode,
  publicSession,
  narratorState,
  recruitNearby,
  performAction,
  sendPlayerMessage,
  sendPlayerMessageStream,
  startSession,
  beginSession,
  toggleReady,
  joinLobby,
  inviteToLobby,
  endLobby,
  startCombat,
  combatPlayerAction,
  rollDiceAction,
  setScene,
  updateAppearance,
  explore,
  npcAction,
  hideCharacter,
  npcPerception,
  activeNpcTalks,
  endNpcTalk,
  recordNpcTalk,
  sceneFor,
  restCharacter,
  endCombat,
  discoverClue,
  remember,
} from "./sessions.js";
import { listMysteries, formatMysteryForPlayer, loadMystery, publicMystery } from "./mystery.js";
import { heartbeat, getOnline, setSession as setPresenceSession } from "./presence.js";
import { clearUserSprites, clearSpritePosition, setSpritePosition, getSpritePositions } from "./spritePresence.js";
import { loadSceneLayout, publicSceneLayout } from "./sceneLayout.js";
import type { PlayerCombatAction } from "./combat.js";
import { talkToNpc } from "./npcChat.js";
import { findUserByUsername } from "./auth.js";
import { getAdventure, ADVENTURES } from "./adventures.js";
import { loadWorld, publicWorld } from "./world.js";
import { adminRoutes } from "./admin.js";
import { getDifficultyForAdventure } from "./adventures.js";
import {
  authenticateTokenAsync,
  loginUser,
  logoutToken,
  publicUser,
  registerUser,
} from "./auth.js";

const app = new Hono();

app.use(
  "/api/*",
  cors({
    origin: [
      "http://127.0.0.1:5173",
      "http://localhost:5173",
      "https://dnd.dungeonsofparadisia.com",
      "http://dnd.dungeonsofparadisia.com",
    ],
  }),
);


function isPlayer(session: { ownerId: string | null; players: string[] }, userId: string | null | undefined): boolean {
  if (!userId) return !session.ownerId; // unowned session: anyone can act
  if (session.ownerId === userId) return true;
  return session.players.includes(userId);
}

function bearerToken(c: { req: { header: (n: string) => string | undefined } }): string | undefined {
  const auth = c.req.header("authorization");
  if (!auth) return undefined;
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m?.[1];
}

async function optionalUser(c: { req: { header: (n: string) => string | undefined } }) {
  return authenticateTokenAsync(bearerToken(c));
}

// --- health ---
app.get("/api/health", (c) =>
  c.json({
    ok: true,
    model: config.omlx.model,
    baseUrl: config.omlx.baseUrl,
    hasApiKey: Boolean(config.omlx.apiKey),
  }),
);

app.get("/api/adventures", (c) =>
  c.json({
    adventures: ADVENTURES.map((a) => ({
      id: a.id,
      title: a.title,
      tagline: a.tagline,
      world: a.world,
      scene: a.scene,
      theme: a.theme,
      difficulties: a.difficulties.map((d) => ({
        id: d.id,
        dmName: d.dmName,
        label: d.label,
        tagline: d.tagline,
        level: d.level,
        snark: d.snark,
      })),
    })),
  }),
);

app.get("/api/difficulties", (c) => {
  const adventureId = c.req.query("adventure") ?? "murder";
  const adventure = getAdventure(adventureId);
  return c.json({
    difficulties: adventure.difficulties.map((d) => ({
      id: d.id,
      dmName: d.dmName,
      label: d.label,
      tagline: d.tagline,
      level: d.level,
      snark: d.snark,
    })),
  });
});

// --- auth ---
app.post("/api/auth/register", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const { user, token } = await registerUser(String(body?.username ?? ""), String(body?.password ?? ""));
    return c.json({ token, user: publicUser(user) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const { user, token } = await loginUser(String(body?.username ?? ""), String(body?.password ?? ""));
    return c.json({ token, user: publicUser(user) });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 401);
  }
});

app.get("/api/auth/me", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ user: null });
  return c.json({ user: publicUser(user) });
});

app.post("/api/auth/logout", async (c) => {
  const user = await optionalUser(c);
  if (user) clearUserSprites(user.id);
  const token = bearerToken(c);
  if (token) logoutToken(token);
  return c.json({ ok: true });
});

// --- spells (static catalog) ---
app.get("/api/spells", async (c) => {
  const { SPELLS } = await import("./spells.js");
  const cls = String(c.req.query("class") ?? "").toLowerCase();
  const list = SPELLS.filter((s) => !cls || s.classes.includes(cls as "mage" | "cleric"));
  return c.json({ spells: list });
});

// --- item catalog (static) ---
app.get("/api/items", async (c) => {
  const { ITEMS } = await import("./items.js");
  return c.json({ items: ITEMS });
});

// --- custom sprites catalog (player-safe visuals) ---
app.get("/api/sprites/catalog", async (c) => {
  const { loadSpriteCatalog } = await import("./sprites.js");
  return c.json(await loadSpriteCatalog());
});

// --- world / maps ---
app.get("/api/world", async (c) => {
  const world = await loadWorld();
  return c.json(publicWorld(world));
});

app.get("/api/world/:mapId", async (c) => {
  const world = await loadWorld();
  const pub = publicWorld(world);
  const map = pub.maps.find((m) => m.id === c.req.param("mapId"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  const hub = map.locations.find((l) => l.id === map.hub) ?? null;
  return c.json({
    map,
    hub,
    npcs: pub.npcs.filter((n) => n.location === map.hub || map.locations.some((l) => l.id === n.location)),
    items: pub.items.filter((i) => map.locations.some((l) => l.id === i.location)),
  });
});

// --- character ---
app.get("/api/character", async (c) => {
  const character = await getOrCreateHero();
  return c.json({ character });
});

app.get("/api/characters", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to view your roster" }, 401);
  const roster = await listRoster(user.id);
  return c.json({ characters: roster });
});

app.post("/api/character/create", async (c) => {
  const user = await optionalUser(c);
  const body = await c.req.json().catch(() => ({}));
  try {
    const character = createCharacter({
      appearance: body?.appearance,
      name: String(body?.name ?? "Wanderer"),
      race: typeof body?.race === "string" ? body.race : undefined,
      charClass: typeof body?.class === "string" ? body.class : typeof body?.charClass === "string" ? body.charClass : undefined,
      stats: body?.stats ?? undefined,
    });
    // Save to the user's roster — the character travels with them
    if (user) {
      const saved = await saveCharacterToRoster(user.id, character, user.username);
      return c.json({ character: saved });
    }
    return c.json({ character });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.get("/api/characters/:id", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to view your roster" }, 401);
  const character = await loadRosterCharacter(user.id, c.req.param("id"));
  if (!character) return c.json({ error: "Character not found" }, 404);
  return c.json({ character });
});

// --- export ---
app.get("/api/session/:id/export", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (!isPlayer(session, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const mystery = await loadMystery("marsa-vanily");
  const known = (session.flags ?? []).filter((f) => f.startsWith("clue:")).map((f) => f.slice(5));
  const lines = [
    `# ${session.name} — Case Export`,
    "",
    `Scene: ${session.scene ?? "unknown"}`,
    `Adventure: ${session.adventure} · Difficulty: ${session.difficulty}`,
    "",
    "## Characters",
    ...Object.values(session.characters).map((ch) => `- ${ch.name} (${ch.race} ${ch.charClass}) — HP ${ch.hp}/${ch.maxHp}, AC ${ch.ac}`),
    "",
    "## Mystery",
    mystery ? `${mystery.title} — ${mystery.status}` : "(no mystery)",
    `Clues found: ${known.length}/${mystery?.clues.length ?? 0}`,
    ...(mystery ? mystery.clues.filter((c) => known.includes(c.id)).map((c) => `- ${c.name}: ${c.description}`) : []),
    "",
    "## Messages",
    ...session.uiMessages.slice(-30).map((m) => `${m.role === "user" ? (m.username ?? "You") : "Duke"}: ${m.content}`),
    "",
    "## Dice history",
    ...(session.diceHistory ?? []).slice(-20).map((r) => `${r.label} = ${r.total} (${r.rolls.join(", ")})`),
  ];
  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${session.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-export.txt"`,
    },
  });
});

// --- presence ---
app.post("/api/presence", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to appear online" }, 401);
  const body = await c.req.json().catch(() => ({}));
  const sessionId = typeof body?.sessionId === "string" ? body.sessionId : null;
  heartbeat(user, sessionId);
  return c.json({ ok: true, user: publicUser(user) });
});

app.get("/api/presence", (c) => {
  const online = getOnline();
  return c.json({
    online: online.map((e) => ({
      userId: e.userId,
      username: e.username,
      sessionId: e.sessionId,
      lastSeen: e.lastSeen,
    })),
  });
});

// --- open lobbies ---
app.post("/api/lobbies/join-by-code", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to join a lobby" }, 401);
  const body = await c.req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim().toUpperCase();
  if (!code) return c.json({ error: "code required" }, 400);
  const session = await findByShareCode(code);
  if (!session) return c.json({ error: "No lobby found with that code" }, 404);
  if (session.status === "ended") return c.json({ error: "Lobby has ended" }, 400);
  const characterId = typeof body?.characterId === "string" ? body.characterId : undefined;
  const character = typeof body?.character === "object" && body.character !== null
    ? createCharacter({
        appearance: body.character.appearance,
        name: String(body.character.name ?? "Wanderer"),
        race: body.character.race,
        charClass: body.character.class ?? body.character.charClass,
        stats: body.character.stats,
      })
    : undefined;
  try {
    const joined = await joinLobby(session.id, user.id, character, characterId);
    setPresenceSession(user.id, joined.id);
    return c.json({ ...publicSession(joined), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.get("/api/lobbies", async (c) => {
  const user = await optionalUser(c);
  // Open lobbies are visible to everyone (that's the point of the lobby).
  // Ownership is enforced on invite/begin/end actions, not on viewing.
  const all = await listSessions();
  const lobbies = [];
  for (const summary of all) {
    const session = await loadSession(summary.id);
    if (!session) continue;
    if (session.status !== "lobby") continue;
    if (session.solo) continue;
    lobbies.push({
      id: session.id,
      name: session.name,
      difficulty: session.difficulty,
      adventure: session.adventure,
      dmName: getDifficultyForAdventure(session.adventure, session.difficulty).dmName,
      ownerId: session.ownerId,
      players: session.players,
      invited: session.invited,
      createdAt: session.createdAt,
      shareCode: session.shareCode,
      characterName: session.character.name,
      isMine: session.ownerId === user?.id,
      invitedToMe: user ? session.invited.includes(user.id) : false,
      alreadyJoined: user ? session.players.includes(user.id) : false,
    });
  }
  return c.json({ lobbies });
});

// --- mysteries ---
app.get("/api/mysteries", async (c) => {
  return c.json({ mysteries: await listMysteries() });
});

app.get("/api/mysteries/:id", async (c) => {
  const mystery = await loadMystery(c.req.param("id"));
  if (!mystery) return c.json({ error: "Mystery not found" }, 404);
  const user = await optionalUser(c);
  const sessionId = c.req.query("session");
  const session = sessionId ? await loadOrRemember(sessionId) : undefined;
  if (sessionId && !session) return c.json({ error: "Session not found" }, 404);
  if (session && !isPlayer(session, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const known = (session?.flags ?? []).filter((f) => f.startsWith("clue:")).map((f) => f.slice(5));
  return c.json({
    mystery: publicMystery(mystery, known),
    knownClues: known,
    playerView: formatMysteryForPlayer(mystery, known),
  });
});

app.post("/api/session/:id/explore", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  try {
    await explore(session, user?.id ?? null, String(body?.id ?? ""), body?.pos);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Interaction failed" }, 400);
  }
});

app.post("/api/session/:id/npc-action", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  try {
    await npcAction(session, user?.id ?? null, {
      npcId: String(body?.npcId ?? ""),
      action: String(body?.action ?? ""),
      item: typeof body?.item === "string" ? body.item : undefined,
      mode: typeof body?.mode === "string" ? body.mode : undefined,
    });
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "That didn't work" }, 400);
  }
});

app.post("/api/session/:id/hide", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  try {
    await hideCharacter(session, user?.id ?? null, Boolean(body?.hide));
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "That didn't work" }, 400);
  }
});

app.post("/api/session/:id/perception", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  await npcPerception(session, user?.id ?? null, String(body?.npcId ?? ""));
  return c.json({ ok: true });
});

app.post("/api/session/:id/talk-end", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  await endNpcTalk(session.id, String(body?.npcId ?? ""));
  return c.json({ npcTalks: activeNpcTalks(session) });
});

app.post("/api/session/:id/appearance", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") return c.json({ error: "Appearance required" }, 400);
  await updateAppearance(session, user?.id ?? null, body);
  return c.json({ ok: true });
});

// --- sprite presence ---
app.post("/api/session/:id/sprite", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in" }, 401);
  const body = await c.req.json().catch(() => ({}));
  if (body?.leave === true) {
    clearSpritePosition(c.req.param("id"), user.id);
    return c.json({ ok: true });
  }
  const x = Number(body?.x);
  const y = Number(body?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return c.json({ error: "x and y required" }, 400);
  }
  const scene = typeof body?.scene === "string" && body.scene ? body.scene : "default";
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user.id)) return c.json({ error: "Not a player" }, 403);
  if (scene !== sceneFor(session, user.id)) return c.json({ ok: false });
  setSpritePosition(session.id, user.id, x, y, scene);
  await recruitNearby(session);
  return c.json({ ok: true });
});

app.get("/api/session/:id/sprite", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (!isPlayer(session, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const scene = sceneFor(session, user?.id ?? null);
  const { combat, slainSpots, quests } = publicSession(session);
  // Fog of war: rooms this player has travelled through (plus where they stand).
  const visited = [...new Set([...(session.visitedScenes?.[user?.id ?? ""] ?? []), ...(scene ? [scene] : [])])];
  // Where every live player stands, normalized to each room's size for the map.
  const party: { userId: string; name: string; scene: string; nx: number; ny: number }[] = [];
  for (const sprite of getSpritePositions(session.id)) {
    const layout = sprite.scene ? await loadSceneLayout(sprite.scene) : null;
    if (!layout) continue;
    party.push({
      userId: sprite.userId,
      name: session.characters[sprite.userId]?.name ?? "Player",
      scene: sprite.scene,
      nx: sprite.x / layout.size.width,
      ny: sprite.y / layout.size.height,
    });
  }
  return c.json({
    ...narratorState(session, c.req.query("revision")),
    cellar: session.flags.filter(flag=>flag.startsWith("cellar:")),
    npcTalks: activeNpcTalks(session),
    hidden: Boolean(session.hidden),
    visited,
    party,
    sprites: getSpritePositions(session.id, scene || undefined).map((sprite) => {
      const sheet = session.characters[sprite.userId];
      return { ...sprite, look: sheet && { race: sheet.race, name: sheet.name, appearance: sheet.appearance } };
    }),
    scene,
    combat,
    slainSpots,
    quests,
    character: user ? session.characters[user.id] : session.character,
  });
});

// --- scene layouts (walkable playfields) ---
app.get("/api/scenes/layouts", async (c) => {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const dir = path.join(config.dataDir, "scenes");
  const layouts: Record<string, ReturnType<typeof publicSceneLayout>> = {};
  try {
    for (const file of await fs.readdir(dir)) {
      if (!file.endsWith(".json")) continue;
      const id = path.basename(file, ".json");
      const layout = await loadSceneLayout(id);
      if (layout) layouts[id] = publicSceneLayout(layout);
    }
  } catch {
    // ignore missing scenes dir
  }
  return c.json({ layouts });
});

app.get("/api/scenes/:locationId/layout", async (c) => {
  const layout = await loadSceneLayout(c.req.param("locationId"));
  if (!layout) return c.json({ error: "No layout for this location" }, 404);
  return c.json({ layout: publicSceneLayout(layout) });
});

// --- talk to an NPC (in-character LLM dialogue, secret-bounded) ---
app.post("/api/npcs/:id/talk", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to talk to NPCs" }, 401);
  const body = await c.req.json().catch(() => ({}));
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message) return c.json({ error: "message required" }, 400);
  if (message.length > 2000) return c.json({ error: "message too long" }, 400);
  try {
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : undefined;
    const result = await talkToNpc(
      c.req.param("id"),
      message,
      typeof body?.characterName === "string" ? body.characterName : undefined,
      sessionId,
    );
    // Keep a live transcript on the session so partymates can listen in.
    await recordNpcTalk(sessionId, {
      npcId: result.npcId,
      npcName: result.npcName,
      userId: user.id,
      username: user.username,
      playerText: message,
      reply: result.reply,
    });
    return c.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg.includes("Unknown NPC") ? 404 : 500;
    return c.json({ error: msg }, status);
  }
});

// --- sessions ---
app.get("/api/sessions", async (c) => {
  const user = await optionalUser(c);
  const sessions = await listSessions(user?.id);
  const current = await loadCurrentSession();
  return c.json({
    sessions,
    currentId: current?.id ?? null,
    user: user ? publicUser(user) : null,
  });
});

app.post("/api/session/start", async (c) => {
  try {
    const user = await optionalUser(c);
    const body = await c.req.json().catch(() => ({}));
    if (typeof body?.resume === "string" && body.resume) {
      const saved = await loadOrRemember(body.resume);
      if (!saved) return c.json({ error: "Save not found" }, 404);
      // Access control: owner or unowned
      if (saved.ownerId && saved.ownerId !== user?.id) {
        return c.json({ error: "Not your save" }, 403);
      }
      remember(saved);
      return c.json({ ...publicSession(saved), model: config.omlx.model, resumed: true });
    }

    let character;
    let characterId: string | undefined;
    if (typeof body?.characterId === "string" && body.characterId) {
      const cid = body.characterId;
      characterId = cid;
      // Load the owner's roster character — it travels with the player
      if (user) {
        character = await loadRosterCharacter(user.id, cid) ?? undefined;
      }
    } else if (body?.character) {
      character = createCharacter({
        appearance: body.character.appearance,
        name: String(body.character.name ?? "Wanderer"),
        race: body.character.race,
        charClass: body.character.class ?? body.character.charClass,
        stats: body.character.stats,
      });
    }

    const difficulty = typeof body?.difficulty === "string" ? body.difficulty : "neutral";
    const adventure = typeof body?.adventure === "string" ? body.adventure : "murder";
    const status = body?.status === "lobby" ? "lobby" : "playing";
    const session = await startSession({
      difficulty: difficulty as "friendly" | "neutral" | "hostile",
      adventure: adventure as "murder" | "fog" | "power",
      name: typeof body?.name === "string" ? body.name : undefined,
      ownerId: user?.id ?? null,
      character,
      characterId,
      status,
      solo: body?.solo === true,
    });
    if (user) setPresenceSession(user.id, session.id);
    return c.json({ ...publicSession(session), model: config.omlx.model, resumed: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.post("/api/session/:id/begin", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (session.ownerId && session.ownerId !== user?.id) return c.json({ error: "Not your save" }, 403);
  try {
    const started = await beginSession(session.id);
    if (user) setPresenceSession(user.id, started.id);
    return c.json({ ...publicSession(started), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/ready", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to ready up" }, 401);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (!session.players.includes(user.id)) return c.json({ error: "You have not joined this lobby" }, 403);
  try {
    const updated = await toggleReady(session.id, user.id);
    return c.json({ ...publicSession(updated), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/join", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to join a lobby" }, 401);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (session.status === "ended") return c.json({ error: "Lobby has ended" }, 400);
  const body = await c.req.json().catch(() => ({}));
  try {
    const character = typeof body?.character === "object" && body.character !== null
      ? createCharacter({
          appearance: body.character.appearance,
        name: String(body.character.name ?? "Wanderer"),
          race: body.character.race,
          charClass: body.character.class ?? body.character.charClass,
          stats: body.character.stats,
        })
      : undefined;
    const joined = await joinLobby(
      session.id,
      user.id,
      character,
      typeof body?.characterId === "string" ? body.characterId : undefined,
    );
    setPresenceSession(user.id, joined.id);
    return c.json({ ...publicSession(joined), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/invite", async (c) => {
  const user = await optionalUser(c);
  if (!user) return c.json({ error: "Sign in to invite" }, 401);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (session.ownerId && session.ownerId !== user.id) return c.json({ error: "Not your save" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const username = String(body?.username ?? "").trim();
  if (!username) return c.json({ error: "Username required" }, 400);
  const target = await findUserByUsername(username);
  if (!target) return c.json({ error: "User not found" }, 404);
  if (target.id === user.id) return c.json({ error: "Cannot invite yourself" }, 400);
  try {
    const invited = await inviteToLobby(session.id, target.id);
    return c.json({ ...publicSession(invited), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/end", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (session.ownerId && session.ownerId !== user?.id) return c.json({ error: "Not your save" }, 403);
  try {
    const ended = await endLobby(session.id);
    return c.json({ ...publicSession(ended), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.get("/api/session/current", async (c) => {
  const user = await optionalUser(c);
  const current = await loadCurrentSession();
  const saved = current && await loadOrRemember(current.id);
  if (!saved) return c.json({ error: "No current session" }, 404);
  if (saved.ownerId && saved.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  remember(saved);
  return c.json({ ...publicSession(saved), model: config.omlx.model, resumed: true });
});

app.get("/api/session/:id", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (!isPlayer(session, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  return c.json({ ...publicSession(session), model: config.omlx.model });
});

app.post("/api/session/:id/message/stream", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const content = typeof body?.content === "string" ? body.content : "";

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        await sendPlayerMessageStream(
          c.req.param("id"),
          user?.id ?? null,
          content,
          (text) => {
            if (controller.desiredSize !== null) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "chunk", text })}\n\n`));
          },
        );
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "done" })}\n\n`));
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "error", error: message })}\n\n`));
          controller.close();
        } catch {
          // controller already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
});

app.post("/api/session/:id/message", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const content = typeof body?.content === "string" ? body.content : "";
  try {
    const session = await sendPlayerMessage(c.req.param("id"), user?.id ?? null, content);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message }, status);
  }
});

app.post("/api/session/:id/action", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "");
  if (!["attack", "check", "damage", "heal"].includes(kind)) {
    return c.json({ error: "kind must be attack|check|damage|heal" }, 400);
  }
  try {
    const session = await performAction(c.req.param("id"), user?.id ?? null, kind as "attack" | "check" | "damage" | "heal", {
      skill: typeof body?.skill === "string" ? body.skill : undefined,
      dc: body?.dc != null ? Number(body.dc) : undefined,
      amount: body?.amount != null ? Number(body.amount) : undefined,
      userText: typeof body?.userText === "string" ? body.userText : undefined,
    });
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : 400;
    return c.json({ error: message }, status);
  }
});

// --- combat ---
app.post("/api/session/:id/discover", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (!isPlayer(session, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const clueId = String(body?.clueId ?? "");
  if (!clueId) return c.json({ error: "clueId required" }, 400);
  try {
    const updated = await discoverClue(session.id, user?.id ?? null, clueId);
    return c.json({ ...publicSession(updated), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/combat/start", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  try {
    const existingSession = await loadOrRemember(c.req.param("id"));
    let monster = typeof body?.monster === "string" ? body.monster : "goblin";
    let group: string[] = [];
    let source: { scene: string; hotspotId: string } | null = null;
    let monsterPos: { x: number; y: number } | null = null;
    const hotspotId = typeof body?.hotspotId === "string" ? body.hotspotId : "";
    const here = existingSession && sceneFor(existingSession,user?.id ?? null);
    if (hotspotId && here) {
      // World encounter: the monster (and its spot) come from the scene layout
      const layout = await loadSceneLayout(here);
      const hotspot = layout?.hotspots.find((h) => h.id === hotspotId && h.kind === "monster");
      if (!hotspot) return c.json({ error: `No monster hotspot "${hotspotId}" in ${here}` }, 400);
      if (!hotspot.refId) return c.json({ error: `Monster hotspot "${hotspotId}" has no monster reference` }, 400);
      monster = hotspot.refId;
      group = Array.isArray(hotspot.group) ? hotspot.group.filter((g): g is string => typeof g === "string") : [];
      source = { scene: here, hotspotId };
      monsterPos = { x: hotspot.x, y: hotspot.y };
    }
    const point = body?.playerPos;
    const startPos =
      source && Number.isFinite(point?.x) && Number.isFinite(point?.y) ? { x: point.x, y: point.y } : undefined;
    const session = await startCombat(
      c.req.param("id"),
      user?.id ?? null,
      monster,
      source,
      monsterPos,
      group,
      startPos,
    );
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/combat/turn", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const action = String(body?.action ?? "attack");
  if (!["attack", "move", "skip-offline", "second-wind", "dash", "disengage", "dodge", "end-turn", "cast", "oil", "use-item"].includes(action)) {
    return c.json({ error: `Unknown combat action "${action}"` }, 400);
  }
  const movementUsed = typeof body?.movementUsed === "number" ? body.movementUsed : undefined;
  const pp = body?.playerPos;
  const playerPos = pp && typeof pp.x === "number" && typeof pp.y === "number" ? { x: pp.x, y: pp.y } : undefined;
  const path = body?.path ?? [];
  if (
    !Array.isArray(path) ||
    path.length > 4096 ||
    path.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
  ) {
    return c.json({ error: "Invalid movement path" }, 400);
  }
  const targetId = typeof body?.targetId === "string" ? body.targetId : undefined;
  const spell = typeof body?.spell === "string" ? body.spell : undefined;
  const slot = typeof body?.slot === "number" ? body.slot : undefined;
  const item = typeof body?.item === "string" ? body.item : undefined;
  try {
    const session = await combatPlayerAction(
      c.req.param("id"),
      user?.id ?? null,
      action as PlayerCombatAction,
      movementUsed,
      playerPos,
      targetId,
      path,
      { spell, slot, item },
    );
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/equip", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (!session || !isPlayer(session, user?.id ?? null)) return c.json({ error: "Not a player" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const slot = String(body?.slot ?? "");
  if (slot !== "weapon" && slot !== "armor" && slot !== "shield") {
    return c.json({ error: "slot must be weapon, armor or shield" }, 400);
  }
  const item = typeof body?.item === "string" ? body.item : null;
  try {
    const { equipItem } = await import("./sessions.js");
    const updated = await equipItem(session, user?.id ?? null, slot, item);
    return c.json({ ...publicSession(updated), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Equip failed" }, 400);
  }
});

app.post("/api/session/:id/rest", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  try {
    const body = await c.req.json().catch(() => ({}));
  const kind = body?.kind === "long" ? "long" : "short";
  const session = await restCharacter(c.req.param("id"), user?.id ?? null, kind);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/roll", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const sides = Number(body?.sides ?? 20);
  const numDice = Number(body?.numDice ?? 1);
  const modifier = Number(body?.modifier ?? 0);
  try {
    const session = await rollDiceAction(c.req.param("id"), user?.id ?? null, sides, numDice, modifier);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/scene", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const sceneId = String(body?.sceneId ?? "").trim();
  if (!sceneId) return c.json({ error: "sceneId required" }, 400);
  try {
    const session = await setScene(c.req.param("id"), user?.id ?? null, sceneId);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/combat/end", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (existing && !isPlayer(existing, user?.id ?? null)) {
    return c.json({ error: "Not a player in this session" }, 403);
  }
  try {
    if (existing?.combat?.active && existing.ownerId !== (user?.id ?? null) &&
        !existing.combat.combatants.some(h => h.kind === "player" && h.id === "player" && h.userId === user?.id)) {
      return c.json({error:"Only the host or encounter leader can end the fight."},403);
    }
    const session = await endCombat(c.req.param("id"));
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// --- named saves ---
app.post("/api/session/:id/rename", async (c) => {
  const user = await optionalUser(c);
  const existing = await loadOrRemember(c.req.param("id"));
  if (!existing) return c.json({ error: "Session not found" }, 404);
  if (existing.ownerId && existing.ownerId !== user?.id) return c.json({ error: "Not your save" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  if (!name) return c.json({ error: "Name required" }, 400);
  existing.name = name;
  remember(existing);
  const { saveSession } = await import("./persistence.js");
  await saveSession(existing);
  return c.json({ ...publicSession(existing), model: config.omlx.model });
});

app.delete("/api/session/:id", async (c) => {
  const user = await optionalUser(c);
  const session = await loadOrRemember(c.req.param("id"));
  if (session && session.ownerId && session.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  // Also check disk
  const saved = session ?? (await loadSession(c.req.param("id")));
  if (!saved) return c.json({ error: "Session not found" }, 404);
  if (saved.ownerId && saved.ownerId !== user?.id) return c.json({ error: "Not your save" }, 403);
  const ok = await deleteSession(c.req.param("id"));
  return c.json({ ok });
});

// Production: serve Vite build
adminRoutes(app);

if (config.isProd) {
  app.use("/*", serveStatic({ root: "./dist/web" }));
  app.get("*", serveStatic({ root: "./dist/web", path: "index.html" }));
}

serve({ fetch: app.fetch, port: config.port, hostname: "127.0.0.1" }, (info) => {
  console.log(
    `aidnd API on http://127.0.0.1:${info.port}  (oMLX → ${config.omlx.baseUrl}, model=${config.omlx.model})`,
  );
});
