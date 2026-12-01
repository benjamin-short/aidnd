import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { config } from "./config.js";
import { getOrCreateHero } from "./character.js";
import { rollDice, skillCheck } from "./tools.js";
import {
  getSession,
  publicSession,
  sendPlayerMessage,
  startSession,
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

app.post("/api/session/start", async (c) => {
  try {
    const session = await startSession();
    return c.json({
      ...publicSession(session),
      model: config.omlx.model,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ error: message }, 500);
  }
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

app.post("/api/roll", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const sides = Number(body?.sides ?? 20);
  const numDice = Number(body?.numDice ?? 1);
  const modifier = Number(body?.modifier ?? 0);
  return c.json(rollDice(sides, numDice, modifier));
});

app.post("/api/skill-check", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const character = await getOrCreateHero();
  const skill = String(body?.skill ?? "str");
  const dc = Number(body?.dc ?? 15);
  return c.json(skillCheck(character, skill, dc));
});

// Production: serve Vite build (paths relative to process.cwd())
if (config.isProd) {
  app.use("/*", serveStatic({ root: "./dist/web" }));
  app.get("*", serveStatic({ root: "./dist/web", path: "index.html" }));
}

serve({ fetch: app.fetch, port: config.port, hostname: "127.0.0.1" }, (info) => {
  console.log(
    `aidnd API on http://127.0.0.1:${info.port}  (oMLX → ${config.omlx.baseUrl}, model=${config.omlx.model})`,
  );
});
