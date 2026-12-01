import { useState, type FormEvent } from "react";
import type { Character, CombatState, UiMessage } from "../clientApi";

import { CharacterPanel } from "./CharacterPanel";
import { Messages } from "./Messages";

export function GameScreen({
  character,
  combat,
  messages,
  busy,
  dmName,
  error,
  currentUserId,
  onSend,
  onAction,
  onCombatStart,
  onCombatTurn,
  onCombatEnd,
  onExit,
}: {
  character: Character;
  combat: CombatState;
  messages: UiMessage[];
  busy: boolean;
  dmName: string;
  error: string | null;
  currentUserId?: string | null;
  onSend: (content: string) => void;
  onAction: (kind: "attack" | "check" | "damage" | "heal", opts?: { skill?: string; dc?: number; amount?: number }) => void;
  onCombatStart: () => void;
  onCombatTurn: () => void;
  onCombatEnd: () => void;
  onExit: () => void;
}) {
  const [input, setInput] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    onSend(input.trim());
    setInput("");
  }

  const inCombat = Boolean(combat?.active);

  return (
    <main className="layout">
      <CharacterPanel character={character} combat={combat} />
      <section className="panel chat-panel">
        <div className="action-bar">
          {!inCombat ? (
            <>
              <button type="button" className="action attack" onClick={() => onAction("attack")} disabled={busy}>
                Attack
              </button>
              <button type="button" className="action check" onClick={() => onAction("check", { skill: "str", dc: 15 })} disabled={busy}>
                STR check
              </button>
              <button type="button" className="action check" onClick={() => onAction("check", { skill: "dex", dc: 15 })} disabled={busy}>
                DEX check
              </button>
              <button type="button" className="action heal" onClick={() => onAction("heal", { amount: 5 })} disabled={busy}>
                Heal +5
              </button>
              <button type="button" className="action damage" onClick={() => onAction("damage", { amount: 5 })} disabled={busy}>
                Damage 5
              </button>
              <button type="button" className="action combat-start" onClick={onCombatStart} disabled={busy}>
                Fight goblin
              </button>
            </>
          ) : (
            <>
              <button type="button" className="action attack" onClick={onCombatTurn} disabled={busy}>
                Fight round
              </button>
              <button type="button" className="action ghost" onClick={onCombatEnd} disabled={busy}>
                End combat
              </button>
              <span className="combat-hint">Round {combat?.round}</span>
            </>
          )}
          <button type="button" className="action ghost" onClick={onExit} disabled={busy}>
            Lobby
          </button>
        </div>
        <Messages messages={messages} busy={busy} currentUserId={currentUserId} />
        <form className="composer" onSubmit={submit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`What do you do next?  (${dmName} is watching)`}
            disabled={busy}
            autoComplete="off"
          />
          <button type="submit" className="primary" disabled={busy || !input.trim()}>
            Send
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>
    </main>
  );
}
