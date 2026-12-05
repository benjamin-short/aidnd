import { useEffect, useRef } from "react";
import type { UiMessage } from "../clientApi";
import { ProgressiveText, stripMarkdown } from "./ProgressiveText";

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
      {messages.length === 0 && <p className="muted small transcript-empty">The story begins below.</p>}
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

/**
 * The fixed-size Pokémon-style window for the DM's newest reply: one page at a
 * time, ▼ (or Enter on an empty input) turns the page. While the DM is still
 * composing it shows an animated ellipsis.
 */
export function DmBox({
  message,
  messageKey,
  busy,
  streaming,
  dmName,
}: {
  /** The DM's latest reply, or null if the DM hasn't answered the latest line yet. */
  message: UiMessage | null;
  /** Stable identity of that reply (its index), so the page counter resets per reply. */
  messageKey: number;
  busy: boolean;
  streaming: boolean;
  dmName: string;
}) {
  const waiting = !message || message.content === "";
  return (
    <div className="npc-dialog-log dialog-window" aria-live="polite">
      <div className="npc-line npc">
        <strong>{dmName}</strong>
        {waiting ? (
          busy ? (
            <span className="npc-wait">…</span>
          ) : (
            <p className="narration">Say or do something to continue.</p>
          )
        ) : (
          <>
            {message.chip && <span className="dialog-chip">{message.chip}</span>}
            <ProgressiveText
              key={messageKey}
              text={message.content}
              streaming={streaming}
              replace
              advanceOnEnter
            />
          </>
        )}
      </div>
    </div>
  );
}
