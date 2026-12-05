import { useState, type FormEvent } from "react";
import { CasePanel } from "./CasePanel";
import { DicePanel } from "./DicePanel";
import { SceneBar } from "./SceneBar";
import type { Character, CombatState, UiMessage } from "../clientApi";

import { CharacterPanel } from "./CharacterPanel";
import { DmBox, Messages } from "./Messages";

export function GameScreen({
  character,
  combat,
  messages,
  busy,
  dmName,
  error,
  currentUserId,
  sessionId,
  streaming,
  onCancel,
  onDiscover,
  scene,
  onSceneChange,
  diceHistory,
  onRoll,
  onRest,
  onExport,
  onSend,
  onAction,
  onCombatStart,
  onCombatTurn,
  onCombatDefend,
  onCombatEnd,
  onExit,
  onEnterScene,
}: {
  character: Character;
  combat: CombatState;
  messages: UiMessage[];
  busy: boolean;
  dmName: string;
  error: string | null;
  currentUserId?: string | null;
  sessionId?: string | null;
  streaming?: boolean;
  onCancel?: () => void;
  onDiscover?: (payload: unknown) => void;
  scene?: string | null;
  onSceneChange?: (sceneId: string) => void;
  diceHistory?: { sides: number; numDice: number; rolls: number[]; modifier: number; total: number; label: string; timestamp: number }[];
  onRoll?: (sides: number, numDice: number, modifier: number) => void;
  onRest?: () => void;
  onExport?: () => void;
  onSend: (content: string) => void;
  onAction: (kind: "attack" | "check" | "damage" | "heal", opts?: { skill?: string; dc?: number; amount?: number }) => void;
  onCombatStart: () => void;
  onCombatTurn: () => void;
  onCombatDefend: () => void;
  onCombatEnd: () => void;
  onExit: () => void;
  /** Walk back into the pixel-art scene from the text view. */
  onEnterScene?: () => void;
}) {
  const [input, setInput] = useState("");
  const [showCase, setShowCase] = useState(false);
  const [showDice, setShowDice] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    onSend(input.trim());
    setInput("");
  }

  const inCombat = Boolean(combat?.active);

  // The DM's newest reply lives in the fixed dialog window (paged, Pokémon style).
  // Everything before it is the scrollable transcript. If the player has spoken
  // since, the window waits (ellipsis) for the DM's answer.
  const lastIdx = messages.length - 1;
  const dmReply = lastIdx >= 0 && messages[lastIdx]!.role === "assistant" ? messages[lastIdx]! : null;
  const transcript = dmReply ? messages.slice(0, lastIdx) : messages;

  return (
    <>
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
              {onRest && (
                <button type="button" className="action heal" onClick={onRest} disabled={busy}>
                  Rest
                </button>
              )}
              <button type="button" className="action combat-start" onClick={onCombatStart} disabled={busy}>
                Fight goblin
              </button>
            </>
          ) : (
            <>
              <button type="button" className="action attack" onClick={onCombatTurn} disabled={busy}>
                Fight round
              </button>
              <button type="button" className="action check" onClick={onCombatDefend} disabled={busy}>
                Defend
              </button>
              <button type="button" className="action ghost" onClick={onCombatEnd} disabled={busy}>
                End combat
              </button>
              <span className="combat-hint">
                Round {combat?.round}
                {combat?.initiative ? ` · init ${combat.initiative.player} vs ${combat.initiative.monster}` : ""}
                {combat?.defending ? " · defending" : ""}
              </span>
            </>
          )}
          {sessionId && (
            <button type="button" className="action ghost" onClick={() => setShowCase((v) => !v)} disabled={busy}>
              {showCase ? "Hide case" : "Case file"}
            </button>
          )}
          {onExport && (
            <button type="button" className="action ghost" onClick={onExport} disabled={busy}>
              Export
            </button>
          )}
          {sessionId && onRoll && (
            <button type="button" className="action ghost" onClick={() => setShowDice((v) => !v)} disabled={busy}>
              {showDice ? "Hide dice" : "Dice"}
            </button>
          )}
          {onEnterScene && sessionId && (
            <button type="button" className="action check" onClick={onEnterScene} disabled={busy}>
              🗺 Scene
            </button>
          )}
          <button type="button" className="action ghost" onClick={onExit} disabled={busy}>
            Lobby
          </button>
        </div>
        {sessionId && onSceneChange && (
          <SceneBar scene={scene ?? null} onChange={onSceneChange} disabled={busy} />
        )}
        {showDice && sessionId && onRoll && (
          <DicePanel
            history={diceHistory ?? []}
            onRoll={onRoll}
            busy={busy}
            onClose={() => setShowDice(false)}
          />
        )}
        {showCase && sessionId && (
          <CasePanel
            sessionId={sessionId}
            busy={busy}
            onDiscovered={(payload) => {
              onDiscover?.(payload);
            }}
            onClose={() => setShowCase(false)}
          />
        )}
        {error && <p className="error">{error}</p>}
        <Messages messages={transcript} busy={busy} currentUserId={currentUserId} dmName={dmName} />
        </section>
      </main>

      {/* Wide pixel-RPG dialog box across the bottom of the screen */}
      <section className="dialog-box">
        <DmBox message={dmReply} messageKey={lastIdx} busy={busy} streaming={Boolean(streaming)} dmName={dmName} />
        <form className="composer" onSubmit={submit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`What do you do next?  (${dmName} is watching)`}
            disabled={busy}
            autoComplete="off"
          />
          {streaming ? (
            <button type="button" className="action damage" onClick={onCancel}>
              Cancel
            </button>
          ) : (
            <button type="submit" className="primary" disabled={busy || !input.trim()}>
              Send
            </button>
          )}
        </form>
      </section>
    </>
  );
}
