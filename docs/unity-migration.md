# Unity Migration Plan — aidnd

Status: **proposed** (decided 2026-12-28). This is a plan of record, not a
commitment to a date. Every phase ends at a playable checkpoint; gates say
when to stop.

## 1. Goal and non-goals

**Goal:** rebuild aidnd as a Unity game — C# rule engine, Unity 2D client,
Unity Editor tooling for world building — while keeping the existing world
data, saves, and the local oMLX DM pipeline working throughout.

**Non-goals:**
- No server infrastructure changes (stays local-first, one machine or LAN).
- No console/mobile export in the first pass (the architecture should not
  block it later).
- No change to the `data/*.json` world format or the DM personas/rules —
  they are the contract, not the implementation.

## 2. Current inventory (what exists today)

| Area | Size | Fate |
|---|---|---|
| `src/server/*.ts` — rules, sessions, DM, admin | 8,202 LOC TS | **Port** to C# (`Aidnd.Core` + `Aidnd.Server`) |
| `src/server/index.ts` — 56 REST endpoints | 1,104 LOC | **Re-express** as ASP.NET Core minimal API |
| `src/web/**` — React client | 14,530 LOC | **Replace** with Unity client (not ported) |
| `src/web/pixelChars.ts`, `sceneRender.ts` — procedural pixel art | ~2,000 LOC | **Export pass** → PNG sprite/prop assets (one-time) |
| `scripts/test-*.ts` — combat/projections/admin suites | 1,002 LOC | **Port** to NUnit as parity tests |
| `data/**` — 51 JSON files (world, scenes, saves, sprites) | 312 KB | **Kept as-is** — the contract |
| Tauri shell + Node SEA sidecar | desktop/ | **Replaced** by Unity player + .NET sidecar |
| oMLX OpenAI-compatible endpoint | config | **Kept as-is** |

Biggest single risk object: `sessions.ts` (1,948 LOC) — narration streaming,
combat handoff, presence, quests, and save-on-every-turn are entangled there.

## 3. Target architecture

One repo, four projects, mirroring today's monorepo:

```
aidnd-unity/
  Aidnd.Core/        C# class library — ALL game rules, pure and testable.
                      No Unity, no HTTP: dice, characters, combat, spells,
                      XP/quests/economy, mystery discovery, projections
                      (leak guards), scene layout model, world model.
  Aidnd.Server/      ASP.NET Core (minimal APIs) — sessions, persistence
                      (same data/*.json files), DM/LLM client (OpenAI HTTP
                      + SSE), NPC chat, admin/library endpoints, presence.
                      Reuses Aidnd.Core for every decision.
  Aidnd.Client/      Unity project (the game): 2D scene rendering, input,
                      HUD/journal/combat UI, narration streaming display.
                      Talks only to Aidnd.Server over the existing /api
                      contract.
  Aidnd.EditorTools/ Unity Editor package: map builder, scene editor,
                      sprite studio, monster/clue/NPC libraries. Writes the
                      same data/*.json files.
```

**Why keep a separate server process:** the product is server-authoritative
(combat validation, leak-guarded narration) and multiplayer. A Unity
"in-process server" would force client-side trust and break the security
model that `test-projections.ts` exists to protect.

**Packaging (end state):** Unity player + `Aidnd.Server` as a self-contained
.NET single-file binary launched as a child process — the exact pattern the
Tauri shell uses today (free-port probe, health poll, parent-PID watchdog,
data dir in Application Support). We already proved this shape.

## 4. Contracts that do not change

1. **`data/*.json`** — maps, scenes, monsters, clues, mysteries, NPCs,
   sprites, saves. Add a top-level `"schema": 1` field for drift detection;
   no other changes. Saves stay loadable by both stacks during migration.
2. **`/api/*` surface** — the 56 endpoints keep their shapes (JSON bodies,
   bearer auth, SSE narration stream). This is what lets the Unity client be
   built *against the live Node server* while the C# server is written.
3. **oMLX** — OpenAI-compatible chat completions + streaming; DM system
   prompts and personas move verbatim into `Aidnd.Server` resources.
4. **Rules documents** — `data/rules/*.md` stay authoritative; the C# port
   implements them, the tests pin them.

## 5. Phases

### U0 — Foundations (days)
- Install Unity Hub + Unity 6 LTS (pin the version; Personal license is fine
  at this scale). Create `Aidnd.Client` project (2D URP template, pixel-
  perfect camera settings: PPU calibration, no anti-aliasing on sprites).
- Create the .NET solution (Core/Server), xUnit + NUnit wiring, CI job that
  runs both the TS suite (until decommission) and the .NET suite.
- **Deliverable:** empty solution builds; Unity opens a blank 2D scene.

### U1 — Aidnd.Core: the rule engine (3–5 weeks)
Port in dependency order, tests first where they exist:
1. `dice.ts` → rolls, modifiers, advantage (small, pins the RNG contract)
2. `character.ts` + `derived.ts` → ability mods, HP, AC, save DCs
3. `combat.ts` → initiative, movement budget (30 ft), reach (6 ft),
   opportunity attacks, Disengage/Dash/Dodge, Second Wind, group monsters,
   join radius, turn validation — **port `test-combat.ts` verbatim as parity
   tests**; every TS assertion gets a C# twin.
4. `spells.ts` → slot validation order, concentration, Bless +1d4
5. XP/levels/quests/gold, mystery clue discovery rules
6. Projections: `publicWorld`, `publicSceneLayout`, `publicMystery`, NPC
   leak guard — port `test-projections.ts` and `test-admin.ts` in full.
- **Gate 1 (go/no-go):** the ported suite is green and mutation-check one
  rule (break reach validation, watch tests fail). If the port feels
  unfaithful, stop and reconsider — this library is the product's spine.

### U2 — Aidnd.Server (3–4 weeks)
- Persistence layer first: read/write the existing `data/` files byte-for-
  byte compatible (same key order is not required, same semantics are).
  Round-trip test: Node writes a save → C# reads it → C# writes it → Node
  reads it.
- Session orchestration (the `sessions.ts` port): start/join/ready/begin,
  message → DM pipeline, save-on-turn, scene changes, rest, discover,
  action/combat endpoints, sprite presence + heartbeat, lobbies/join codes.
- DM client: OpenAI chat + SSE streaming to clients; bounded history;
  prompt assembly (adventures, difficulties, lore, rules) as embedded
  resources.
- Admin/library endpoints (monsters, clues, sprites, door sync — port
  `sceneDoors.ts` carving algorithm exactly; it has tests now).
- **Gate 2:** run the C# server on a different port and point the *existing
  web client* at it (`VITE_API_BASE`); a full session plays end-to-end
  including combat and narration. This is the strongest parity test
  available and it's nearly free.

### U3 — Unity client core (4–6 weeks; can start after U0 in parallel)
Develop **against the live Node server** (contract §4.2) so client work is
never blocked by U1/U2:
- Data loading: scenes/maps/monsters/NPCs from the API (player-safe
  projections only — the client must never see secrets).
- Scene rendering: port `sceneEngine.ts` semantics (collision, camera
  follow, hotspot interaction, stacked levels, fog) to Unity 2D; props and
  characters as sprites from the export pass (§6).
- Input + movement (WASD/click), interaction (E), exit doors.
- HUD/journal: narration streaming display (SSE via `UnityWebRequest`
  async or native SSE lib), party log, dice panel, combat bar (initiative
  order, action buttons, targeting), NPC dialog, spellbook.
- Character creation + look picker (sprite routes from the catalog).
- **Gate 3:** one location fully playable in Unity — walk, talk, discover
  a clue, fight a goblin group with full server validation, see narration
  stream. Show it to a player; the "does Unity feel right?" decision lives
  here.

### U4 — Multiplayer parity (1–2 weeks)
Sprite presence polling, other players' renders, lobby list/join-by-code,
ready checks, mid-fight join, skip-disconnected-turn rules. (Today this is
HTTP polling; keep it — it works and Unity adds nothing here.)

### U5 — Editor tooling in Unity (3–4 weeks)
Unity Editor windows (EditorToolbox-style layout, same tab model):
- Map builder (locations, links, hub) — writes `data/maps/*.json`
- Scene editor: grid canvas with the *same renderer look* (SpriteRenderer
  preview + walls/props/hotspots/exits palette), doorway auto-carving via
  Aidnd.Core's port, play-test-in-editor button
- Sprite studio: frame authoring/preview, routes assignment
- Libraries: monster/clue/NPC CRUD with placement into scenes
- All writers produce files byte-comparable to today's format (golden-file
  tests against the 51 existing JSONs: load → re-emit → diff).
- **Gate 4:** build a brand-new location entirely in the Unity editor,
  play it in the Unity client, no hand-editing JSON.

### U6 — Packaging and cutover (1–2 weeks)
- .NET single-file publish of Aidnd.Server; Unity player launches it
  (port probe, health poll, watchdog — port `main.rs` logic, ~200 LOC, to
  a small C# launcher or Unity plugin).
- Game mode = the Unity player itself (fullscreen, no chrome — native now).
- Parity checklist sign-off (feature matrix below), then **freeze and
  decommission**: web client, Tauri shell, Node server, esbuild/SEA
  pipeline. The TS repo stays in git history as the reference
  implementation.

## 6. The hidden cost: procedural art → assets

Today's visuals are *code*: `pixelChars.ts` draws characters per-frame and
`sceneRender.ts` draws props/floors procedurally. Unity needs assets:
- One-time Node export script (runs in the *current* repo, before cutover):
  render every `pixelChars` sprite (all frames, all races/looks) and every
  prop kind × floor pattern to PNG sprite sheets → commit under
  `Aidnd.Client/Assets/Art/`.
- Custom sprites in `data/sprites/` are already data-URLs → direct export.
- Floor/wall tiling: bake pattern tiles (stones/planks/tiles/grass/sand)
  once; the engine switches to tilemaps.
- Estimate: 3–5 days including a visual diff pass against the current look.

## 7. Parity checklist (the cutover contract)

Every row must be ✅ in Unity before the TS stack is decommissioned:
multiplayer sessions · lobbies/join codes · save/load round-trip · combat
(validation, reactions, groups, Second Wind) · spells/concentration ·
XP/levels/quests/gold · rests/equip · mystery discovery + leak guards ·
NPC chat/trade/sneak · sprite presence · scene exits/doors/fog/stacked
levels · admin libraries + door sync · sprite studio · custom looks ·
ambient audio · difficulty personas · export case file.

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| `sessions.ts` port drifts from Node behavior | Gate 2 (web client ↔ C# server) + round-trip save tests + record/replay a few real sessions as fixtures |
| Long solo timeline, motivation decay | Every phase ends playable; Gates 1–3 are honest stop points |
| Unity streaming/SSE quirks | Prototype SSE in U0 day one; fallback: chunked JSON polling (already the web fallback pattern) |
| Art fidelity loss in export pass | Golden-image diff of exported sprites vs canvas render |
| Data format drift between editors | Golden-file tests in U5; `"schema": 1` marker |
| Unity version/license churn | Pin LTS; Personal license sufficient; no paid services |
| Two stacks maintained during migration | Hard rule: **no new features** in the TS stack after U0 |

## 9. Effort summary

| Phase | Estimate (solo, part-time pace) |
|---|---|
| U0 Foundations | days |
| U1 Core rule engine | 3–5 weeks |
| U2 C# server | 3–4 weeks |
| U3 Unity client core | 4–6 weeks (parallelizable with U1/U2 after contract freeze) |
| U4 Multiplayer | 1–2 weeks |
| U5 Editor tooling | 3–4 weeks |
| U6 Packaging/cutover | 1–2 weeks |
| Art export pass | 3–5 days |
| **Total** | **~4–6 months part-time**, ~3 months if focused |

## 10. What we deliberately keep from this session's work

- The Tauri sidecar *pattern* (port probe → health poll → watchdog →
  app-data seeding) transfers almost verbatim to the .NET launcher.
- The API-contract-first strategy: the Unity client is built against the
  live server exactly like the web client is today.
- The test suites are the specification — they get ported before the code
  they protect, which is what makes a rewrite of rules logic survivable.
- `data/` never changes. The world outlives the engine.

---

## Progress log

### 2026-12-28 — U0 complete, U1 complete (Gate 1 passed)

**U0:** Unity 6000.7.1f1 + `unity/AidndClient` (URP 2D, `--no-cloud`, Pipeline
package for CLI editor control). .NET 11 solution at `dotnet/Aidnd.slnx`
(Aidnd.Core / Aidnd.Server / Aidnd.Core.Tests).

**U1:** the pure rule engine is ported to `Aidnd.Core` — Tools, Items (27-item
catalog), Appearance, Character/CharacterFactory, DerivedStats, Spells,
Combat/CombatEngine, Xp, the world model + player-safe projections, and the
mystery model + projections. **154 parity tests** in `Aidnd.Core.Tests`,
including `FixedRandom`/`SequenceRandom` reproducing the TS suite's pinned
`Math.random` values (0 → nat 1, 0.5 → 11, 0.999 → 20).

**Gate 1 mutation check:** broke the crit threshold (nat 20 → 18) in both
attack functions — the suite failed exactly where expected; reverted, green.

**Deferred deliberately:** `migrateLegacyCombat` and all file I/O loaders
(U2 persistence); quest-journal derivation and the session integration flow
of `test-combat.ts` (U2); `sceneDoors` carving (U2/U5).

**U1 follow-up (same day):** the last pure pieces ported — `SceneLayout.cs`
(playfield model, solid-default table, whitelist projection; 166 parity tests
total) and `NpcChat.cs` (identity model, system prompt, belt-and-braces
secret leak guard, mystery-NPC fallback folding).
