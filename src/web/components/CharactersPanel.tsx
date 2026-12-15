import {SpriteAvatar} from "./SpriteAvatar";
import {heroStyle} from "../pixelChars";
import type { Character } from "../clientApi";

export function CharactersPanel({
  roster,
  selected,
  onSelect,
  onCreate,
}: {
  roster: Character[];
  selected: Character | null;
  onSelect: (character: Character) => void;
  onCreate: () => void;
}) {
  return (
    <div className="landing panel">
      <div className="landing-head">
        <div>
          <p className="eyebrow">My Characters</p>
          <h2>Your roster</h2>
          <p className="muted">{roster.length} character{roster.length === 1 ? "" : "s"} — your characters travel with you.</p>
        </div>
        <button type="button" className="primary" onClick={onCreate}>
          Create a Character
        </button>
      </div>

      {roster.length === 0 ? (
        <div className="empty-state small">
          <h3>No characters yet</h3>
          <p className="muted">Create your first character to begin.</p>
        </div>
      ) : (
        <ul className="roster-grid">
          {roster.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={`roster-card ${selected?.id === c.id ? "selected" : ""}`}
                onClick={() => onSelect(c)}
              >
                <SpriteAvatar style={heroStyle(c)}/>
                <span className="roster-card-name">{c.name}</span>
                <span className="muted small">{c.race} {c.charClass}</span>
                <span className="muted small">HP {c.hp}/{c.maxHp} · AC {c.ac}</span>
                {c.creatorName && <span className="muted small">Created by {c.creatorName}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
