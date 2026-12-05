import type { Character, CombatState } from "../clientApi";

/** Segmented, color-shifting HP bar in the same pixel language as the canvas. */
export function PixelBar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const tone = pct > 50 ? "ok" : pct > 25 ? "warn" : "low";
  return (
    <div className="px-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <i className={`px-bar-fill ${tone}`} style={{ width: `${pct}%` }} />
      <b>
        {value}/{max}
      </b>
    </div>
  );
}

/** Top strip of the play screen: who you are, how you're doing, and the menu. */
export function PixelHud({
  character,
  combat,
  onMenu,
  menuOpen,
}: {
  character: Character;
  combat: CombatState | null;
  onMenu: () => void;
  menuOpen: boolean;
}) {
  const foe = combat?.active ? combat.monster : null;
  return (
    <div className="px-hud">
      <div className="px-hud-id">
        <span className="px-portrait" aria-hidden="true">
          {character.charClass.slice(0, 1)}
        </span>
        <div className="px-hud-name">
          <span className="px-name">{character.name}</span>
          <span className="px-sub">
            {character.race} {character.charClass}
          </span>
        </div>
      </div>

      <div className="px-hud-stat">
        <span className="px-label">HP</span>
        <PixelBar value={character.hp} max={character.maxHp} label="Hit points" />
      </div>

      {foe && (
        <div className="px-hud-stat foe">
          <span className="px-label">{foe.name}</span>
          <PixelBar value={foe.hp} max={foe.maxHp} label={`${foe.name} hit points`} />
        </div>
      )}

      <button type="button" className="px-btn gold" onClick={onMenu} aria-expanded={menuOpen}>
        ☰ MENU
      </button>
    </div>
  );
}
