import { useEffect, useState } from "react";
import type { LobbySummary, PresenceEntry } from "../clientApi";
import { getLobbies, getPresence } from "../clientApi";

export function LobbyList({
  onJoin,
  onInvite,
  onBegin,
  onEnd,
  onJoinByCode,
  busy,
  error,
}: {
  onJoin: (id: string) => void;
  onInvite: (id: string, username: string) => Promise<void>;
  onBegin: (id: string) => void;
  onEnd: (id: string) => void;
  onJoinByCode?: (code: string) => Promise<void>;
  busy: boolean;
  error: string | null;
}) {
  const [online, setOnline] = useState<PresenceEntry[]>([]);
  const [lobbies, setLobbies] = useState<LobbySummary[]>([]);
  const [inviteInputs, setInviteInputs] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);

  async function refresh() {
    setRefreshing(true);
    try {
      const [p, l] = await Promise.all([getPresence(), getLobbies()]);
      setOnline(p.online);
      setLobbies(l.lobbies);
    } catch {
      // ignore — lobby is best-effort
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="panel lobbies-panel">
      <div className="saves-head">
        <h2>Open lobbies</h2>
        <button type="button" className="ghost small-btn" onClick={refresh} disabled={refreshing}>
          {refreshing ? "…" : "Refresh"}
        </button>
      </div>

      <div className="online-row">
        <span className="muted small">Online</span>
        {online.length === 0 ? (
          <span className="muted small">— nobody yet</span>
        ) : (
          <ul className="online-list">
            {online.map((p) => (
              <li key={p.userId} className="online-chip">
                {p.username}
                {p.sessionId ? <span className="online-in-session">in a session</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      {lobbies.length === 0 ? (
        <p className="muted">No open lobbies. Create one with “Create lobby” below.</p>
      ) : (
        <ul className="lobbies-list">
          {lobbies.map((l) => (
            <li key={l.id} className="lobby-item">
              <div className="save-meta">
                <strong>{l.name}</strong>
                <span className="muted small">
                  {l.dmName} · {l.difficulty} · {l.characterName}
                </span>
                <span className="muted small">
                  {l.players.length} player{l.players.length === 1 ? "" : "s"}
                  {l.invited.length > 0 ? ` · ${l.invited.length} invited` : ""}
                  {l.isMine ? " · yours" : ""}
                  {l.invitedToMe ? " · invited!" : ""}
                </span>
                {l.shareCode && (
                  <span className="share-code">
                    Code: <strong>{l.shareCode}</strong>
                  </span>
                )}
              </div>
              <div className="save-actions">
                {l.isMine ? (
                  <>
                    <button type="button" className="primary small-btn" onClick={() => onBegin(l.id)} disabled={busy}>
                      Begin
                    </button>
                    <button type="button" className="ghost small-btn danger" onClick={() => onEnd(l.id)} disabled={busy}>
                      End
                    </button>
                  </>
                ) : (
                  <button type="button" className="primary small-btn" onClick={() => onJoin(l.id)} disabled={busy}>
                    {l.alreadyJoined ? "Rejoin" : "Join"}
                  </button>
                )}
              </div>
              {l.isMine && (
                <form
                  className="invite-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const username = inviteInputs[l.id]?.trim();
                    if (!username) return;
                    onInvite(l.id, username).then(() =>
                      setInviteInputs((prev) => ({ ...prev, [l.id]: "" })),
                    );
                  }}
                >
                  <input
                    value={inviteInputs[l.id] ?? ""}
                    onChange={(e) => setInviteInputs((prev) => ({ ...prev, [l.id]: e.target.value }))}
                    placeholder="Invite by username"
                    autoComplete="off"
                  />
                  <button type="submit" className="ghost small-btn" disabled={busy || !(inviteInputs[l.id] ?? "").trim()}>
                    Invite
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="invite-form"
        onSubmit={(e) => {
          e.preventDefault();
          const code = codeInput.trim();
          if (!code) return;
          setCodeError(null);
          onJoinByCode?.(code)?.catch?.((e: unknown) => {
            setCodeError(e instanceof Error ? e.message : String(e));
          });
        }}
      >
        <input
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value)}
          placeholder="Enter share code (e.g. A1B-C2D)"
          autoComplete="off"
        />
        <button type="submit" className="ghost small-btn" disabled={busy || !codeInput.trim()}>
          Join by code
        </button>
      </form>
      {codeError && <p className="error inline">{codeError}</p>}

      {error && <p className="error inline">{error}</p>}
    </section>
  );
}
