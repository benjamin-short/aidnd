import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  type Character,
  type SessionPayload,
  type UiMessage,
  getHealth,
  rollDice,
  sendMessage,
  startSession,
} from "./clientApi";

function abilityMod(score: number): string {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
}

function CharacterPanel({ character }: { character: Character }) {
  const stats = Object.entries(character.stats) as [keyof Character["stats"], number][];
  return (
    <aside className="panel character-panel">
      <h2>{character.name}</h2>
      <p className="muted">
        {character.race} {character.charClass}
      </p>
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
          <dt>HP</dt>
          <dd>
            {character.hp} / {character.maxHp}
          </dd>
        </div>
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
  const [diceNote, setDiceNote] = useState<string | null>(null);

  useEffect(() => {
    getHealth()
      .then((h) =>
        setHealth({ model: h.model, hasApiKey: h.hasApiKey, baseUrl: h.baseUrl }),
      )
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : "API unreachable"),
      );
  }, []);

  function applySession(payload: SessionPayload) {
    setSessionId(payload.id);
    setCharacter(payload.character);
    setMessages(payload.messages);
  }

  async function onStart() {
    setError(null);
    setBusy(true);
    try {
      const payload = await startSession();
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
    // Optimistic user bubble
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

  async function onRoll() {
    try {
      const r = await rollDice(20);
      setDiceNote(`d20 → ${r.total}`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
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
          <button type="button" className="ghost" onClick={onRoll} disabled={busy}>
            Roll d20
          </button>
          {diceNote && <span className="dice-note">{diceNote}</span>}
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
              <button type="button" className="primary" onClick={onStart} disabled={busy}>
                {busy ? "Opening scene…" : "Begin adventure"}
              </button>
            </div>
          ) : (
            <>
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
