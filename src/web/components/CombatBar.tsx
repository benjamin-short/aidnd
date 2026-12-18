import { useEffect, useState } from "react";
import { SpriteAvatar } from "./SpriteAvatar";
import { PixelBar } from "./PixelHud";
import type { Character, Combatant, CombatState, PlayerCombatAction, SpellDef } from "../clientApi";
import { COMBAT_REACH_PX, isMonsterCombatant, getSpells } from "../clientApi";
import { heroStyle, monsterStyle } from "../pixelChars";

type Props = {
  combat: NonNullable<CombatState>;
  character: Character;
  heroId?: string;
  distances: Record<string, number>;
  busy: boolean;
  /** px walked so far this turn (reported by the playfield) */
  walked: number;
  /** the attack target's id (validated by the parent) */
  targetId: string | null;
  /** movement px left this turn — an out-of-reach target within it can be closed in on */
  budgetLeft: number;
  /** Click a monster card (or its sprite) to make it the target. */
  onSelect: (id: string) => void;
  onAction: (action: PlayerCombatAction, spell?: string, slot?: number, item?: string) => void;
  /** Attack targeting mode — ATTACK toggles it, clicking an enemy confirms. */
  attackMode?: boolean;
};

/**
 * BG3-style combat strip above the playfield: combatant avatar cards in
 * initiative order (click a monster to target it), the movement budget, and
 * the action buttons — one compact line so the map keeps the space.
 */
export function CombatBar({
  combat,
  character,
  heroId,
  distances,
  busy,
  walked,
  targetId,
  budgetLeft,
  onSelect,
  onAction,
  attackMode = false,
}: Props) {
  const max = combat.movement?.max ?? 300;
  const used = Math.max(0, Math.min(walked, max));
  const left = Math.round(max - used);
  const spent = combat.actionUsed === true;
  const act = (a: PlayerCombatAction) => () => onAction(a);

  // cards follow the initiative order; anyone missing from it trails at the end
  const order = combat.initiative?.order ?? [];
  const known = order.map((id) => combat.combatants.find((c) => c.id === id)).filter((c): c is Combatant => Boolean(c));
  const ordered = [...known, ...combat.combatants.filter((c) => !order.includes(c.id))];
  const actingId = order[combat.initiative?.cursor ?? 0];
  const acting = ordered.find((c) => c.id === actingId);
  const hero = ordered.find((c) => c.id === heroId);
  const target = ordered.find((c) => c.id === targetId && isMonsterCombatant(c) && c.alive) ?? null;
  // Monster cards within swing-or-walk range light up as selectable targets.
  const reachBudget = COMBAT_REACH_PX + Math.max(0, budgetLeft);
  const reachable = (id: string) => distances[id] != null && distances[id]! <= reachBudget;
  const isCaster = /mage|cleric/i.test(character.charClass);
  const [spells, setSpells] = useState<SpellDef[] | null>(null);
  const [spellOpen, setSpellOpen] = useState(false);
  const [itemOpen, setItemOpen] = useState(false);
  // Consumables you can use in combat: potions and scrolls.
  const usableItems = (character.inventory ?? []).filter((i) => {
    const n = i.toLowerCase();
    return n.includes("health potion") || n.startsWith("scroll of ");
  });
  useEffect(() => {
    if (!isCaster) return;
    let live = true;
    getSpells(character.charClass).then((s) => { if (live) setSpells(s); }).catch(() => undefined);
    return () => { live = false; };
  }, [isCaster, character.charClass]);
  const slots = character.spellSlots ?? {};
  const slotSummary = Object.entries(slots).sort(([a], [b]) => Number(a) - Number(b)).map(([l, n]) => `L${l}×${n}`).join("  ");
  // A leveled spell is castable only if a slot of its level or higher remains
  const castable = (sp: SpellDef) =>
    sp.level === 0 || Object.entries(slots).some(([l, n]) => Number(l) >= sp.level && n > 0);
  const canTargetSpell = (sp: SpellDef) => {
    if (sp.kind === "auto") return true;
    if (!target) return false;
    const d = targetId ? distances[targetId] : undefined;
    if (d == null) return true; // unknown reach (practice fight) — let the server judge
    return d <= sp.rangeFt * 10;
  };

  return (
    <>
      <div className="combat-bar" role="group" aria-label="Turn order">
        <div className="combat-cards">
          {ordered.map((c) => {
            const mine = c.id === heroId;
            const m = isMonsterCombatant(c) ? c : null;
            const dead = c.hp <= 0;
            const selected = m != null && c.id === targetId;
            const hp = dead ? "DOWN" : `${c.hp}/${c.maxHp}`;
            return (
              <button
                key={c.id}
                type="button"
                className={[
                  "combat-card",
                  mine ? "mine" : "",
                  selected ? "selected" : "",
                  dead ? "dead" : "",
                  c.id === actingId ? "acting" : "",
                  m && !dead && distances[c.id] != null ? (reachable(c.id) ? "reachable" : "far") : "",
                  attackMode && m && !dead ? "targetable" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-pressed={selected}
                disabled={!m || dead || busy}
                onClick={() => onSelect(c.id)}
                title={
                  m
                    ? `${m.name} · AC ${m.ac} · initiative ${c.initiative.total}`
                    : `${c.name} · initiative ${c.initiative.total}`
                }
              >
                <SpriteAvatar style={c.kind === "monster" ? monsterStyle(c.refId) : heroStyle(c)} />
                <span className="combat-card-name">{mine ? "YOU" : c.name}</span>
                <span className="combat-card-hp">{hp}</span>
                {m && !dead && distances[c.id] != null && (
                  <span className={`combat-distance ${distances[c.id]! <= COMBAT_REACH_PX ? "near" : ""}`}>
                    {Math.ceil(distances[c.id]! / 10)} ft
                  </span>
                )}
                {m && c.conditions && c.conditions.length > 0 && (
                  <span className="combat-card-conds" title={c.conditions.map((c2) => c2.id).join(", ")}>
                    {c.conditions.slice(0, 2).map((c2) => <i key={c2.id}>{c2.id.slice(0, 3).toUpperCase()}</i>)}
                  </span>
                )}
                <span className="combat-card-init" title="Initiative">
                  {c.initiative.total}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="combat-dock" role="group" aria-label="Your actions">
        <div className="combat-dock-head">
          <PixelBar value={character.hp} max={character.maxHp} label="Hit points" />
          <span className="combat-flag">
            {acting?.kind === "monster"
              ? `${acting?.name}’s turn`
              : combat.resolving
                ? "RESOLVING…"
                : !hero
                  ? combat.source
                    ? "WITHIN 30 FT TO JOIN"
                    : "PRACTICE"
                  : actingId === heroId
                    ? "YOUR TURN"
                    : `${acting?.name}'s turn`}
          </span>
        </div>
        {hero && hero.kind === "player" && actingId === heroId && (
          <div className="combat-pips" role="group" aria-label="Turn resources">
            <span className={`pip${spent ? " spent" : ""}`} title="Action">
              <b>ACT</b>{spent ? "spent" : "ready"}
            </span>
            <span className={`pip${hero.bonusUsed ? " spent" : ""}`} title="Bonus action">
              <b>BONUS</b>{hero.bonusUsed ? "spent" : "ready"}
            </span>
            <span className={`pip${hero.reactionUsed ? " spent" : ""}`} title="Reaction">
              <b>REACT</b>{hero.reactionUsed ? "spent" : "ready"}
            </span>
            <span className={`pip${left <= 0 ? " spent" : ""}`} title="Movement this turn">
              <b>MOVE</b>{left}/{max}
            </span>
          </div>
        )}
        {itemOpen && usableItems.length > 0 && (
          <div className="combat-spells" role="group" aria-label="Use item">
            {usableItems.map((item) => (
              <button
                key={item}
                type="button"
                className="px-btn spell-btn"
                disabled={busy || (hero?.kind === "player" && hero.bonusUsed)}
                title="Use as a bonus action"
                onClick={() => {
                  setItemOpen(false);
                  onAction("use-item", undefined, undefined, item);
                }}
              >
                {item.toUpperCase()}
                <small>{item.toLowerCase().includes("health") ? "2d4+2 HP" : "scroll"}</small>
              </button>
            ))}
            <span className="combat-flag">bonus action</span>
          </div>
        )}
        {spellOpen && isCaster && (
          <div className="combat-spells" role="group" aria-label="Spellbook">
            {spells!.map((sp) => {
              const ok = !spent && !busy && castable(sp) && canTargetSpell(sp);
              const lvl = sp.level === 0 ? "cantrip" : `L${sp.level}`;
              return (
                <button
                  key={sp.id}
                  type="button"
                  className="px-btn spell-btn"
                  disabled={!ok}
                  title={`${sp.description}${sp.rangeFt ? ` · ${sp.rangeFt} ft` : ""}${sp.concentration ? " · concentration" : ""}`}
                  onClick={() => {
                    setSpellOpen(false);
                    onAction("cast", sp.id);
                  }}
                >
                  {sp.name.toUpperCase()}
                  <small>{lvl}{sp.damage ? ` · ${sp.damage.dice[0]}d${sp.damage.dice[1]} ${sp.damage.type}` : sp.heal ? " · heal" : ""}</small>
                </button>
              );
            })}
            <span className="combat-flag">{slotSummary || "no slots"}</span>
          </div>
        )}
        <div className="combat-controls">
          {hero && heroId !== actingId && combat.offlineTurn && !combat.resolving && (
            <button type="button" className="px-btn" onClick={act("skip-offline")}>
              SKIP OFFLINE TURN
            </button>
          )}
          {hero && actingId === heroId && (
            <>
              {(hero as { conditions?: { id: string; rounds: number }[] } | undefined)?.conditions?.map((c) => (
            <span key={c.id} className="combat-flag">{c.id}{c.rounds > 0 ? ` ${c.rounds}` : ""}</span>
          ))}
          {(hero as { concentrating?: string | null } | undefined)?.concentrating ? <span className="combat-flag">concentrating</span> : null}
          {combat.bless ? <span className="combat-flag good">blessed</span> : null}
          {combat.dodging ? <span className="combat-flag">dodging</span> : null}
              {combat.disengaged ? <span className="combat-flag">disengaged</span> : null}
              <span className="combat-bar-actions">
                <button
                  type="button"
                  className={`px-btn red${attackMode ? " armed" : ""}`}
                  disabled={busy || spent}
                  aria-pressed={attackMode}
                  title={attackMode ? "Pick a target — click an enemy (click ATTACK again to cancel)" : "Attack — click, then choose a target"}
                  onClick={act("attack")}
                >
                  ATTACK
                </button>
                <button type="button" className="px-btn" disabled={busy || spent} onClick={act("dash")}>
                  DASH
                </button>
                <button type="button" className="px-btn" disabled={busy || spent} onClick={act("disengage")}>
                  DISENGAGE
                </button>
                <button type="button" className="px-btn" disabled={busy || spent} onClick={act("dodge")}>
                  DODGE
                </button>
                {hero.kind === "player" && character.charClass.toLowerCase() === "fighter" && !hero.windUsed && (
                  <button
                    type="button"
                    className="px-btn"
                    disabled={busy || character.hp >= character.maxHp}
                    onClick={act("second-wind")}
                    title="Bonus action · heal 1d10+1 once per fight"
                  >
                    SECOND WIND
                  </button>
                )}
                {usableItems.length > 0 && (
                  <button
                    type="button"
                    className={`px-btn${itemOpen ? " gold" : ""}`}
                    disabled={busy || (hero?.kind === "player" && hero.bonusUsed)}
                    onClick={() => setItemOpen((v) => !v)}
                    aria-expanded={itemOpen}
                    title="Use an item — costs your bonus action"
                  >
                    USE{usableItems.length > 1 ? ` (${usableItems.length})` : ""}
                  </button>
                )}
                {(character.inventory ?? []).some((i) => i.toLowerCase() === "oil flask") && (
                  <button type="button" className="px-btn" disabled={busy || spent} onClick={act("oil")} title="Pour oil at your feet — ignites with fire">
                    OIL
                  </button>
                )}
                {isCaster && spells && spells.length > 0 && (
                  <button
                    type="button"
                    className={`px-btn${spellOpen ? " gold" : ""}`}
                    disabled={busy || spent}
                    onClick={() => setSpellOpen((v) => !v)}
                    aria-expanded={spellOpen}
                    title={slotSummary ? `Spell slots: ${slotSummary}` : "No spell slots left"}
                  >
                    SPELLS
                  </button>
                )}
                <button type="button" className="px-btn gold" disabled={busy} onClick={act("end-turn")}>
                  END TURN
                </button>
              </span>
            </>
          )}
        </div>
      </div>
    </>
  );
}
