import { useEffect, useMemo, useRef, useState } from "react";

/**
 * Pixel-RPG paragraph reveal: splits DM/NPC text into chunks (blank-line
 * paragraphs, with over-long paragraphs broken into sentences), shows them one
 * at a time, and offers a continue arrow once the current chunk has lingered
 * for a moment. While `streaming` is true the newest chunk grows live and the
 * arrow stays hidden; older/instant callers render everything at once.
 */

type Props = {
  text: string;
  /** True while the text is still arriving from a stream. */
  streaming?: boolean;
  /** Render everything immediately (message history). */
  instant?: boolean;
  /**
   * Pokémon-style: show one chunk at a time in a fixed box; the continue arrow
   * replaces the text with the next chunk instead of appending.
   */
  replace?: boolean;
  /** Enter (with nothing typed) also advances, like pressing A. */
  advanceOnEnter?: boolean;
  autoSeconds?: number;
  /** With advanceOnEnter: Enter on the final page calls this (e.g. close the dialog). */
  onDone?: () => void;
  /** How long a chunk lingers before the arrow appears. */
  dwellMs?: number;
};

/** The dialog box renders plain text; strip markdown the model sometimes emits. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/^[ \t]*([-*_]){3,}[ \t]*$/gm, "") // horizontal rules
    // *stage action* (3+ words) -> its own "(action)" page, wherever it sits in the line
    .replace(/(^|[^*\w])[ \t]*\*([^*\n]*\s[^*\n]*)\*(?![*\w])[ \t]*/g, (m, pre: string, a: string) => {
      const t = a.trim();
      return t.split(/\s+/).length >= 3 ? `${pre}\n(${t})\n` : m;
    })
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "") // headings
    .replace(/^[ \t]*[-*•][ \t]+/gm, "") // bullet markers
    .replace(/(\*\*|__)(.+?)\1/g, "$2") // bold
    // italics: markers must hug the text, so "2 * 3 * 4" and snake_case survive
    .replace(/(^|[\s(])[*_]([^\s*_](?:[^*_\n]*[^\s*_])?)[*_](?=[\s).,!?;:]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1");
}

/** Split into reveal chunks: lines first, then sentences for long ones. */
export function splitChunks(text: string): string[] {
  const raw = stripMarkdown(text)
    .split(/\n+/) // every line is its own page (NPCs separate action/speech with single newlines)
    .map((p) => p.trim())
    .filter(Boolean);
  // Fold tiny fragments (e.g. a lone "1.") into the following paragraph.
  const paragraphs: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]!;
    if (p.length < 12 && i < raw.length - 1 && !/["”]$/.test(p)) {
      raw[i + 1] = `${p} ${raw[i + 1]}`;
    } else {
      paragraphs.push(p);
    }
  }
  const out: string[] = [];
  for (const p of paragraphs) {
    if (p.length > 420) {
      // model ignored the paragraph rule — break on sentence ends
      const sentences = p.split(/\.\s+/).map((s, i, arr) => (i < arr.length - 1 ? `${s}.` : s)).filter(Boolean);
      out.push(...(sentences.length > 1 ? sentences : [p]));
    } else {
      out.push(p);
    }
  }
  return out.length > 0 ? out : text.trim() ? [text.trim()] : [];
}

export function ProgressiveText({ text, streaming = false, instant = false, replace = false, advanceOnEnter = false, autoSeconds, onDone, dwellMs = 700 }: Props) {
  const chunks = useMemo(() => splitChunks(text), [text]);
  const [shown, setShown] = useState(1);
  const [arrowReady, setArrowReady] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Keep the revealed count valid as chunks arrive or shrink.
  useEffect(() => {
    setShown((s) => Math.min(Math.max(1, s), Math.max(1, chunks.length)));
  }, [chunks.length]);

  // The continue arrow appears once the reply has settled (stream ended) and
  // the current chunk has lingered for a moment; re-arms on each advance.
  useEffect(() => {
    if (instant) return;
    setArrowReady(false);
    if (streaming) return; // no arrow mid-stream
    const t = setTimeout(() => setArrowReady(true), dwellMs);
    return () => clearTimeout(t);
  }, [streaming, instant, shown, dwellMs]);

  // Follow the reveal.
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
  }, [shown, text, chunks.length]);

  const hasMore = shown < chunks.length;
  const showArrow = !instant && !streaming && arrowReady && hasMore;

  const pageMode = replace && !instant;
  const [remaining, setRemaining] = useState(autoSeconds);
  // Party polling recreates the close callback. It must not restart the timer.
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);
  useEffect(() => {
    if (!autoSeconds || !pageMode || streaming) return;
    let seconds = autoSeconds;
    setRemaining(seconds);
    const timer = window.setInterval(() => {
      seconds--;
      if (seconds > 0) return setRemaining(seconds);
      window.clearInterval(timer);
      if (hasMore) setShown(shown + 1);
      else doneRef.current?.();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoSeconds, pageMode, streaming, shown, hasMore, text]);

  // Enter on an empty input turns the page; on the last page it can finish the dialog.
  // A typed message still sends.
  useEffect(() => {
    if (!advanceOnEnter) return;
    const canFinish = Boolean(onDone) && !hasMore && !streaming && !instant && arrowReady;
    if (!showArrow && !canFinish) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.repeat) return;
      const t = e.target;
      if (t instanceof HTMLElement && t.closest(".party-log")) return;
      if (t instanceof HTMLInputElement && t.value.trim()) return;
      e.preventDefault();
      if (showArrow) setShown((s) => Math.min(s + 1, chunks.length));
      else onDone?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [advanceOnEnter, onDone, showArrow, arrowReady, hasMore, streaming, instant, chunks.length]);

  return (
    <div className={`progressive-text${pageMode ? " progressive-replace" : ""}`}>
      {autoSeconds && pageMode && !streaming && (
        <span className="page-timer">{hasMore ? "Next" : "Close"} in {remaining ?? autoSeconds}s</span>
      )}
      {pageMode ? (
        <div className="progressive-body progressive-body-fixed" ref={bodyRef}>
          {chunks[shown - 1] != null && (
            <p className="progressive-para">{chunks[shown - 1]}</p>
          )}
        </div>
      ) : (
        <div className="progressive-body" ref={bodyRef}>
          {chunks.slice(0, shown).map((c, i) => (
            <p key={i} className="progressive-para">
              {c}
            </p>
          ))}
        </div>
      )}
      {showArrow && (
        <button
          type="button"
          className="continue-arrow"
          onClick={() => setShown((s) => Math.min(s + 1, chunks.length))}
          aria-label="Continue"
          title="Continue"
        >
          ▼
        </button>
      )}
    </div>
  );
}
