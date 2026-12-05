import { useState } from "react";
import { talkToNpc } from "../clientApi";
import type { PublicWorldNpc } from "../clientApi";

type Props = {
  npc: PublicWorldNpc;
  sessionId?: string | null;
  characterName?: string;
  onClose: () => void;
};

type Line = { role: "npc" | "player"; text: string };

export function NpcDialog({ npc, sessionId, characterName, onClose }: Props) {
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setLines((prev) => [...prev, { role: "player", text: message }]);
    setBusy(true);
    try {
      const { reply } = await talkToNpc(npc.id, message, sessionId ?? undefined, characterName);
      setLines((prev) => [...prev, { role: "npc", text: reply }]);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="npc-dialog-overlay" onClick={onClose}>
      <div className="npc-dialog panel" onClick={(e) => e.stopPropagation()}>
        <header className="npc-dialog-head">
          <div>
            <p className="eyebrow">{npc.type}{npc.disposition ? ` · ${npc.disposition}` : ""}</p>
            <h3>{npc.name}</h3>
          </div>
          <button type="button" className="ghost small-btn" onClick={onClose}>
            Close
          </button>
        </header>
        <p className="muted small npc-dialog-desc">{npc.description}</p>

        <div className="npc-dialog-log">
          {lines.length === 0 && (
            <p className="muted small">Say something to {npc.name}. They only know what they know.</p>
          )}
          {lines.map((line, i) => (
            <p key={i} className={`npc-line ${line.role}`}>
              <strong>{line.role === "npc" ? npc.name : "You"}:</strong> {line.text}
            </p>
          ))}
          {busy && <p className="muted small">…</p>}
        </div>

        {error && <p className="error">{error}</p>}

        <form
          className="npc-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Speak to ${npc.name}…`}
            disabled={busy}
            autoFocus
            autoComplete="off"
          />
          <button type="submit" className="primary" disabled={busy || !input.trim()}>
            Speak
          </button>
        </form>
      </div>
    </div>
  );
}