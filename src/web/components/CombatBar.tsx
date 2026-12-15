import type { CombatState, PlayerCombatAction } from "../clientApi";

type Props = {
  combat: NonNullable<CombatState>;
  busy: boolean;
  /** px walked so far this turn (reported by the playfield) */
  walked: number;
  /** null = reach unknown (practice fight); false = must move closer to attack */
  inReach: boolean | null;
  onAction: (action: PlayerCombatAction) => void;
};

/**
 * Compact BG3-style combat strip under the playfield: turn, foe, movement,
 * and the action buttons — one line so the map keeps the space.
 */
export function CombatBar({ combat, busy, walked, inReach, onAction }: Props) {
  const max = combat.movement?.max ?? 300;
  const used = Math.max(0, Math.min(walked, max));
  const left = max - used;
  const spent = combat.actionUsed === true;
  const canAttack = !busy && !spent && inReach !== false;
  const act = (a: PlayerCombatAction) => () => onAction(a);
  return (
    <div className="combat-bar" role="group" aria-label="Combat actions">
      <span className="combat-turn">⚔ YOUR TURN</span>
      <span className="combat-meta">
        R{combat.round} · {combat.monster.name.toUpperCase()} {combat.monster.hp}/{combat.monster.maxHp}
        {combat.dodging ? " · dodging" : ""}
        {combat.disengaged ? " · disengaged" : ""}
        {spent ? <b className="spent"> · action spent</b> : null}
      </span>
      <span className={`combat-move${left === 0 ? " spent" : ""}`} title="Movement left this turn">
        MOVE {left}/{max}
      </span>
      <span className="combat-bar-actions">
        {inReach === false && <span className="combat-outlaw" title="Move closer to attack">OUT OF REACH</span>}
        <button type="button" className="px-btn red" disabled={!canAttack} onClick={act("attack")}>
          ATTACK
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
        <button type="button" className="px-btn gold" disabled={busy} onClick={act("end-turn")}>
          END TURN
        </button>
      </span>
    </div>
  );
}
