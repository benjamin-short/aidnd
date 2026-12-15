import type { CombatState, PlayerCombatAction } from "../clientApi";

type Props = {
  combat: NonNullable<CombatState>;
  busy: boolean;
  /** px walked so far this turn (reported by the playfield) */
  walked: number;
  onAction: (action: PlayerCombatAction) => void;
};

/**
 * BG3-style combat strip under the playfield: turn banner, the movement
 * budget for this turn, and the action buttons (one action per turn, then
 * END TURN to let the monster act).
 */
export function CombatBar({ combat, busy, walked, onAction }: Props) {
  const max = combat.movement?.max ?? 300;
  const used = Math.max(0, Math.min(walked, max));
  const left = max - used;
  const spent = combat.actionUsed === true;
  const act = (a: PlayerCombatAction) => () => onAction(a);
  return (
    <div className="combat-bar" role="group" aria-label="Combat actions">
      <div className="combat-bar-banner">
        <span className="combat-turn">⚔ YOUR TURN</span>
        <span className="combat-meta">
          ROUND {combat.round} · {combat.monster.name.toUpperCase()} {combat.monster.hp}/{combat.monster.maxHp}
        </span>
        {(combat.dodging || combat.disengaged || spent) && (
          <span className="combat-flags">
            {combat.dodging ? <b>dodging</b> : null}
            {combat.disengaged ? <b>disengaged</b> : null}
            {spent ? <b className="spent">action spent</b> : null}
          </span>
        )}
      </div>
      <div className="combat-bar-move" title="Movement left this turn">
        <span className="combat-move-label">MOVE</span>
        <span className={`combat-move-num${left === 0 ? " spent" : ""}`}>
          {left}/{max}
        </span>
      </div>
      <div className="combat-bar-actions">
        <button type="button" className="px-btn red" disabled={busy || spent} onClick={act("attack")}>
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
      </div>
    </div>
  );
}
