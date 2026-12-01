import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import { getOrCreateHero } from "./character.js";
import { listSessions, loadCurrentSession, loadSession } from "./persistence.js";
import {
  getSession,
  publicSession,
  performAction,
  sendPlayerMessage,
  startSession,
  remember,
} from "./sessions.js";

const app = new Hono();

app.use(
  "/api/*",
  cors({
    origin: ["http://127.0.0.1:5173", "http://localhost:5173"],
  }),
);

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    model: config.omlx.model,
    baseUrl: config.omlx.baseUrl,
    hasApiKey: Boolean(config.omlx.apiKey),
  }),
);

app.get("/api/character", async (c) => {
  const character = await getOrCreateHero();
  return c.json({ character });
});

app.get("/api/sessions", async (c) => {
  const sessions = await listSessions();
  const current = await loadCurrentSession();
  return c.json({
    sessions,
    currentId: current?.id ?? null,
  });
});

app.post("/api/session/start", async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    // Optional resume
    if (typeof body?.resume === "string" && body.resume) {
      const saved = await loadSession(body.resume);
      if (!saved) return c.json({ error: "Save not found" }, 404);
      remember(saved);
      return c.json({
        ...publicSession(saved),
        model: config.omlx.model,
        resumed: true,
      });
    }
    const session = await startSession();
    return c.json({
      ...publicSession(session),
      model: config.omlx.model,
      resumed: false,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
});

app.get("/api/session/current", async (c) => {
  const saved = await loadCurrentSession();
  if (!saved) return c.json({ error: "No current session" }, 404);
  remember(saved);
  return c.json({
    ...publicSession(saved),
    model: config.omlx.model,
    resumed: true,
  });
});

app.get("/api/session/:id", (c) => {
  const session = getSession(c.req.param("id"));
  if (!session) return c.json({ error: "Session not found" }, 404);
  return c.json({
    ...publicSession(session),
    model: config.omlx.model,
  });
});

app.post("/api/session/:id/message", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const content = typeof body?.content === "string" ? body.content : "";
  try {
    const session = await sendPlayerMessage(c.req.param("id"), content);
    return c.json({
      ...publicSession(session),
      model: config.omlx.model,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message }, status);
  }
});

app.post("/api/session/:id/action", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "");
  if (!["attack", "check", "damage", "heal"].includes(kind)) {
    return c.json({ error: "kind must be attack|check|damage|heal" }, 400);
  }
  try {
    const session = await performAction(c.req.param("id"), kind as "attack" | "check" | "damage" | "heal", {
      skill: typeof body?.skill === "string" ? body.skill : undefined,
      dc: typeof body?.dc === "number" ? body.dc : body?.dc != null ? Number(body.dc) : undefined,
      amount: typeof body?.amount === "number" ? body.amount : body?.amount != null ? Number(body.amount) : undefined,
      userText: typeof body?.userText === "string" ? body.userText : undefined,
    });
    return c.json({
      ...publicSession(session),
      model: config.omlx.model,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes("not found") ? 404 : 400;
    return c.json({ error: message }, status);
  }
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
