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

## Joining a fight

- A world encounter includes the initiating hero and every monster in its
  group. Conscious session players within 30 ft of any living enemy in the
  same scene automatically join. Players outside the fight travel independently.
  Practice fights stay solo.
- Late arrivals roll once. Insert them into the order without interrupting
  the acting hero. A slot already passed waits until the next round.
- Only the current hero can move or act in combat. Other participants may
  pass an offline hero's turn after their 10-second presence window expires.

## Turn structure

Each round, combatants act in initiative order. On your turn you may:

- **Move** up to your Speed.
- Take **one action** (below).
- Take a **bonus action** if granted. A Fighter can use Second Wind once
  per encounter while wounded to heal 1d10 + 1 HP, capped at maximum HP.
  This does not consume the main action.
- Reactions refresh at the start of the reacting creature's own turn.

## Actions

- **Attack** — one weapon attack: d20 + attack bonus vs AC, damage dice +
  STR mod. **Melee only connects within reach** (6 ft ≈ 60 world px); the
  server rejects attacks from further away. Select one living enemy.
  A natural 1 misses; a natural 20 hits and doubles the number of damage
  dice, not the modifier. Use the attacker's dice. Damage cannot be negative.
- **Dash** — your movement for this turn is doubled.
- **Disengage** — your movement does not provoke opportunity attacks this
  turn.
- **Dodge** — attacks against you have **disadvantage** (two d20, the DM
  uses the lower) until your start of turn.

## Reactions — opportunity attacks

- Each living enemy gets one automatic reaction against a hero leaving its
  reach. The playfield submits the crossing immediately; the engine also
  checks the walked route on each action. Standing still never provokes. Leaving and returning does.
- Disengage protects subsequent movement, not movement before that action.
  The reaction resolves before the requested action; a downed hero loses it.

## Monsters move

- On its initiative slot a monster targets the nearest conscious
  hero and **closes distance** (up to its Speed,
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
  downed hero. Skip downed combatants. Defeat requires every participating
  hero to be down. Victory requires every monster to be down.
- Victory over a world encounter (a `monster` hotspot) clears that spot for
  the rest of the session (`slain:` flag).
