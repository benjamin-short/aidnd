import type { SessionSummary } from "../clientApi";

export function AdventuresPanel({
  sessions,
  currentId,
  onResume,
  onDelete,
}: {
  sessions: SessionSummary[];
  currentId: string | null;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="landing panel">
      <p className="eyebrow">My Adventures</p>
      <h2>Your saves</h2>
      <p className="muted">Resume a save or start fresh.</p>

      {sessions.length === 0 ? (
        <div className="empty-state small">
          <h3>No adventures yet</h3>
          <p className="muted">Create one from the lobby.</p>
        </div>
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
                <button type="button" className="ghost small-btn" onClick={() => onResume(s.id)}>
                  Resume
                </button>
                <button type="button" className="ghost small-btn danger" onClick={() => onDelete(s.id)}>
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
