# Rules — Combat (Baldur's Gate 3 / D&D 5e adapted)

Combat is resolved by hard-coded mechanics (`src/server/combat.ts`); the DM
narrates the results and must never invent damage, hits, or misses.

## Initiative

- At combat start **every combatant** rolls initiative: d20 + DEX mod.
- Ties favor the player. The order is rolled **once** and stands for the
  whole fight.
- A monster that wins initiative strikes as combat begins, before the
  player's first action; thereafter each combatant acts on its slot in the
  order and the round advances when the order wraps around.

## Turn structure

Each round, combatants act in initiative order. On your turn you may:

- **Move** up to your Speed.
- Take **one action** (below).
- Take **one bonus action** — only if something grants one. At level 1
  nothing does; the slot stays empty until a class feature, feat, or item
  says otherwise. Never let the DM improvise a bonus action.
- Take **one reaction** — refreshed at the start of each of your turns
  (Baldur's Gate 3's reaction surge), not once per round.

## Actions

- **Attack** — one weapon attack: d20 + attack bonus vs AC, damage dice +
  STR mod. **Melee only connects within reach** (6 ft ≈ 60 world px); the
  server rejects attacks from further away.
- **Dash** — your movement for this turn is doubled.
- **Disengage** — your movement does not provoke opportunity attacks this
  turn.
- **Dodge** — attacks against you have **disadvantage** (two d20, the DM
  uses the lower) until your start of turn.

## Reactions — opportunity attacks

- When a creature **leaves a hostile's reach** without Disengaging, that
  creature may make one attack as a reaction (an *opportunity attack*).
- In aidnd the player moves through the walkable playfield: ending a combat
  turn within the monster's reach without Disengaging provokes its
  opportunity attack. Breaking away from out of its reach is safe.

## Monsters move

- On its initiative slot a monster **closes distance** (up to its Speed,
  300 px) and strikes if it ends the move within reach. Its position lives
  in the combat state for the duration of the fight.

## Movement

- Speed is **30 ft**; the playfield scales at **10 world px per ft**, so a
  turn's movement budget is **300 px** (Dash: 600 px).
- During a fight the playfield enforces the budget: walking spends it and,
  once exhausted, the player stands until they end their turn. The walked
  distance is reported to the server with each action
  (`movement.used` / `movement.max` per turn).

## Death and defeat

- HP never drops below 0 in code; the DM narrates the consequences of a
  downed hero.
- Victory over a world encounter (a `monster` hotspot) clears that spot for
  the rest of the session (`slain:` flag).
