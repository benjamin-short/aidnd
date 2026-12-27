# aidnd — desktop shell (Tauri v2)

Packages the game as a traditional desktop app: **one process**. A Node SEA
sidecar (`aidnd-server`) serves the built frontend *and* the Hono API on
`http://127.0.0.1:<port>`, and the Tauri webview simply navigates to that
origin, so the client keeps using same-origin relative `/api/...` URLs
(no `VITE_API_BASE`).

```
aidnd.app
├── Contents/MacOS/aidnd              ← Tauri app (Rust)
├── Contents/MacOS/aidnd-server-*     ← sidecar (Node SEA, ~108 MB)
└── Contents/Resources/
    ├── web/dist/web/                 ← built frontend served by the sidecar
    └── seed-data/                    ← world content for first-run seeding
```

## Build order (full release build)

From the **repo root**:

```sh
npx vite build                          # 1. frontend -> dist/web
node scripts/build-server.mjs           # 2. esbuild bundle + stage web/seed-data
node scripts/build-sidecar.mjs          # 3. Node SEA binary (runs step 2 itself)
cd desktop && npx tauri build           # 4. .app/.dmg (needs steps 1-3)
```

Or, from `desktop/`:

```sh
npm install         # once (installs @tauri-apps/cli locally — not at repo root)
npm run sidecar     # steps 2 + 3
npm run build       # step 4 (tauri build)
```

`npm run build` does **not** run `vite build` for you — run that at the repo
root first, otherwise `frontendDist` (`../../dist/web`) is stale or missing.

## Dev iteration loop

```sh
# terminal 1 (repo root): normal web dev, untouched
npm run dev

# after changing server code or frontend, rebuild the sidecar assets:
npx vite build && node scripts/build-sidecar.mjs

# terminal 2
cd desktop && npm run dev              # tauri dev
```

Each `tauri dev` launch re-spawns the sidecar with a fresh port, so there is
no port-locking between runs. Rust-side changes rebuild automatically;
server-side changes need `npm run sidecar` again first.

## Runtime behaviour

- **Port**: a free port in **8787–8799** is chosen at startup (bind probe);
  it is passed to the sidecar as `PORT`. `/api/health` is polled for up to
  20 s, then the window navigates to `http://127.0.0.1:<port>`.
- **Data dir**: `~/Library/Application Support/ai.aidnd.desktop/data`
  (Tauri `app_data_dir` + `/data`), passed as `AIDND_DATA_DIR`.
  On first run — when `data/maps/` does not exist — it is seeded from the
  bundle's `Resources/seed-data` (the repo `data/` **minus** `saves/` and
  `users/`, so you start clean with all world content). Empty `saves/` and
  `users/` dirs are always created.
- **.env / OMLX config**: `src/server/desktop-main.ts` loads, in order and
  *without overriding* already-set `process.env`:
  1. `$AIDND_ENV_FILE` (if set, this one file only),
  2. the dev-machine repo `.env` (holds `OMLX_*`; a no-op elsewhere),
  3. `.env` next to the sidecar executable (packaged installs).

  `src/server/config.ts` also tries its own `import.meta.url`-based lookup,
  which resolves harmlessly inside the bundle/SEA. `PORT`, `AIDND_DATA_DIR`
  and `AIDND_WEB_PARENT` are injected by Rust and always win.
- **Static frontend**: the server only registers `serveStatic` when
  `NODE_ENV=production`; the entry sets that by default and `chdir`s to a
  directory containing `dist/web` (via `AIDND_WEB_PARENT`, the bundle dir,
  or cwd — in that order).
- **Shutdown**: the sidecar `CommandChild` is kept in app state and killed on
  `RunEvent::Exit`, so the server never outlives the app.

## Useful env overrides

| Variable | Purpose |
| --- | --- |
| `AIDND_ENV_FILE` | explicit `.env` to load (replaces the candidate list) |
| `AIDND_DATA_DIR` | override the game data directory |
| `AIDND_WEB_PARENT` | directory containing `dist/web` for static serving |
| `AIDND_SEED_DATA_DIR` | first-run seed source (must contain `maps/`) |
| `PORT` | normally set by Rust; only used for manual sidecar runs |

## Manual sidecar runs (debugging)

```sh
node desktop/sidecar/aidnd-server.cjs                 # dev bundle
PORT=8898 AIDND_DATA_DIR=/tmp/x \
  ./desktop/src-tauri/binaries/aidnd-server-aarch64-apple-darwin   # SEA
curl http://127.0.0.1:8898/api/health
```
