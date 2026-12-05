import { useEffect, useRef } from "react";
import type { UiMessage } from "../clientApi";
import { stripMarkdown } from "./ProgressiveText";

/** Scrollable transcript of everything already said (shown in full, plain text). */
export function Messages({
  messages,
  busy,
  currentUserId,
  dmName,
}: {
  messages: UiMessage[];
  busy: boolean;
  currentUserId?: string | null;
  dmName: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  return (
    <div className="messages" aria-live="off">
      {messages.length === 0 && <p className="muted small transcript-empty">Nothing in the journal yet.</p>}
      {messages.map((m, i) => {
        // optimistic (just-sent) messages carry no userId yet — they are ours
        const isYou = m.role === "user" && (!m.userId || m.userId === currentUserId || !currentUserId);
        const label = m.role === "assistant" ? dmName : isYou ? "You" : (m.username ?? "Player");
        return (
          <article key={`${m.role}-${i}`} className={`bubble ${m.role}`}>
            <header>{label}</header>
            {m.chip && <div className="chip">{m.chip}</div>}
            <div className="bubble-body">{m.role === "assistant" ? stripMarkdown(m.content).trim() : m.content}</div>
          </article>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
