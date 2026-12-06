import { useEffect } from "react";
import { ProgressiveText } from "./ProgressiveText";

/**
 * "Are you ready to start?" — the scene's first exchange with the narrator.
 * One page, a confirm/cancel pair, and a live ready count for multiplayer
 * lobbies. The confirm button toggles the player's ready state (and starts
 * the adventure once everyone is ready).
 */
export function ReadyDialog({
  dmName,
  readyCount,
  players,
  myReady,
  busy,
  solo,
  onConfirm,
  onCancel,
}: {
  dmName?: string;
  readyCount: number;
  players: number;
  myReady: boolean;
  busy: boolean;
  solo: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const title = dmName ?? "Narrator";
  const heading = solo
    ? `${title} asks: are you ready to start?`
    : `${title} asks: are you ready? ${readyCount}/${players} ready.`;
  const line = solo
    ? "Tap the confirm button to begin the adventure."
    : readyCount >= players
      ? "Everyone is ready — begin."
      : myReady
        ? "Waiting on the others…"
        : "Ready up when you are. The adventure begins when everyone is.";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="npc-dialog panel inline-band" role="dialog" aria-label={`${title}: ready up`}>
      <header className="npc-dialog-head">
        <div>
          <p className="eyebrow">ready up</p>
          <h3>{title}</h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={onCancel}>
          Close
        </button>
      </header>
      <div className="npc-dialog-log" aria-live="polite">
        <div className="npc-line npc">
          <ProgressiveText text={`${heading}\n\n${line}`} replace />
        </div>
      </div>
      <form
        className="npc-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
      >
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "…" : myReady ? "Not ready" : "Ready!"}
        </button>
        <button type="button" className="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </form>
    </div>
  );
}
