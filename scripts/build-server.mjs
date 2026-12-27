#!/usr/bin/env node
/**
 * Builds the desktop server bundle.
 *
 *   1. esbuild: src/server/desktop-main.ts -> desktop/sidecar/aidnd-server.cjs
 *      (bundles hono, @hono/node-server, openai, dotenv, ... so the bundle is
 *      self-contained for Node SEA packaging).
 *   2. Stages assets for the Tauri bundle (desktop/src-tauri/):
 *        web/dist/web        <- dist/web          (frontend served by the sidecar)
 *        seed-data/          <- data/ minus saves/ and users/ (first-run world seed)
 *
 * Run from the repo root:  node scripts/build-server.mjs
 * Requires `npx vite build` to have produced dist/web (for staging step 2).
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const entry = path.join(repoRoot, "src/server/desktop-main.ts");
const outfile = path.join(repoRoot, "desktop/sidecar/aidnd-server.cjs");

fs.mkdirSync(path.dirname(outfile), { recursive: true });

/**
 * esbuild empties `import.meta` in CJS output ("empty-import-meta" warning),
 * which would make `fileURLToPath(import.meta.url)` in src/server/config.ts
 * throw at startup. Rewrite it to the CJS equivalent before esbuild parses.
 * Inside a SEA blob __filename is the virtual snapshot root, so rootDir ends
 * up wrong there — harmless, because desktop-main.ts loads .env itself and
 * always points the server at an explicit AIDND_DATA_DIR.
 */
const importMetaUrlShim = {
  name: "cjs-import-meta-url",
  setup(buildApi) {
    buildApi.onLoad({ filter: /\.tsx?$/ }, async (args) => {
      const source = await fs.promises.readFile(args.path, "utf8");
      if (!source.includes("import.meta.url")) return undefined;
      return {
        contents: source.replaceAll(
          "import.meta.url",
          'require("node:url").pathToFileURL(__filename).href',
        ),
        loader: "ts",
      };
    });
  },
};

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  logLevel: "info",
  plugins: [importMetaUrlShim],
});

const stats = fs.statSync(outfile);
console.log(
  `[build-server] wrote ${path.relative(repoRoot, outfile)} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`,
);

/** Recursively copy a directory, skipping the given top-level dir names. */
function copyDir(src, dst, skip = []) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.isDirectory() && skip.includes(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(from, to, skip);
    else fs.copyFileSync(from, to);
  }
}

// --- Stage frontend for the sidecar to serve (tauri resource: web -> web) ---
const distWeb = path.join(repoRoot, "dist/web");
const stagedWeb = path.join(repoRoot, "desktop/src-tauri/web/dist/web");
if (fs.existsSync(path.join(distWeb, "index.html"))) {
  fs.rmSync(path.dirname(stagedWeb), { recursive: true, force: true });
  copyDir(distWeb, stagedWeb);
  console.log(`[build-server] staged ${path.relative(repoRoot, stagedWeb)}`);
} else {
  console.warn(
    `[build-server] ${path.relative(repoRoot, distWeb)}/index.html missing — run \`npx vite build\` first`,
  );
}

// --- Stage world seed data (saves/ and users/ excluded: clean player state) ---
const dataDir = path.join(repoRoot, "data");
const stagedSeed = path.join(repoRoot, "desktop/src-tauri/seed-data");
if (fs.existsSync(dataDir)) {
  fs.rmSync(stagedSeed, { recursive: true, force: true });
  copyDir(dataDir, stagedSeed, ["saves", "users"]);
  fs.mkdirSync(path.join(stagedSeed, "saves"), { recursive: true });
  fs.mkdirSync(path.join(stagedSeed, "users"), { recursive: true });
  console.log(
    `[build-server] staged ${path.relative(repoRoot, stagedSeed)} (saves/ + users/ empty)`,
  );
}
