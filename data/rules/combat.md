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
  pass an offline hero's turn after their 5-second presence window expires.

## Turn structure

Each round, combatants act in initiative order. On your turn you may:

- **Move** up to your Speed.
- Take **one action** (below).
- Take a **bonus action** if granted. A Fighter can use Second Wind once
  per encounter while wounded to heal 1d10 + 1 HP, capped at maximum HP.
  This does not consume the main action.
- Reactions refresh at the start of the reacting creature's own turn.

## Attacks, advantage, and conditions

- **Advantage / disadvantage** — any roll may carry advantage (roll 2d20, keep
  the higher) or disadvantage (keep the lower). If both apply they cancel.
  Sources: being **hidden** when you attack (advantage), the target being
  **prone** (advantage for melee, disadvantage for ranged), the target being
  **paralyzed** (advantage, and melee hits against it are critical), the
  target being **grappled** (advantage), attacker **prone/poisoned/frightened**
  (disadvantage), the target **dodging** (disadvantage).
- **Bless** — a concentration spell granting +1d4 to attacks and saves for
  the party. Attacks roll the d4 in addition to the d20.
- **Crits** double the number of damage dice, never the modifier.
- **Prone** is a condition that lasts until the creature stands (it can
  stand by spending half its movement — not yet implemented) or is cleared.
- **Paralyzed** — cannot move or act; attacks against it have advantage and
  melee hits are critical.
- **Grappled** — cannot move; attacks against it have advantage.
- **Poisoned / Frightened** — disadvantage on attacks.
- **Burning** — takes 1d6 fire at the start of its turn; surfaces and
  burning spells apply it.

## Weapons, armor and gear

Characters carry an inventory; **equipped** weapon/armor/shield determine
their combat stats (see `src/server/derived.ts`):

- **Attack bonus** = proficiency (2 at level 1, +1 per 4 levels) + the
  higher of STR/DEX for finesse weapons, DEX for ranged, otherwise STR.
- **AC** = armor base + DEX (capped by the armor) + shield bonus. Unarmored
  AC = 10 + DEX.
- **Damage dice** come from the equipped weapon; melee weapons with the
  *versatile* property use the larger die when wielded one-handed is not in
  play (this build uses the larger die).
- **Ranged weapons** (shortbow/longbow/thrown) may attack at range
  (80/320 ft and 20/60 ft respectively). Melee weapons reach 6 ft.

## Actions

- **Attack** — one weapon attack: d20 + attack bonus vs AC. **Melee only
  connects within reach** (6 ft ≈ 60 world px); the server rejects attacks
  from further away. Select one living enemy. A natural 1 misses; a natural
  20 hits and doubles the number of damage dice, not the modifier.
- **Cast** — a cantrip or leveled spell. Cantrips are free; leveled spells
  spend a slot of their level or higher. Spell attacks use INT/WIS +
  proficiency; save spells roll the target's save against your DC
  (8 + ability mod + proficiency). Concentration spells end if you are
  incapacitated (not yet enforced) or cast another concentration spell.
- **Oil** — pour an oil flask at your feet, creating an oil surface. Fire
  ignites it; anyone standing in the fire burns.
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

## Surfaces

Oil and fire occupy a radius on the floor. Fire damages every creature
standing in it for 1d6 at the start of its turn and burns out after two
rounds. Oil ignites when it takes fire damage (a fire spell cast at or near
it, or a torch — not yet implemented).

## XP and levels

Winning a fight awards the sum of the monsters' XP values to every hero who
took part. Thresholds (XP → level): 0/100/300/600/1000/1500 for levels
1–6. Each level grants +1 max HP per level (min 1) and, for casters,
restores and grows their spell slots.

## Death and defeat

- HP never drops below 0 in code; the DM narrates the consequences of a
  downed hero. Skip downed combatants. Defeat requires every participating
  hero to be down. Victory requires every monster to be down.
- Victory over a world encounter (a `monster` hotspot) clears that spot for
  the rest of the session (`slain:` flag).
