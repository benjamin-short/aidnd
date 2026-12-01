import { useEffect, useRef } from "react";
import type { UiMessage } from "../clientApi";

export function Messages({
  messages,
  busy,
  currentUserId,
}: {
  messages: UiMessage[];
  busy: boolean;
  currentUserId?: string | null;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  return (
    <div className="messages" aria-live="polite">
      {messages.map((m, i) => {
        const isYou = m.role === "user" && (m.userId === currentUserId || !currentUserId);
        const label = m.role === "assistant" ? "Duke" : isYou ? "You" : (m.username ?? "Player");
        return (
          <article key={`${m.role}-${i}`} className={`bubble ${m.role}`}>
            <header>{label}</header>
            {m.chip && <div className="chip">{m.chip}</div>}
            <div className="bubble-body">{m.content}</div>
          </article>
        );
      })}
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
