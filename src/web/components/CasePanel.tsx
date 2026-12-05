import { useEffect, useState } from "react";
import type { PublicMystery, PublicMysteryClue } from "../clientApi";
import { getMystery, discoverClue } from "../clientApi";

export function CasePanel({
  sessionId,
  busy,
  onDiscovered,
  onClose,
  embedded = false,
}: {
  sessionId: string;
  busy: boolean;
  onDiscovered: (payload: unknown) => void;
  onClose: () => void;
  /** In-game menu: no title bar, and no "Discover" shortcut — clues are found in the world. */
  embedded?: boolean;
}) {
  const [mystery, setMystery] = useState<PublicMystery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingClue, setPendingClue] = useState<string | null>(null);

  async function reloadMystery() {
    try {
      const d = await getMystery("marsa-vanily", sessionId);
      setMystery(d.mystery);
    } catch {
      // keep the previous render on a transient refetch failure
    }
  }

  useEffect(() => {
    reloadMystery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  async function handleDiscover(clue: PublicMysteryClue) {
    if (pendingClue) return; // ignore double-submits
    setError(null);
    setPendingClue(clue.id);
    try {
      const payload = await discoverClue(sessionId, clue.id);
      onDiscovered(payload);
      // Refetch so the newly discovered clue's description/tags appear
      await reloadMystery();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPendingClue(null);
    }
  }

  const foundCount = mystery?.clues.filter((c) => c.found).length ?? 0;

  return (
    <div className={`case-panel${embedded ? " embedded" : ""}`}>
      {!embedded && <header className="case-topbar">
        <div>
          <p className="eyebrow">Case file</p>
          <h3>{mystery?.title ?? "Marsa Vanily"}</h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={onClose}>
          Close
        </button>
      </header>}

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
              Clues found: {foundCount} / {mystery.clues.length}
            </span>
            <div className="case-progress-bar">
              <div
                className="case-progress-fill"
                style={{ width: `${(foundCount / Math.max(1, mystery.clues.length)) * 100}%` }}
              />
            </div>
          </div>

          <h4>Clues</h4>
          <ul className="case-clues">
            {mystery.clues.map((clue) => {
              const found = clue.found;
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
                      <p className="case-clue-desc muted">{embedded ? "???" : "Undiscovered"}</p>
                      {!embedded && <button
                        type="button"
                        className="ghost small-btn"
                        onClick={() => handleDiscover(clue)}
                        disabled={busy || pendingClue !== null}
                      >
                        {pendingClue === clue.id ? "…" : "Discover"}
                      </button>}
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
