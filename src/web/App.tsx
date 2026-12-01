import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  type ActionKind,
  type Character,
  type SessionPayload,
  type UiMessage,
  getHealth,
  loadCurrentSession,
  performAction,
  sendMessage,
  startSession,
} from "./clientApi";

function abilityMod(score: number): string {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
}

function CharacterPanel({ character }: { character: Character }) {
  const stats = Object.entries(character.stats) as [keyof Character["stats"], number][];
  const hpPct = character.maxHp > 0 ? Math.round((character.hp / character.maxHp) * 100) : 0;
  return (
    <aside className="panel character-panel">
      <h2>{character.name}</h2>
      <p className="muted">
        {character.race} {character.charClass}
      </p>
      <div className="hp-bar" aria-label={`HP ${character.hp} of ${character.maxHp}`}>
        <div className="hp-fill" style={{ width: `${hpPct}%` }} />
        <span className="hp-text">
          {character.hp} / {character.maxHp}
        </span>
      </div>
      <div className="stat-grid">
        {stats.map(([key, value]) => (
          <div key={key} className="stat">
            <span className="stat-label">{key.toUpperCase()}</span>
            <span className="stat-value">{value}</span>
            <span className="stat-mod">{abilityMod(value)}</span>
          </div>
        ))}
      </div>
      <dl className="meta">
        <div>
          <dt>AC</dt>
          <dd>{character.ac}</dd>
        </div>
        <div>
          <dt>ATK</dt>
          <dd>+{character.attackBonus}</dd>
        </div>
        <div>
          <dt>DMG</dt>
          <dd>
            {character.damageDice[0]}d{character.damageDice[1]}
          </dd>
        </div>
      </dl>
      {character.inventory.length > 0 && (
        <>
          <h3>Inventory</h3>
          <ul className="inventory">
            {character.inventory.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}

function MessageList({ messages, busy }: { messages: UiMessage[]; busy: boolean }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  return (
    <div className="messages" aria-live="polite">
      {messages.map((m, i) => (
        <article key={`${m.role}-${i}`} className={`bubble ${m.role}`}>
          <header>{m.role === "assistant" ? "Duke" : "You"}</header>
          {m.chip && <div className="chip">{m.chip}</div>}
          <div className="bubble-body">{m.content}</div>
        </article>
      ))}
      {busy && (
        <article className="bubble assistant pending">
          <header>Duke</header>
          <div className="bubble-body">
            <span className="dots" aria-label="Thinking">
              <i />
              <i />
              <i />
            </span>
          </div>
        </article>
      )}
      <div ref={endRef} />
    </div>
  );
}

export function App() {
  const [health, setHealth] = useState<{
    model: string;
    hasApiKey: boolean;
    baseUrl: string;
  } | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [character, setCharacter] = useState<Character | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resumeHint, setResumeHint] = useState<string | null>(null);
  const [actionNote, setActionNote] = useState<string | null>(null);

  useEffect(() => {
    getHealth()
      .then((h) =>
        setHealth({ model: h.model, hasApiKey: h.hasApiKey, baseUrl: h.baseUrl }),
      )
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "API unreachable"),
      );

    // Offer to resume current save
    loadCurrentSession()
      .then((payload) => {
        setResumeHint(`Save found: ${payload.character.name} · ${payload.messages.length} msgs`);
        setActionNote("Click “Resume adventure” to continue, or start fresh.");
      })
      .catch(() => setResumeHint(null));
  }, []);

  function applySession(payload: SessionPayload) {
    setSessionId(payload.id);
    setCharacter(payload.character);
    setMessages(payload.messages);
    setResumeHint(null);
    setActionNote(null);
  }

  async function onStart(resumeId?: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await startSession(resumeId);
      applySession(payload);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onResume() {
    setError(null);
    setBusy(true);
    try {
      const payload = await loadCurrentSession();
      applySession(payload);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !input.trim() || busy) return;
    const content = input.trim();
    setInput("");
    setError(null);
    setBusy(true);
    setMessages((prev) => [...prev, { role: "user", content }]);
    try {
      const payload = await sendMessage(sessionId, content);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onAction(kind: ActionKind, opts: { skill?: string; dc?: number; amount?: number } = {}) {
    if (!sessionId || busy) return;
    setError(null);
    setBusy(true);
    setActionNote(null);
    try {
      const payload = await performAction(sessionId, kind, opts);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">aidnd · Odea</p>
          <h1>The Murder of Marsa Vanily</h1>
        </div>
        <div className="topbar-meta">
          {health && (
            <span className={`pill ${health.hasApiKey ? "ok" : "warn"}`}>
              {health.hasApiKey ? "oMLX key set" : "missing OMLX_API_KEY"} ·{" "}
              {health.model}
            </span>
          )}
        </div>
      </header>

      <main className="layout">
        {character ? <CharacterPanel character={character} /> : <aside className="panel" />}

        <section className="panel chat-panel">
          {!sessionId ? (
            <div className="empty-state">
              <h2>Duke awaits</h2>
              <p>
                Start a session to open the adventure. Chat runs through your local oMLX
                server — keep one request at a time if the model is busy.
              </p>
              {resumeHint && (
                <p className="resume-hint">{resumeHint}</p>
              )}
              <div className="empty-actions">
                {resumeHint && (
                  <button type="button" className="primary" onClick={onResume} disabled={busy}>
                    {busy ? "Loading…" : "Resume adventure"}
                  </button>
                )}
                <button
                  type="button"
                  className={resumeHint ? "ghost" : "primary"}
                  onClick={() => onStart()}
                  disabled={busy}
                >
                  {busy ? "Opening scene…" : resumeHint ? "Start fresh" : "Begin adventure"}
                </button>
              </div>
              {actionNote && <p className="muted small">{actionNote}</p>}
            </div>
          ) : (
            <>
              <div className="action-bar">
                <button type="button" className="action attack" onClick={() => onAction("attack")} disabled={busy}>
                  Attack
                </button>
                <button type="button" className="action check" onClick={() => onAction("check", { skill: "str", dc: 15 })} disabled={busy}>
                  STR check
                </button>
                <button type="button" className="action check" onClick={() => onAction("check", { skill: "dex", dc: 15 })} disabled={busy}>
                  DEX check
                </button>
                <button type="button" className="action heal" onClick={() => onAction("heal", { amount: 5 })} disabled={busy}>
                  Heal +5
                </button>
                <button type="button" className="action damage" onClick={() => onAction("damage", { amount: 5 })} disabled={busy}>
                  Damage 5
                </button>
              </div>
              <MessageList messages={messages} busy={busy} />
              <form className="composer" onSubmit={onSubmit}>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="What do you do next?"
                  disabled={busy}
                  autoComplete="off"
                />
                <button type="submit" className="primary" disabled={busy || !input.trim()}>
                  Send
                </button>
              </form>
            </>
          )}
          {error && <p className="error">{error}</p>}
        </section>
      </main>
    </div>
  );
}
