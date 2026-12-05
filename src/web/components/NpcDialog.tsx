import { useRef, useState } from "react";
import { sendMessageStream, talkToNpc, type PublicWorldNpc } from "../clientApi";

type Props = {
  /** "npc" = in-character NPC dialogue; "narrator" = talk to the DM. */
  mode: "npc" | "narrator";
  /** Required in npc mode. */
  npc?: PublicWorldNpc;
  /** DM name shown as the narrator's title. */
  dmName?: string;
  sessionId?: string | null;
  characterName?: string;
  onClose: () => void;
};

type Line = { role: "npc" | "player"; text: string };

export function NpcDialog({ mode, npc, dmName, sessionId, characterName, onClose }: Props) {
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closedRef = useRef(false);

  const title = mode === "npc" ? npc?.name ?? "Someone" : dmName ?? "Narrator";
  const subtitle =
    mode === "npc"
      ? `${npc?.type ?? "npc"}${npc?.disposition ? ` · ${npc.disposition}` : ""}`
      : "narrator";
  const description =
    mode === "npc" ? npc?.description ?? "" : `${dmName ?? "The DM"} listens and narrates the scene.`;

  async function send() {
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setLines((prev) => [...prev, { role: "player", text: message }]);
    setBusy(true);
    try {
      if (mode === "npc" && npc) {
        const { reply } = await talkToNpc(npc.id, message, sessionId ?? undefined, characterName);
        if (!closedRef.current) setLines((prev) => [...prev, { role: "npc", text: reply }]);
      } else {
        if (!sessionId) throw new Error("No active session to narrate to.");
        // Stream the narrator's reply into a live line.
        setLines((prev) => [...prev, { role: "npc", text: "" }]);
        await sendMessageStream(
          sessionId,
          message,
          (chunk) => {
            if (closedRef.current) return;
            setLines((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              if (last && last.role === "npc") next[next.length - 1] = { ...last, text: last.text + chunk };
              return next;
            });
          },
        );
      }
    } catch (e: unknown) {
      if (!closedRef.current) {
        // drop an empty half-streamed narrator line so the log stays clean
        setLines((prev) =>
          prev[prev.length - 1]?.role === "npc" && prev[prev.length - 1].text === ""
            ? prev.slice(0, -1)
            : prev,
        );
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      if (!closedRef.current) setBusy(false);
    }
  }

  const close = () => {
    closedRef.current = true;
    onClose();
  };

  return (
    <div className="npc-dialog-overlay" onClick={close}>
      <div className="npc-dialog-wrap" onClick={(e) => e.stopPropagation()}>
        <div className="npc-bubble-tail" aria-hidden="true" />
        <div className="npc-dialog panel" role="dialog" aria-label={`${subtitle}: ${title}`}>
          <header className="npc-dialog-head">
            <div>
              <p className="eyebrow">{subtitle}</p>
              <h3>{title}</h3>
            </div>
            <button type="button" className="ghost small-btn" onClick={close}>
              Close
            </button>
          </header>
          {description && <p className="muted small npc-dialog-desc">{description}</p>}

          <div className="npc-dialog-log" aria-live="polite">
            {lines.map((line, i) => (
              <p key={i} className={`npc-line ${line.role}`}>
                <strong>{line.role === "npc" ? title : "You"}:</strong>{" "}
                {line.text || (busy ? "…" : "")}
              </p>
            ))}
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
              placeholder={mode === "npc" ? `Speak to ${title}…` : "Say something…"}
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
    </div>
  );
}