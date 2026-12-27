/**
 * Desktop entry point for the Tauri sidecar server.
 *
 * This file is bundled by scripts/build-server.mjs into
 * desktop/sidecar/aidnd-server.cjs and packaged into a Node SEA binary by
 * scripts/build-sidecar.mjs. Because it ends up inside a SEA blob:
 *
 *  - dotenv must be loaded explicitly HERE, before the server module is
 *    imported: src/server/config.ts reads process.env at import time and its
 *    own import.meta.url based `.env` lookup does not resolve correctly from
 *    inside a SEA blob;
 *  - the process working directory must point at a tree containing `dist/web`,
 *    because src/server/index.ts serves `./dist/web` relative to cwd.
 *
 * Environment variables already present in process.env (PORT, AIDND_DATA_DIR,
 * AIDND_WEB_PARENT, ... set by the Tauri shell) are never overridden.
 */
import { config as loadEnv } from "dotenv";
import fs from "node:fs";
import path from "node:path";

function loadDesktopEnv(): void {
  const explicit = process.env.AIDND_ENV_FILE;
  const candidates: string[] = explicit
    ? [explicit]
    : [
        // Dev machine repo .env (holds the OMLX config). Harmless no-op when
        // the path does not exist (i.e. on end-user machines).
        "/Users/besh2109/Projects/aidnd/.env",
        // Packaged installs may ship a .env next to the executable.
        path.join(path.dirname(process.execPath), ".env"),
      ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) {
        if (explicit) {
          console.warn(`[aidnd] AIDND_ENV_FILE not found: ${candidate}`);
        }
        continue;
      }
      // override defaults to false: pre-set process.env vars win.
      loadEnv({ path: candidate });
      console.log(`[aidnd] loaded env from ${candidate}`);
    } catch (err) {
      console.warn(`[aidnd] failed to load env from ${candidate}:`, err);
    }
  }
}

function setupWorkingDir(): void {
  const candidates: (string | undefined)[] = [
    // Set by the Tauri shell (directory that contains dist/web).
    process.env.AIDND_WEB_PARENT,
    // Dev convenience: bundle lives at <repo>/desktop/sidecar/*.cjs.
    typeof __dirname === "string" ? path.resolve(__dirname, "../..") : undefined,
    process.cwd(),
    path.resolve(process.cwd(), ".."),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const webDir = path.join(candidate, "dist", "web");
    if (fs.existsSync(webDir)) {
      if (path.resolve(process.cwd()) !== path.resolve(candidate)) {
        process.chdir(candidate);
      }
      console.log(`[aidnd] serving frontend from ${webDir}`);
      return;
    }
  }
  console.warn(
    "[aidnd] dist/web not found (checked AIDND_WEB_PARENT, bundle dir, cwd) — API only",
  );
}

loadDesktopEnv();
// Static serving in src/server/index.ts is gated on NODE_ENV=production.
process.env.NODE_ENV ??= "production";
setupWorkingDir();

// Watchdog: if the Tauri shell dies without a clean shutdown (SIGTERM,
// force quit, crash), take the server down with it. Rust passes its own pid
// as AIDND_PARENT_PID.
const parentPid = Number(process.env.AIDND_PARENT_PID);
if (Number.isInteger(parentPid) && parentPid > 0) {
  const watchdog = setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch {
      console.log("[aidnd] parent app is gone — shutting down sidecar");
      process.exit(0);
    }
  }, 2_000);
  watchdog.unref();
}

// Dynamic import so that the env/cwd setup above runs before
// src/server/config.ts evaluates (ESM static imports would hoist).
void import("./index.js").catch((err) => {
  console.error("[aidnd] failed to start server:", err);
  process.exit(1);
});
