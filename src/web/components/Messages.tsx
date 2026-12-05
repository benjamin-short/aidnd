import { useEffect, useRef } from "react";
import type { UiMessage } from "../clientApi";
import { ProgressiveText } from "./ProgressiveText";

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

  // Only the newest DM reply paces itself paragraph-by-paragraph; history shows in full.
  let lastAssistant = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "assistant") {
      lastAssistant = i;
      break;
    }
  }
  const pending = busy && (lastAssistant === -1 || (messages[lastAssistant]?.content ?? "") === "");

  return (
    <div className="messages" aria-live="polite">
      {messages.map((m, i) => {
        const isYou = m.role === "user" && (m.userId === currentUserId || !currentUserId);
        const label = m.role === "assistant" ? "Duke" : isYou ? "You" : (m.username ?? "Player");
        return (
          <article key={`${m.role}-${i}`} className={`bubble ${m.role}`}>
            <header>{label}</header>
            {m.chip && <div className="chip">{m.chip}</div>}
            {m.role === "assistant" ? (
              <ProgressiveText
                text={m.content}
                streaming={busy && i === lastAssistant}
                instant={i !== lastAssistant}
              />
            ) : (
              <div className="bubble-body">{m.content}</div>
            )}
          </article>
        );
      })}
      {pending && (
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
