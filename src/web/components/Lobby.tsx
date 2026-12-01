import { useState } from "react";
import type { Adventure, Character, Difficulty, SessionSummary, User } from "../clientApi";

export function Lobby({
  user,
  adventures,
  selectedAdventureId,
  onSelectAdventure,
  difficulties,
  sessions,
  currentId,
  character,
  onLogin,
  onLogout,
  onStart,
  onCreateLobby,
  onResume,
  onDelete,
  busy,
  error,
}: {
  user: User | null;
  adventures: Adventure[];
  selectedAdventureId: string;
  onSelectAdventure: (adventure: Adventure) => void;
  difficulties: Difficulty[];
  sessions: SessionSummary[];
  currentId: string | null;
  character: Character | null;
  onLogin: () => void;
  onLogout: () => void;
  onStart: (difficulty: string, name: string) => void;
  onCreateLobby: (difficulty: string, name: string) => void;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
  busy: boolean;
  error: string | null;
}) {
  const [difficulty, setDifficulty] = useState("neutral");
  const [saveName, setSaveName] = useState("");

  return (
    <div className="lobby">
      <div className="lobby-top">
        <div className="auth-chip">
          {user ? (
            <>
              <span>
                {user.username}
              </span>
              <button type="button" className="ghost small-btn" onClick={onLogout}>
                Log out
              </button>
            </>
          ) : (
            <button type="button" className="ghost small-btn" onClick={onLogin}>
              Sign in
            </button>
          )}
        </div>
      </div>

      <section className="panel lobby-start">
        <h2>New adventure</h2>
        <p className="muted small">
          Choose an adventure, then a DM — their name, tone, and how mean they are.
        </p>

        <div className="adventure-grid" role="radiogroup" aria-label="Adventure">
          {adventures.map((a) => (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={selectedAdventureId === a.id}
              className={`adventure-card ${selectedAdventureId === a.id ? "selected" : ""}`}
              onClick={() => onSelectAdventure(a)}
            >
              <span className="adventure-icon" aria-hidden="true">{a.theme.icon}</span>
              <span className="adventure-title">{a.title}</span>
              <span className="adventure-tagline">{a.tagline}</span>
              <span className="adventure-atmosphere">{a.theme.atmosphere}</span>
            </button>
          ))}
        </div>


        <div className="difficulty-grid" role="radiogroup" aria-label="Difficulty">
          {difficulties.map((d) => (
            <button
              key={d.id}
              type="button"
              role="radio"
              aria-checked={difficulty === d.id}
              className={`difficulty-card ${difficulty === d.id ? "selected" : ""} level-${d.level}`}
              onClick={() => setDifficulty(d.id)}
            >
              <span className="difficulty-dm">{d.dmName}</span>
              <span className="difficulty-label">{d.label}</span>
              <span className="difficulty-tagline">{d.tagline}</span>
            </button>
          ))}
        </div>

        <label className="field">
          <span>Save name</span>
          <input
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder={character ? `${character.name}'s adventure` : "My adventure"}
          />
        </label>

        {character ? (
          <p className="muted small character-ready">
            Character: <strong>{character.name}</strong> · {character.race} {character.charClass} · HP {character.hp}/{character.maxHp}
          </p>
        ) : (
          <p className="muted small">No character yet — create one above, or use the default Hero.</p>
        )}

        <div className="start-actions">
          <button
            type="button"
            className="primary"
            onClick={() => onStart(difficulty, saveName)}
            disabled={busy}
          >
            {busy ? "Opening…" : "New game"}
          </button>
          <button
            type="button"
            className="ghost"
            onClick={() => onCreateLobby(difficulty, saveName)}
            disabled={busy}
            title="Create a lobby for others to join, then start the adventure"
          >
            Create lobby
          </button>
        </div>
        <p className="muted small">
          {sessions.length > 0 ? `Continue from a save below, or start fresh.` : "No saves yet — this starts fresh."}
        </p>
        {error && <p className="error inline">{error}</p>}
      </section>

      <section className="panel saves-panel">
        <div className="saves-head">
          <h2>Saves</h2>
          {currentId && <span className="pill ok">current</span>}
        </div>
        {sessions.length === 0 ? (
          <p className="muted">No saves yet.</p>
        ) : (
          <ul className="saves-list">
            {sessions.map((s) => (
              <li key={s.id} className={s.id === currentId ? "current" : ""}>
                <div className="save-meta">
                  <strong>{s.name}</strong>
                  <span className="muted small">
                    {s.difficulty} · {new Date(s.updatedAt).toLocaleString()}
                    {s.ownerId ? "" : " · shared"}
                  </span>
                </div>
                <div className="save-actions">
                  <button type="button" className="ghost small-btn" onClick={() => onResume(s.id)} disabled={busy}>
                    Resume
                  </button>
                  <button type="button" className="ghost small-btn danger" onClick={() => onDelete(s.id)} disabled={busy}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
