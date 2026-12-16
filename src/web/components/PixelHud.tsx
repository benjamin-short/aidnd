import {SpriteAvatar} from "./SpriteAvatar";
import {heroStyle} from "../pixelChars";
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
  hidden,
  onToggleHide,
  onMenu,
  menuOpen,
}: {
  character: Character;
  combat: CombatState | null;
  /** The local player is hidden — the button doubles as the stealth state */
  hidden?: boolean;
  onToggleHide?: () => void;
  onMenu: () => void;
  menuOpen: boolean;
}) {

  return (
    <div className="px-hud">
      <div className="px-hud-id">
        <span className="px-portrait" aria-hidden="true">
          <SpriteAvatar style={heroStyle(character)}/>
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

      {combat?.active && <span className="px-label">ROUND {combat.round}</span>}
      {onToggleHide && (
        <button
          type="button"
          className={`px-btn ${hidden ? "gold" : ""}`}
          aria-pressed={hidden}
          title={hidden ? "Step back into the light" : "Slip into the shadows — NPCs' view cones roll perception on entry"}
          onClick={onToggleHide}
        >
          {hidden ? "UNHIDE" : "HIDE"}
        </button>
      )}
      <button type="button" className="px-btn gold" onClick={onMenu} aria-expanded={menuOpen}>
        ☰ MENU
      </button>
    </div>
  );
}
