import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import { getOrCreateHero, createCharacter } from "./character.js";
import { listSessions, loadCurrentSession, loadSession, deleteSession } from "./persistence.js";
import {
  getSession,
  publicSession,
  performAction,
  sendPlayerMessage,
  startSession,
  startCombat,
  combatPlayerTurn,
  endCombat,
  remember,
} from "./sessions.js";
import { DIFFICULTIES, getDifficulty } from "./difficulty.js";
import { loadWorld, hubLocation } from "./world.js";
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

app.get("/api/difficulties", (c) =>
  c.json({
    difficulties: DIFFICULTIES.map((d) => ({
      id: d.id,
      dmName: d.dmName,
      label: d.label,
      tagline: d.tagline,
      level: d.level,
    })),
  }),
);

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

app.post("/api/auth/logout", (c) => {
  const token = bearerToken(c);
  if (token) logoutToken(token);
  return c.json({ ok: true });
});

// --- world / maps ---
app.get("/api/world", async (c) => {
  const world = await loadWorld();
  return c.json(world);
});

app.get("/api/world/:mapId", async (c) => {
  const world = await loadWorld();
  const map = world.maps.find((m) => m.id === c.req.param("mapId"));
  if (!map) return c.json({ error: "Map not found" }, 404);
  return c.json({
    map,
    hub: hubLocation(map),
    npcs: world.npcs.filter((n) => n.location === map.hub || map.locations.some((l) => l.id === n.location)),
    items: world.items.filter((i) => map.locations.some((l) => l.id === i.location)),
  });
});

// --- character ---
app.get("/api/character", async (c) => {
  const character = await getOrCreateHero();
  return c.json({ character });
});

app.post("/api/character/create", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  try {
    const character = createCharacter({
      name: String(body?.name ?? "Wanderer"),
      race: typeof body?.race === "string" ? body.race : undefined,
      charClass: typeof body?.class === "string" ? body.class : typeof body?.charClass === "string" ? body.charClass : undefined,
      stats: body?.stats ?? undefined,
    });
    return c.json({ character });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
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
      const saved = await loadSession(body.resume);
      if (!saved) return c.json({ error: "Save not found" }, 404);
      // Access control: owner or unowned
      if (saved.ownerId && saved.ownerId !== user?.id) {
        return c.json({ error: "Not your save" }, 403);
      }
      remember(saved);
      return c.json({ ...publicSession(saved), model: config.omlx.model, resumed: true });
    }

    let character;
    if (body?.character) {
      character = createCharacter({
        name: String(body.character.name ?? "Wanderer"),
        race: body.character.race,
        charClass: body.character.class ?? body.character.charClass,
        stats: body.character.stats,
      });
    }

    const difficulty = typeof body?.difficulty === "string" ? body.difficulty : "neutral";
    const session = await startSession({
      difficulty: getDifficulty(difficulty).id,
      name: typeof body?.name === "string" ? body.name : undefined,
      ownerId: user?.id ?? null,
      character,
    });
    return c.json({ ...publicSession(session), model: config.omlx.model, resumed: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.get("/api/session/current", async (c) => {
  const user = await optionalUser(c);
  const saved = await loadCurrentSession();
  if (!saved) return c.json({ error: "No current session" }, 404);
  if (saved.ownerId && saved.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  remember(saved);
  return c.json({ ...publicSession(saved), model: config.omlx.model, resumed: true });
});

app.get("/api/session/:id", async (c) => {
  const user = await optionalUser(c);
  const session = getSession(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  if (session.ownerId && session.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  return c.json({ ...publicSession(session), model: config.omlx.model });
});

app.post("/api/session/:id/message", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
  if (existing && existing.ownerId && existing.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const content = typeof body?.content === "string" ? body.content : "";
  try {
    const session = await sendPlayerMessage(c.req.param("id"), content);
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message }, status);
  }
});

app.post("/api/session/:id/action", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
  if (existing && existing.ownerId && existing.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "");
  if (!["attack", "check", "damage", "heal"].includes(kind)) {
    return c.json({ error: "kind must be attack|check|damage|heal" }, 400);
  }
  try {
    const session = await performAction(c.req.param("id"), kind as "attack" | "check" | "damage" | "heal", {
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
app.post("/api/session/:id/combat/start", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
  if (existing && existing.ownerId && existing.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  try {
    const session = await startCombat(c.req.param("id"), typeof body?.monster === "string" ? body.monster : "goblin");
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/combat/turn", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
  if (existing && existing.ownerId && existing.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  try {
    const session = await combatPlayerTurn(c.req.param("id"));
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

app.post("/api/session/:id/combat/end", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
  if (existing && existing.ownerId && existing.ownerId !== user?.id) {
    return c.json({ error: "Not your save" }, 403);
  }
  try {
    const session = await endCombat(c.req.param("id"));
    return c.json({ ...publicSession(session), model: config.omlx.model });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// --- named saves ---
app.post("/api/session/:id/rename", async (c) => {
  const user = await optionalUser(c);
  const existing = getSession(c.req.param("id"));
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
  const session = getSession(c.req.param("id"));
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
if (config.isProd) {
  app.use("/*", serveStatic({ root: "./dist/web" }));
  app.get("*", serveStatic({ root: "./dist/web", path: "index.html" }));
}

serve({ fetch: app.fetch, port: config.port, hostname: "127.0.0.1" }, (info) => {
  console.log(
    `aidnd API on http://127.0.0.1:${info.port}  (oMLX → ${config.omlx.baseUrl}, model=${config.omlx.model})`,
  );
});
