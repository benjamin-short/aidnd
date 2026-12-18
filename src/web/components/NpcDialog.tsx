import { useEffect, useRef, useState } from "react";
import { npcAction, sendMessageStream, talkToNpc, type Character, type PublicWorldNpc, type SessionPayload } from "../clientApi";
import { ProgressiveText } from "./ProgressiveText";

type Props = {
  /** "npc" = in-character NPC dialogue; "narrator" = talk to the DM. */
  mode: "npc" | "narrator";
  sharedMessages?:SessionPayload["messages"];
  partyStream?: string;
  /** Required in npc mode. */
  npc?: PublicWorldNpc;
  /** Required for trade/steal in npc mode — the local player's sheet. */
  character?: Character;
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

export function NpcDialog({ partyStream,sharedMessages, mode, npc, character, dmName, sessionId, characterName, inline = false, onSession, onClose }: Props) {
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closedRef = useRef(false);
  /** nil = chat · look/trade/steal open a small picker under the log */
  const [panel, setPanel] = useState<null | "look" | "trade" | "steal">(null);
  const [tradeTab, setTradeTab] = useState<"barter" | "sell" | "buy">("barter");
  const [choice, setChoice] = useState("");
  const [acting, setActing] = useState(false);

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

  /** Trade / sneak / steal — the engine resolves it, the result reads as dialogue. */
  async function runNpcAction(action: "trade" | "steal", item?: string, mode?: "barter" | "buy" | "sell") {
    if (!npc || !sessionId || acting) return;
    setActing(true);
    setError(null);
    try {
      const payload = await npcAction(sessionId, npc.id, action, item, mode);
      const result = payload.messages?.at(-1);
      if (!closedRef.current) {
        setLines((prev) => [
          ...prev,
          { role: "player", text: action === "trade" ? (mode === "buy" ? `buys the ${item}.` : mode === "sell" ? `sells the ${item}.` : `offers the ${item}.`) : `makes a grab for the ${item}.` },
          { role: "npc", text: result?.content ?? "Done." },
        ]);
      }
      onSession?.(payload);
      setPanel(null);
      setChoice("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setActing(false);
    }
  }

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
          data-inline={inline ? "true" : undefined}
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

          {mode === "npc" && npc && sessionId && (
            <>
              <div className="npc-actions" role="toolbar" aria-label="Around the NPC">
                <button type="button" className="ghost small-btn" onClick={() => setPanel(panel === "look" ? null : "look")}>LOOK</button>
                <button type="button" className="ghost small-btn" onClick={() => { setPanel(panel === "trade" ? null : "trade"); setChoice(""); }}>TRADE</button>
                <button type="button" className="ghost small-btn" onClick={() => { setPanel(panel === "steal" ? null : "steal"); setChoice(""); }}>PICKPOCKET</button>
              </div>
              {panel === "look" && (
                <div className="npc-look">
                  <p className="muted small">
                    {npc.type}
                    {npc.disposition ? ` · ${npc.disposition}` : ""} · Passive Perception {npc.passivePerception ?? 10}
                  </p>
                  {(npc.wants?.length ?? 0) > 0 && <p className="muted small">Would trade for: {npc.wants!.join(", ")}.</p>}
                  <p className="muted small">
                    Carrying: {(npc.inventory?.length ?? 0) > 0 ? npc.inventory!.join(", ") : "nothing you can see"}.
                  </p>
                </div>
              )}
              {panel === "trade" && (
                <div className="npc-picker">
                  <p className="muted small">Your purse: <b>{character?.gold ?? 0} gp</b></p>
                  <div className="npc-trade-tabs" role="tablist">
                    {(["barter", "sell", "buy"] as const).map((m) => (
                      <button key={m} type="button" role="tab" aria-selected={tradeTab === m} className={`ghost small-btn${tradeTab === m ? " active" : ""}`} onClick={() => { setTradeTab(m); setChoice(""); }}>
                        {m === "barter" ? "BARTER" : m === "sell" ? "SELL" : "BUY"}
                      </button>
                    ))}
                  </div>
                  {tradeTab === "barter" && (
                    (character?.inventory?.length ?? 0) === 0 ? (
                      <p className="muted small">You aren't carrying anything to offer.</p>
                    ) : (
                      <>
                        <p className="muted small">
                          {(npc.wants?.length ?? 0) > 0 ? `${npc.name} wants: ${npc.wants!.join(", ")}.` : `${npc.name} barter is closed.`}
                        </p>
                        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Item to offer">
                          <option value="">— choose an item —</option>
                          {character!.inventory.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                        <button type="button" className="primary small-btn" disabled={!choice || acting} onClick={() => void runNpcAction("trade", choice, "barter")}>OFFER</button>
                      </>
                    )
                  )}
                  {tradeTab === "sell" && (
                    (character?.inventory?.length ?? 0) === 0 ? (
                      <p className="muted small">Nothing to sell.</p>
                    ) : (
                      <>
                        <p className="muted small">Sells for half price (rounded down, min 1 gp).</p>
                        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Item to sell">
                          <option value="">— choose an item —</option>
                          {character!.inventory.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                        <button type="button" className="primary small-btn" disabled={!choice || acting} onClick={() => void runNpcAction("trade", choice, "sell")}>SELL</button>
                      </>
                    )
                  )}
                  {tradeTab === "buy" && (
                    (npc.inventory?.length ?? 0) === 0 ? (
                      <p className="muted small">{npc.name} has nothing for sale.</p>
                    ) : (
                      <>
                        <p className="muted small">{npc.name}'s stock — priced in gold.</p>
                        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Item to buy">
                          <option value="">— choose an item —</option>
                          {npc.inventory!.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                        <button type="button" className="primary small-btn" disabled={!choice || acting} onClick={() => void runNpcAction("trade", choice, "buy")}>BUY</button>
                      </>
                    )
                  )}
                </div>
              )}
              {panel === "steal" && (
                <div className="npc-picker">
                  {(npc.inventory?.length ?? 0) === 0 ? (
                    <p className="muted small">Nothing on {npc.name} worth lifting.</p>
                  ) : (
                    <>
                      <p className="muted small">Creep close first — a sleight-of-hand roll (DEX) beats Passive Perception {npc.passivePerception ?? 10}. Hidden gives +5.</p>
                      <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Item to steal">
                        <option value="">— choose a target —</option>
                        {npc.inventory!.map((item) => <option key={item} value={item}>{item}</option>)}
                      </select>
                      <button type="button" className="primary small-btn" disabled={!choice || acting} onClick={() => void runNpcAction("steal", choice)}>PICKPOCKET</button>
                    </>
                  )}
                </div>
              )}
            </>
          )}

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
