import { useEffect } from "react";
import { ProgressiveText } from "./ProgressiveText";

/**
 * Read-only dialog band for things that happen in the scene but aren't a
 * conversation: finding a clue, reading a sign, a wave from another player.
 * Same fixed-size text window as the NPC/narrator dialog; Enter turns pages
 * and closes on the last one.
 */
export function NoticeDialog({
  title,
  eyebrow = "scene",
  text,
  chip,
  busy,
  autoSeconds,
  onClose,
}: {
  title: string;
  eyebrow?: string;
  /** Empty while busy (the narrator is still composing it). */
  text: string;
  chip?: string;
  busy: boolean;
  autoSeconds?: number;
  onClose: () => void;
}) {
  // Escape closes too, so a keyboard player is never stuck.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="npc-dialog panel inline-band" role="dialog" aria-label={`${eyebrow}: ${title}`}>
      <header className="npc-dialog-head">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h3>{title}</h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="npc-dialog-log dialog-window" aria-live="polite">
        <div className="npc-line npc">
          {busy || text === "" ? (
            <span className="npc-wait">…</span>
          ) : (
            <>
              {chip && <span className="dialog-chip">{chip}</span>}
              <ProgressiveText text={text} replace advanceOnEnter autoSeconds={autoSeconds} onDone={onClose} />
            </>
          )}
        </div>
      </div>
      <p className="notice-hint">Enter ▼ to continue · Esc to close</p>
    </div>
  );
}
