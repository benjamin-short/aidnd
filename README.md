# aidnd — AI Dungeon Master (TypeScript)

Web app for a homebrew campaign (*The Murder of Marsa Vanily* / world of **Odea**).

- **UI:** Vite + React (lobby, character creator, game screen)
- **API:** Hono on Node (sessions, saves, dice, combat, auth)
- **LLM:** local [oMLX](https://omlx.ai) OpenAI-compatible server (`http://127.0.0.1:6969/v1`)

## Difficulty / DM

| DM | Label | Tone |
|----|-------|------|
| **Duke** | Friendly | Warm, whimsical, forgiving |
| **Winx** | Neutral | Balanced, wry, fair |
| **Argenar** | Hostile | Cold, punishing, unsentimental |

Chosen at the start of an adventure; the system prompt changes per DM.

## Multiplayer

Local accounts (register/login) on this machine:

- Saves are owned by a user or left shared (unowned).
- Logged-in users see their saves + unowned ones.
- No cloud sync; accounts live in `data/users/`.

## Quick start

```bash
npm install
npm run dev
```

- UI: http://127.0.0.1:5173
- API: http://127.0.0.1:8787

## Layout

```
src/server/     Hono API: dm, sessions, combat, persistence, auth, difficulty,
                admin world-builder (libraries, sprites, door sync)
src/web/        React UI (lobby + game + admin world builder)
data/
  characters/   hero.json + created sheets
  monsters/     monster library (goblin.json, …)
  saves/        named session saves (gitignored)
  story/        premise + dossier + clues + mysteries
  rules/        dice rules
  lore/         extra lore
  maps/         world maps (locations, links, scenes)
  scenes/       walkable playfields (sprite maps per location)
  npcs/         world NPCs
  sprites/      custom sprites + routing (created in the Sprite Studio)
desktop/        Tauri desktop shell (sidecar server + packaged app)
archive/python/ former Python prototype
```

## Sprite playfields

The lobby tavern is a walkable, data-driven playfield — the same engine will
carry players around the map to collect clues.

- `data/scenes/<locationId>.json` defines one location: world `size` (may
  exceed the `viewport` — the camera follows the player), `spawn`, walls,
  props (tables, bar, fireplace, crates, trees, …), `hotspots`
  (`npc` / `clue` / `sign` / `monster`) and `exits` to other locations.
- Layouts are served by `GET /api/scenes/:locationId/layout` through a strict
  field-whitelist projection (`publicSceneLayout`) — layout files must never
  contain clue descriptions or DM secrets; `scripts/check-data.mjs` and
  `scripts/test-projections.ts` enforce this.
- Walking into a clue hotspot discovers it through the existing
  `POST /api/session/:id/discover` flow; exits move the session scene via
  `POST /api/session/:id/scene`.
- Multiplayer positions are tracked per scene
  (`POST/GET /api/session/:id/sprite`, `?scene=` filter).
- Engine: `src/web/sceneEngine.ts` (collision/camera/hotspots),
  `src/web/sceneRender.ts` (canvas drawing),
  `src/web/components/ScenePlayfield.tsx` (loop + input).

## World builder (admin)

The world builder is code-split from the game (players never download it) and
is also available as a **dedicated editing page at `/editor.html`** — open it
in a second window (or a desktop window) and use it as the game's level
editor while the game runs. Admins (users listed in `ADMIN_USERS`) get two
tools in the header:

- **🗺 Map Builder** — tabs for the map, NPCs, monsters, clues and sprites.
  The scene editor draws with the real game renderer, has a drop-to-place
  tool, and a play mode that tests a room with a character before shipping.
  `ScenePlacement` creates NPC/monster/clue/sign records and drops them into
  scenes as hotspots. Map locations and scene exits stay in sync automatically
  (`src/server/sceneDoors.ts` carves doorways and creates missing layouts).
- **🎨 Sprites** — the Sprite Studio authors custom sprites and animation
  frames (stored as data-URLs in `data/sprites/`) and assigns sprite routes
  for NPCs, monsters and races.

Layout files must never contain clue descriptions or DM secrets;
`scripts/check-data.mjs` and `scripts/test-projections.ts` enforce this.

## Desktop app

`desktop/` is a Tauri v2 shell that packages the game as a standalone app.
One process: a Node SEA sidecar bundles the Hono server and serves the built
frontend **and** the API same-origin (`http://127.0.0.1:8787..8799`, first
free port); the webview navigates to it. Player data lives in
`~/Library/Application Support/ai.aidnd.desktop/data` (seeded from `data/`
on first run, minus saves/users).

```bash
npm run desktop:build   # vite build → sidecar bundle → SEA binary → .app/.dmg
npm run desktop:dev     # tauri dev against a freshly built sidecar
```

The packaged app boots straight into game mode (`?game=1`). The menu bar has
**World → Open World Builder** (⌘E), which opens the editor as a dedicated
second window at `/editor.html`. See `desktop/README.md` for the full build
order and dev loop.

## Party play and pixel art

The party shares a live narrator feed and journal. Combat reports appear immediately;
the narrator writes in the background. Each player can read or close their own
text panels without pausing initiative. The acting sprite has a green outline.

Choose a look during character creation or open **Menu → Style** to restyle an
existing character. Appearance follows the character onto the map and turn cards.

## Combat encounters

Monster hotspots (`kind: "monster"`, `refId` → `data/monsters/<id>.json`)
place a hostile sprite in a playfield. Pressing **E** near one (or clicking
it) starts a fight with that monster via `POST /api/session/:id/combat/start`
with `{ hotspotId }`.

The Docks hotspot has `"group": ["goblin"]`, so its lead goblin brings a
second goblin. Each gets its own initiative, position, turn and HP. Click an
enemy sprite or its card above the map to select a target. Gold marks your
target and green marks the acting combatant. Melee reach is 6 ft (60 px).

- **Multiplayer:** session players within 30 ft of a living foe in the same
  scene join automatically, including mid-fight. `JOIN_RADIUS` in
  `src/server/combat.ts` controls that distance. Players outside the fight
  can still move. A participant can skip a disconnected player's turn after
  their sprite presence expires (5 s). The host or initiator can end combat.
- **Turns:** d20 + DEX, highest first, ties favor heroes. Move 30 ft and
  attack, Dash, Dodge or Disengage, then END TURN. Fighters can use Second
  Wind once per encounter as a bonus action. See `data/rules/combat.md`.
- **API:** `POST /combat/turn` accepts `action`, `targetId`, `movementUsed`,
  `playerPos` and the `path` since the previous action. The server validates
  turn ownership, movement budget, reach and targets. A route leaving melee
  reach provokes an opportunity attack unless Disengage was active.
- Victory records a `slain:<scene>:<hotspotId>` session flag, exposed as
  `slainSpots` — the monster is not drawn again and the spot stays cleared
  for the rest of the session.
- The menu's "FIGHT GOBLIN" remains a practice fight (no hotspot source).

## Notes

- API key stays on the server; browser only talks to `/api/*`.
- Saves are written on every turn.
- Combat is turn-based (heroes and monster groups) with HP tracked on the sheet.
- oMLX may handle only one heavy request at a time — avoid parallel chat calls.
