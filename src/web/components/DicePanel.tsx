import { useState } from "react";
import type { DiceResult } from "../clientApi";

const DICE_TYPES = [4, 6, 8, 10, 12, 20, 100];

export function DicePanel({
  history,
  onRoll,
  busy,
  onClose,
  embedded = false,
}: {
  history: DiceResult[];
  onRoll: (sides: number, numDice: number, modifier: number) => void;
  busy: boolean;
  onClose: () => void;
  embedded?: boolean;
}) {
  const [numDice, setNumDice] = useState(1);
  const [modifier, setModifier] = useState(0);

  return (
    <div className={`dice-panel${embedded ? " embedded" : ""}`}>
      {!embedded && <header className="case-topbar">
        <div>
          <p className="eyebrow">Dice</p>
          <h3>Roll</h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={onClose}>
          Close
        </button>
      </header>}

      <div className="dice-controls">
        <label className="dice-control">
          <span>Dice</span>
          <select value={numDice} onChange={(e) => setNumDice(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="dice-control">
          <span>Modifier</span>
          <input
            type="number"
            value={modifier}
            onChange={(e) => setModifier(Number(e.target.value) || 0)}
            min={-20}
            max={20}
          />
        </label>
      </div>

      <div className="dice-grid">
        {DICE_TYPES.map((d) => (
          <button
            key={d}
            type="button"
            className="dice-btn"
            onClick={() => onRoll(d, numDice, modifier)}
            disabled={busy}
          >
            d{d}
          </button>
        ))}
      </div>

      <h4>History</h4>
      {history.length === 0 ? (
        <p className="muted small">No rolls yet.</p>
      ) : (
        <ul className="dice-history">
          {[...history].reverse().slice(0, 10).map((r, i) => (
            <li key={`${r.timestamp}-${i}`} className="dice-history-item">
              <span className="dice-label">{r.label}</span>
              <span className="dice-total">{r.total}</span>
              <span className="muted small">
                ({r.rolls.join(", ")}
                {r.modifier !== 0 ? ` ${r.modifier >= 0 ? "+" : ""}${r.modifier}` : ""})
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
