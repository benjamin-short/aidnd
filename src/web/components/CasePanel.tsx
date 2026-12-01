import { useEffect, useState } from "react";
import type { Mystery, MysteryClue } from "../clientApi";
import { getMystery, discoverClue } from "../clientApi";

export function CasePanel({
  sessionId,
  knownClues,
  busy,
  onDiscovered,
  onClose,
}: {
  sessionId: string;
  knownClues: string[];
  busy: boolean;
  onDiscovered: (payload: unknown) => void;
  onClose: () => void;
}) {
  const [mystery, setMystery] = useState<Mystery | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getMystery("marsa-vanily", sessionId)
      .then((d) => setMystery(d.mystery))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [sessionId]);

  async function handleDiscover(clue: MysteryClue) {
    setError(null);
    try {
      const payload = await discoverClue(sessionId, clue.id);
      onDiscovered(payload);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const known = new Set(knownClues);

  return (
    <div className="case-panel">
      <header className="case-topbar">
        <div>
          <p className="eyebrow">Case file</p>
          <h3>{mystery?.title ?? "Marsa Vanily"}</h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={onClose}>
          Close
        </button>
      </header>

      {error && <p className="error inline">{error}</p>}

      {!mystery ? (
        <p className="muted">Loading case…</p>
      ) : (
        <>
          <p className="muted small">
            {mystery.summary}
          </p>
          <div className="case-progress">
            <span className="muted small">
              Clues found: {knownClues.length} / {mystery.clues.length}
            </span>
            <div className="case-progress-bar">
              <div
                className="case-progress-fill"
                style={{ width: `${(knownClues.length / Math.max(1, mystery.clues.length)) * 100}%` }}
              />
            </div>
          </div>

          <h4>Clues</h4>
          <ul className="case-clues">
            {mystery.clues.map((clue) => {
              const found = known.has(clue.id);
              return (
                <li key={clue.id} className={`case-clue ${found ? "found" : ""}`}>
                  <div className="case-clue-head">
                    <span className="case-clue-name">{clue.name}</span>
                    {found && <span className="pill ok">Found</span>}
                  </div>
                  {found ? (
                    <p className="case-clue-desc">{clue.description}</p>
                  ) : (
                    <>
                      <p className="case-clue-desc muted">Undiscovered</p>
                      <button
                        type="button"
                        className="ghost small-btn"
                        onClick={() => handleDiscover(clue)}
                        disabled={busy}
                      >
                        Discover
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>

          <h4>NPCs</h4>
          <ul className="case-npcs">
            {mystery.npcs.map((n) => (
              <li key={n.id}>
                <strong>{n.name}</strong>
                <span className="muted small">
                  {n.role} · {n.location} · {n.disposition}
                </span>
                <span className="muted small">{n.description}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
