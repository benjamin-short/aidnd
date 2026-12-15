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
src/server/     Hono API: dm, sessions, combat, persistence, auth, difficulty
src/web/        React UI (lobby + game)
data/
  characters/   hero.json + created sheets
  monsters/     goblin.json
  saves/        named session saves (gitignored)
  story/        premise + dossier + clues
  rules/        dice rules
  lore/         extra lore
  maps/         world maps (locations, links, scenes)
  scenes/       walkable playfields (sprite maps per location)
  npcs/         world NPCs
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
- `tools/scene-editor/` is a local authoring tool for these layouts
  (`npm run dev` inside it; writes `data/scenes/` in the repo's format).

## Combat encounters

Monster hotspots (`kind: "monster"`, `refId` → `data/monsters/<id>.json`)
place a hostile sprite in a playfield. Pressing **E** near one (or clicking
it) starts a fight with that monster via `POST /api/session/:id/combat/start`
with `{ hotspotId }`.

Fights use **Baldur's Gate 3 / D&D 5e rules** (see `data/rules/combat.md`,
engine in `src/server/combat.ts`):

- **Initiative** — d20 + DEX mod for everyone, rolled once, highest acts
  first (ties favor the player). The order stands all fight: a monster that
  wins strikes as combat begins, and thereafter acts on its slot when the
  player ends a turn. The round advances when the initiative cursor wraps.
- **One action per turn** — ATTACK, DASH (movement doubled), DISENGAGE (no
  opportunity attacks), DODGE (attacks against you at disadvantage), then
  END TURN (`POST /combat/turn` with `{ action, movementUsed, playerPos }`).
- **Reach** — melee only connects within 6 ft (60 px); the server rejects
  attacks from further away and the combat bar shows OUT OF REACH.
- **Monsters move** — on its slot the monster closes distance (up to its
  Speed) and strikes if it arrives within reach; its live position is in
  `combat.monsterPos` and the sprite is drawn there.
- **Reactions** — breaking away from *within the monster's reach* provokes
  its opportunity attack unless you Disengaged.
- **Movement** — Speed 30 ft at 10 px/ft: during a fight the playfield
  enforces a 300 px per-turn budget (walking stops when it's spent; Dash
  doubles it). The walked distance is reported with each action.
- **Combat bar** — a BG3-style strip under the playfield shows the turn
  banner, movement meter, and the action buttons (`src/web/components/
  CombatBar.tsx`); the menu keeps the fight intel and END COMBAT.
- Bonus actions exist as a slot but nothing grants one at level 1.

- Victory records a `slain:<scene>:<hotspotId>` session flag, exposed as
  `slainSpots` — the monster is not drawn again and the spot stays cleared
  for the rest of the session.
- The menu's "FIGHT GOBLIN" remains a practice fight (no hotspot source).

## Notes

- API key stays on the server; browser only talks to `/api/*`.
- Saves are written on every turn.
- Combat is turn-based (goblin) with HP tracked on the sheet.
- oMLX may handle only one heavy request at a time — avoid parallel chat calls.
