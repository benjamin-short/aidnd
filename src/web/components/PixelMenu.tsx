import {Wardrobe} from "./LookPicker";
import { useEffect, useState } from "react";
import type { Character, CombatState, DiceResult, PartyDot, PlayerCombatAction, Quest, UiMessage } from "../clientApi";
import { MapScreen } from "./MapScreen";
import { CasePanel } from "./CasePanel";
import { DicePanel } from "./DicePanel";
import { Messages } from "./Messages";
import { PixelBar } from "./PixelHud";

export type MenuPage = "stats" | "look" | "items" | "map" | "case" | "journal" | "quests" | "dice" | "actions" | "system";

const PAGES: { id: MenuPage; label: string }[] = [
  { id: "stats", label: "STATS" },
  { id: "look", label:"STYLE" },
  { id: "items", label: "ITEMS" },
  { id: "map", label: "MAP" },
  { id: "case", label: "CASE" },
  { id: "quests", label: "QUESTS" },
  { id: "journal", label: "JOURNAL" },
  { id: "dice", label: "DICE" },
  { id: "actions", label: "ACTIONS" },
  { id: "system", label: "SYSTEM" },
];

/** Things the player can do from the menu; each resolves to narration shown back in the scene. */
export type GameActions = {
  attack: () => void;
  check: (skill: "str" | "dex") => void;
  heal: () => void;
  drink: () => void;
  damage: () => void;
  rest: () => void;
  combatStart: () => void;
  /** One action per turn; "end-turn" lets the monster act. */
  combatTurn: (action: PlayerCombatAction, spell?: string, slot?: number, item?: string) => void;
  combatEnd: () => void;
  /** Equip/unequip a weapon, armor or shield by item name. */
  equip: (slot: "weapon" | "armor" | "shield", item: string | null) => void;
  /** Short rest (partial heal) or long rest (full restore). */
  restKind: (kind: "short" | "long") => void;
};

type Props = {
  character: Character;
  combat: CombatState | null;
  messages: UiMessage[];
  dmName: string;
  currentUserId: string | null;
  sessionId: string;
  scene: string | null;
  /** Live party positions + explored rooms for the in-game map */
  party?: PartyDot[];
  visited?: string[];
  /** Quest journal derived from session flags */
  quests?: Quest[];
  diceHistory: DiceResult[];
  busy: boolean;
  isAdmin: boolean;
  ambientOn: boolean;
  actions: GameActions;
  initialPage?: MenuPage;
  onClose: () => void;
  onToggleAmbient: () => void;
  onRoll: (sides: number, numDice: number, modifier: number) => void;
  onDiscover: (payload: unknown) => void;
  onExport: () => void;
  onExitToLobby: () => void;
  /** Lobby host only. */
  onBeginAdventure?: () => void;
  /** Lobby only: toggle the caller's ready state. */
  onReadyToggle?: () => void;
  isLobby?: boolean;
  ready?: boolean;
  players?: number;
  readyCount?: number;
};

function mod(score: number): string {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
}

function StatsPage({ character }: { character: Character }) {
  const stats = Object.entries(character.stats) as [string, number][];
  return (
    <div className="px-page">
      <h2 className="px-h">{character.name}</h2>
      <p className="px-dim">
        {character.race} {character.charClass}
      </p>
      <div className="px-row">
        <span className="px-label">HP</span>
        <PixelBar value={character.hp} max={character.maxHp} label="Hit points" />
      </div>
      <div className="px-stats">
        {stats.map(([key, value]) => (
          <div key={key} className="px-stat">
            <span className="px-label">{key.toUpperCase()}</span>
            <span className="px-stat-val">{value}</span>
            <span className="px-dim">{mod(value)}</span>
          </div>
        ))}
      </div>
      <div className="px-derived">
        <span title="Experience and level">
          LEVEL <b>{character.level ?? 1}</b> · XP <b>{character.xp ?? 0}</b>
        </span>
      </div>
      <div className="px-derived">
        <span>
          AC <b>{character.ac}</b>
        </span>
        <span>
          ATK <b>+{character.attackBonus}</b>
        </span>
        <span>
          DMG{" "}
          <b>
            {character.damageDice[0]}d{character.damageDice[1]}
          </b>
        </span>
        <span title="Your sense DC when NPCs try to notice you">
          PASSIVE PERCEPTION <b>{10 + Math.floor(((character.stats.wis ?? 10) - 10) / 2)}</b>
        </span>
      </div>
      {(character.equipped?.weapon || character.equipped?.armor || character.equipped?.shield) && (
        <p className="px-dim small">
          Wielding: {[character.equipped.weapon, character.equipped.armor, character.equipped.shield].filter(Boolean).join(" · ")}
        </p>
      )}
      {character.spellSlots && Object.keys(character.spellSlots).length > 0 && (
        <p className="px-dim small">
          Spell slots: {Object.entries(character.spellSlots).map(([lvl, n]) => `L${lvl} ×${n}`).join(" · ")}
        </p>
      )}
      {character.bio && <p className="px-text">{character.bio}</p>}
      {character.creatorName && <p className="px-dim small">Created by {character.creatorName}</p>}
    </div>
  );
}

const EQUIPPABLE: Record<string, "weapon" | "armor" | "shield"> = {
  "longsword": "weapon", "shortsword": "weapon", "dagger": "weapon", "handaxe": "weapon",
  "quarterstaff": "weapon", "mace": "weapon", "shortbow": "weapon", "longbow": "weapon",
  "leather armor": "armor", "chain shirt": "armor", "chain mail": "armor",
  "shield": "shield",
};
const equipSlotFor = (name: string) => EQUIPPABLE[name.trim().toLowerCase()];

function ItemsPage({
  character,
  drink,
  onEquip,
  busy,
}: {
  character: Character;
  drink?: () => void;
  onEquip: (slot: "weapon" | "armor" | "shield", item: string | null) => void;
  busy: boolean;
}) {
  const equipped = character.equipped ?? {};
  const isEquipped = (name: string) =>
    [equipped.weapon, equipped.armor, equipped.shield].some((e) => e?.toLowerCase() === name.toLowerCase());
  return (
    <div className="px-page">
      <h2 className="px-h">ITEMS ({character.inventory.length})</h2>
      <p className="px-dim">Purse: <b>{character.gold ?? 0} gp</b></p>
      {character.inventory.length === 0 ? (
        <p className="px-dim">Your pack is empty.</p>
      ) : (
        <ul className="px-items">
          {character.inventory.map((item, i) => {
            const slot = equipSlotFor(item);
            const on = isEquipped(item);
            return (
              <li key={`${item}-${i}`} className="px-item">
                <span className="px-item-icon" aria-hidden="true">
                  ◆
                </span>
                {item}
                {on && <span className="px-dim small"> equipped</span>}
                {item.toLowerCase() === "health potion" && (
                  <button type="button" className="px-btn gold" disabled={!drink || character.hp >= character.maxHp} onClick={drink}>
                    DRINK · 2d4+2
                  </button>
                )}
                {slot && (
                  <button type="button" className="px-btn" disabled={busy} onClick={() => onEquip(slot, on ? null : item)}>
                    {on ? "UNEQUIP" : "EQUIP"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ActionsPage({
  combat,
  busy,
  isAdmin,
  actions,
  character,
}: {
  combat: CombatState | null;
  busy: boolean;
  isAdmin: boolean;
  actions: GameActions;
  character: Character;
}) {
  const isCaster = /mage|cleric/i.test(character.charClass);
  const inCombat = Boolean(combat?.active);
  const row = (label: string, hint: string, onClick: () => void, tone = "") => (
    <button type="button" className={`px-btn wide ${tone}`} onClick={onClick} disabled={busy}>
      <span>{label}</span>
      <em>{hint}</em>
    </button>
  );
  return (
    <div className="px-page">
      <h2 className="px-h">{inCombat ? "COMBAT" : "ACTIONS"}</h2>
      {inCombat ? (
        <div className="px-list">
          <p className="px-dim">
            Round {combat?.round}
            {combat?.dodging ? " · dodging" : ""}
            {combat?.disengaged ? " · disengaged" : ""}
            {combat?.actionUsed ? " · action spent" : ""}
          </p>
          <p className="px-dim small">Choose an enemy card or sprite, then attack within reach.{isCaster ? " Your spellbook is on the combat bar." : ""}</p>
          {row("END COMBAT", "walk away", actions.combatEnd)}
        </div>
      ) : (
        <div className="px-list">
          {row("ATTACK", "swing at what's near", actions.attack, "red")}
          {row("STR CHECK", "force, lift, break", () => actions.check("str"))}
          {row("DEX CHECK", "sneak, dodge, climb", () => actions.check("dex"))}
          {row("SHORT REST", "a breather — heal a little, one slot returns", () => actions.restKind("short"))}
          {row("LONG REST", "sleep it off — full heal and slots", () => actions.restKind("long"), "gold")}
          {row("FIGHT GOBLIN", "start a practice fight", actions.combatStart, "red")}
          {isAdmin && (
            <>
              <p className="px-dim small">Dev tools</p>
              {row("HEAL +5", "debug", actions.heal)}
              {row("DAMAGE 5", "debug", actions.damage)}
            </>
          )}
        </div>
      )}
      <p className="px-dim small">Results appear in the dialog box on the play screen.</p>
    </div>
  );
}

function QuestsPage({ quests }: { quests?: Quest[] }) {
  if (!quests || quests.length === 0) {
    return (
      <div className="px-page">
        <h2 className="px-h">QUESTS</h2>
        <p className="px-dim">No leads yet. Talk to people — the world keeps its secrets close.</p>
      </div>
    );
  }
  return (
    <div className="px-page">
      <h2 className="px-h">QUESTS</h2>
      <div className="px-quests">
        {quests.map((q) => (
          <section key={q.id} className={`px-quest${q.status === "complete" ? " done" : ""}`}>
            <header>
              <span className="px-quest-mark" aria-hidden="true">{q.status === "complete" ? "✓" : "◆"}</span>
              <h3>{q.title}</h3>
            </header>
            <p className="px-dim small">{q.detail}</p>
            <ul>
              {q.steps.map((step, i) => (
                <li key={i} className={step.done ? "done" : ""}>
                  <span className="px-quest-check" aria-hidden="true">{step.done ? "■" : "□"}</span>
                  {step.label}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function SystemPage({
  dmName,
  ambientOn,
  busy,
  onToggleAmbient,
  onExport,
  onExitToLobby,
  onBeginAdventure,
  onReadyToggle,
  ready,
  players,
  readyCount,
}: {
  dmName: string;
  ambientOn: boolean;
  busy: boolean;
  onToggleAmbient: () => void;
  onExport: () => void;
  onExitToLobby: () => void;
  onBeginAdventure?: () => void;
  onReadyToggle?: () => void;
  isLobby?: boolean;
  ready?: boolean;
  players?: number;
  readyCount?: number;
}) {
  return (
    <div className="px-page">
      <h2 className="px-h">SYSTEM</h2>
      <p className="px-dim">Narrator: {dmName}</p>
      <div className="px-list">
        {onReadyToggle && (
          <button type="button" className="px-btn wide gold" onClick={onReadyToggle} disabled={busy}>
            <span>{ready ? "NOT READY" : "READY"}</span>
            <em>{ready ? "toggle to un-ready" : "ready up — the adventure starts when everyone is"}{players ? ` (${readyCount}/${players} ready)` : ""}</em>
          </button>
        )}
        {onBeginAdventure && (
          <button type="button" className="px-btn wide gold" onClick={onBeginAdventure} disabled={busy}>
            <span>BEGIN ADVENTURE</span>
            <em>start the story for everyone waiting here</em>
          </button>
        )}
        <button type="button" className="px-btn wide" onClick={onToggleAmbient}>
          <span>SOUND</span>
          <em>{ambientOn ? "ON — click to mute" : "OFF — click to play"}</em>
        </button>
        <button type="button" className="px-btn wide" onClick={onExport} disabled={busy}>
          <span>SAVE LOG</span>
          <em>download your case notes</em>
        </button>
        <button type="button" className="px-btn wide red" onClick={onExitToLobby} disabled={busy}>
          <span>LEAVE GAME</span>
          <em>back to the lobby (progress is saved)</em>
        </button>
      </div>
    </div>
  );
}

/**
 * Start-menu overlay: every screen that used to sit beside the chat (stats,
 * inventory, map, case file, dice) lives here, in the game's pixel style.
 * ↑/↓ switch pages, Esc closes.
 */
export function PixelMenu(props: Props) {
  const { onClose } = props;
  const [page, setPage] = useState<MenuPage>(props.initialPage ?? "stats");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      const typing = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (typing) return;
      if (e.key.toLowerCase() === "m") {
        onClose();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setPage((cur) => {
          const i = PAGES.findIndex((p) => p.id === cur);
          const next = (i + (e.key === "ArrowDown" ? 1 : -1) + PAGES.length) % PAGES.length;
          return PAGES[next]!.id;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="px-menu-overlay" onClick={onClose}>
      <div className="px-menu px-panel" role="dialog" aria-label="Game menu" onClick={(e) => e.stopPropagation()}>
        <nav className="px-menu-nav" aria-label="Menu pages">
          {PAGES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`px-nav-item${page === p.id ? " active" : ""}`}
              onClick={() => setPage(p.id)}
              aria-current={page === p.id ? "page" : undefined}
            >
              <span className="px-cursor" aria-hidden="true">
                {page === p.id ? "▶" : ""}
              </span>
              {p.label}
            </button>
          ))}
          <button type="button" className="px-nav-item close" onClick={onClose}>
            <span className="px-cursor" aria-hidden="true" />
            CLOSE
          </button>
        </nav>

        <section className="px-menu-body">
          {page === "stats" && <StatsPage character={props.character} />}
          {page === "look" && <Wardrobe character={props.character} sessionId={props.sessionId}/>}
          {page === "items" && (
            <ItemsPage
              character={props.character}
              drink={props.busy || props.combat?.active ? undefined : props.actions.drink}
              onEquip={props.actions.equip}
              busy={props.busy}
            />
          )}
          {page === "map" && (
            <div className="px-page">
              <h2 className="px-h">MAP</h2>
              <MapScreen embedded currentLocationId={props.scene} visited={props.visited} party={props.party} myUserId={props.currentUserId} onClose={onClose} />
            </div>
          )}
          {page === "quests" && <QuestsPage quests={props.quests} />}
          {page === "case" && (
            <div className="px-page">
              <h2 className="px-h">CASE FILE</h2>
              <CasePanel
                embedded
                sessionId={props.sessionId}
                busy={props.busy}
                onDiscovered={props.onDiscover}
                onClose={onClose}
              />
            </div>
          )}
          {page === "journal" && (
            <div className="px-page journal">
              <h2 className="px-h">JOURNAL</h2>
              <Messages
                messages={props.messages}
                busy={props.busy}
                currentUserId={props.currentUserId}
                dmName={props.dmName}
              />
            </div>
          )}
          {page === "dice" && (
            <div className="px-page">
              <h2 className="px-h">DICE</h2>
              <DicePanel embedded history={props.diceHistory} onRoll={props.onRoll} busy={props.busy} onClose={onClose} />
            </div>
          )}
          {page === "actions" && (
            <ActionsPage combat={props.combat} busy={props.busy} isAdmin={props.isAdmin} actions={props.actions} character={props.character} />
          )}
          {page === "system" && (
            <SystemPage
              dmName={props.dmName}
              ambientOn={props.ambientOn}
              busy={props.busy}
              onToggleAmbient={props.onToggleAmbient}
              onExport={props.onExport}
              onExitToLobby={props.onExitToLobby}
              onBeginAdventure={
                props.onBeginAdventure
                  ? () => {
                      props.onClose();
                      props.onBeginAdventure?.();
                    }
                  : undefined
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}
