import { useEffect, useRef, useState } from "react";
import { sendMessageStream, talkToNpc, type PublicWorldNpc, type SessionPayload } from "../clientApi";
import { ProgressiveText } from "./ProgressiveText";

type Props = {
  /** "npc" = in-character NPC dialogue; "narrator" = talk to the DM. */
  mode: "npc" | "narrator";
  sharedMessages?:SessionPayload["messages"];
  partyStream?: string;
  /** Required in npc mode. */
  npc?: PublicWorldNpc;
  /** DM name shown as the narrator's title. */
  dmName?: string;
  sessionId?: string | null;
  characterName?: string;
  /**
   * Render as a band inside the play screen (Pokémon style) instead of a
   * floating overlay: the map stays visible above the dialog box.
   */
  inline?: boolean;
  /** Narrator mode: the saved session after each exchange, so the app stays in sync. */
  onSession?: (payload: SessionPayload) => void;
  onClose: () => void;
};

type Line = { role: "npc" | "player"; text: string };

export function NpcDialog({ partyStream,sharedMessages, mode, npc, dmName, sessionId, characterName, inline = false, onSession, onClose }: Props) {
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
        const payload = await sendMessageStream(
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
        onSession?.(payload);
        // The saved reply is authoritative (the server trims a cut-off tail).
        const saved = [...(payload.messages ?? [])].reverse().find((m) => m.role === "assistant")?.content;
        if (saved && !closedRef.current) {
          setLines((prev) => {
            const next = [...prev];
            const last = next[next.length - 1];
            if (last && last.role === "npc") next[next.length - 1] = { ...last, text: saved };
            return next;
          });
        }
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

  // Esc leaves the conversation (like pressing B).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const wide = mode === "narrator";
  const latest = sharedMessages?.at(-1);
  const current =
    !busy && partyStream
      ? { role: "npc", text: partyStream }
      : !busy && latest
        ? {
            role: "npc",
            text: latest.role === "user" ? `${latest.username ?? "Player"}: ${latest.content}` : latest.content,
          }
        : lines.at(-1);

  const dialog = (
        <div
          className={`npc-dialog panel${inline ? " inline-band" : wide ? " narrator-wide" : ""}`}
          role="dialog"
          aria-label={`${subtitle}: ${title}`}
        >
          <header className="npc-dialog-head">
            <div>
              <p className="eyebrow">{subtitle}</p>
              <h3>{title}</h3>
            </div>
            <button type="button" className="ghost small-btn" onClick={close}>
              Close
            </button>
          </header>

          {/* One fixed-size text window: shows only the current page, like a handheld RPG. */}
          <div className="npc-dialog-log" aria-live="polite">
            {!current ? (
              description ? <p className="npc-line narration">{description}</p> : null
            ) : current.role === "player" ? (
              <div className="npc-line player">
                <strong>You</strong>
                <p>{current.text}</p>
                {busy && <span className="npc-wait">…</span>}
              </div>
            ) : (
              <div className="npc-line npc">
                <strong>{title}</strong>
                {current.text === "" ? (
                  <span className="npc-wait">…</span>
                ) : (
                  <ProgressiveText
                    key={busy ? lines.length : sharedMessages?.length ?? lines.length}
                    text={current.text}
                    streaming={busy || !!partyStream}
                    replace
                    advanceOnEnter
                  />
                )}
              </div>
            )}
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
  );

  // Pokémon style: the band lives inside the play screen, map stays visible.
  if (inline) return dialog;

  return (
    <div className={`npc-dialog-overlay${wide ? " narrator-mode" : ""}`} onClick={close}>
      <div className="npc-dialog-wrap" onClick={(e) => e.stopPropagation()}>
        {!wide && <div className="npc-bubble-tail" aria-hidden="true" />}
        {dialog}
      </div>
    </div>
  );
}
