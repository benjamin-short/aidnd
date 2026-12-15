import { useEffect, useRef } from "react";
import type { Character, Combatant, CombatState, PlayerCombatAction } from "../clientApi";
import { COMBAT_REACH_PX, isMonsterCombatant } from "../clientApi";
import { PLAYER_STYLE, characterSprite, monsterStyle, type CharStyle } from "../pixelChars";

/** The character sprite as a small DOM canvas (pixel-scaled, no smoothing). */
function SpriteAvatar({ style }: { style: CharStyle }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const sprite = characterSprite(style, "idle");
    const scale = 3;
    c.width = sprite.width * scale;
    c.height = sprite.height * scale;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(sprite, 0, 0, c.width, c.height);
  }, [style]);
  return <canvas ref={ref} className="combat-avatar" aria-hidden="true" />;
}

type Props = {
  combat: NonNullable<CombatState>;
  character: Character;
  heroId?: string;
  distances: Record<string, number>;
  busy: boolean;
  /** px walked so far this turn (reported by the playfield) */
  walked: number;
  /** the attack target's id (validated by the parent) */
  targetId: string | null;
  /** null = reach unknown (practice fight); false = must move closer to attack */
  inReach: boolean | null;
  /** Click a monster card (or its sprite) to make it the target. */
  onSelect: (id: string) => void;
  onAction: (action: PlayerCombatAction) => void;
};

/**
 * BG3-style combat strip above the playfield: combatant avatar cards in
 * initiative order (click a monster to target it), the movement budget, and
 * the action buttons — one compact line so the map keeps the space.
 */
export function CombatBar({
  combat,
  character,
  heroId,
  distances,
  busy,
  walked,
  targetId,
  inReach,
  onSelect,
  onAction,
}: Props) {
  const max = combat.movement?.max ?? 300;
  const used = Math.max(0, Math.min(walked, max));
  const left = Math.round(max - used);
  const spent = combat.actionUsed === true;
  const canAttack = !!targetId && !busy && !spent && inReach !== false;
  const act = (a: PlayerCombatAction) => () => onAction(a);

  // cards follow the initiative order; anyone missing from it trails at the end
  const order = combat.initiative?.order ?? [];
  const known = order.map((id) => combat.combatants.find((c) => c.id === id)).filter((c): c is Combatant => Boolean(c));
  const ordered = [...known, ...combat.combatants.filter((c) => !order.includes(c.id))];
  const actingId = order[combat.initiative?.cursor ?? 0];
  const acting = ordered.find((c) => c.id === actingId);
  const hero = ordered.find((c) => c.id === heroId);
  const target = ordered.find((c) => c.id === targetId && isMonsterCombatant(c) && c.alive) ?? null;

  return (
    <div className="combat-bar" role="group" aria-label="Combat">
      <div className="combat-cards">
        {ordered.map((c) => {
          const mine = c.id === heroId;
          const m = isMonsterCombatant(c) ? c : null;
          const dead = c.hp <= 0;
          const selected = m != null && c.id === targetId;
          const hp = dead ? "DOWN" : `${c.hp}/${c.maxHp}`;
          return (
            <button
              key={c.id}
              type="button"
              className={[
                "combat-card",
                mine ? "mine" : "",
                selected ? "selected" : "",
                dead ? "dead" : "",
                c.id === actingId ? "acting" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-pressed={selected}
              disabled={!m || dead || busy}
              onClick={() => onSelect(c.id)}
              title={
                m
                  ? `${m.name} · AC ${m.ac} · initiative ${c.initiative.total}`
                  : `${c.name} · initiative ${c.initiative.total}`
              }
            >
              <SpriteAvatar style={m ? monsterStyle(m.refId) : PLAYER_STYLE} />
              <span className="combat-card-name">{mine ? "YOU" : c.name}</span>
              <span className="combat-card-hp">{hp}</span>
              {m && !dead && distances[c.id] != null && (
                <span className={`combat-distance ${distances[c.id]! <= COMBAT_REACH_PX ? "near" : ""}`}>
                  {Math.ceil(distances[c.id]! / 10)} ft
                </span>
              )}
              <span className="combat-card-init" title="Initiative">
                {c.initiative.total}
              </span>
            </button>
          );
        })}
      </div>
      <div className="combat-controls">
        <span className="combat-flag">
          {acting?.kind === "monster"
            ? `${acting?.name}’s turn`
            : combat.resolving
              ? "RESOLVING…"
              : !hero
                ? combat.source
                  ? "WITHIN 30 FT TO JOIN"
                  : "PRACTICE"
                : actingId === heroId
                  ? "YOUR TURN"
                  : `${acting?.name}'s turn`}
        </span>
        {hero && heroId !== actingId && combat.offlineTurn && !combat.resolving && (
          <button type="button" className="px-btn" onClick={act("skip-offline")}>
            SKIP OFFLINE TURN
          </button>
        )}
        {!target && !busy && <span className="combat-flag">SELECT TARGET</span>}
        {hero && actingId === heroId && (
          <>
            <span className={`combat-move${left === 0 ? " spent" : ""}`} title="Movement left this turn">
              MOVE {left}/{max}
            </span>
            {combat.dodging ? <span className="combat-flag">dodging</span> : null}
            {combat.disengaged ? <span className="combat-flag">disengaged</span> : null}
            {spent ? <span className="combat-flag spent">action spent</span> : null}
            {inReach === false ? <span className="combat-flag spent">out of reach</span> : null}
            <span className="combat-bar-actions">
              <button type="button" className="px-btn red" disabled={!canAttack} onClick={act("attack")}>
                ATTACK{target ? ` ▸ ${target.name.toUpperCase()}` : ""}
              </button>
              <button type="button" className="px-btn" disabled={busy || spent} onClick={act("dash")}>
                DASH
              </button>
              <button type="button" className="px-btn" disabled={busy || spent} onClick={act("disengage")}>
                DISENGAGE
              </button>
              <button type="button" className="px-btn" disabled={busy || spent} onClick={act("dodge")}>
                DODGE
              </button>
              {hero.kind === "player" && character.charClass.toLowerCase() === "fighter" && !hero.windUsed && (
                <button
                  type="button"
                  className="px-btn"
                  disabled={busy || character.hp >= character.maxHp}
                  onClick={act("second-wind")}
                  title="Bonus action · heal 1d10+1 once per fight"
                >
                  SECOND WIND
                </button>
              )}
              <button type="button" className="px-btn gold" disabled={busy} onClick={act("end-turn")}>
                END TURN
              </button>
            </span>
          </>
        )}
        {combat.lastExchange && (
          <span role="status" className="combat-log" title={combat.lastExchange}>
            {combat.lastExchange}
          </span>
        )}
      </div>
    </div>
  );
}
