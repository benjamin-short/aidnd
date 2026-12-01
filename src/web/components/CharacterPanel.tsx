import type { Character, CombatState } from "../clientApi";

const CLASS_AVATAR: Record<string, string> = {
  Fighter: "⚔",
  Rogue: "🗡",
  Mage: "✦",
  Cleric: "✚",
};

function avatarFor(charClass: string): string {
  return CLASS_AVATAR[charClass] ?? "◈";
}

function abilityMod(score: number): string {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
}

export function CharacterPanel({ character, combat }: { character: Character; combat?: CombatState }) {
  const stats = Object.entries(character.stats) as [keyof Character["stats"], number][];
  const hpPct = character.maxHp > 0 ? Math.round((character.hp / character.maxHp) * 100) : 0;
  const m = combat?.monster;
  const mPct = m ? Math.round((m.hp / m.maxHp) * 100) : 0;

  return (
    <aside className="panel character-panel">
      <div className="avatar-row">
        <span className="avatar" aria-hidden="true">{avatarFor(character.charClass)}</span>
        <h2>{character.name}</h2>
      </div>
      <p className="muted">
        {character.race} {character.charClass}
      </p>
      {character.creatorName && (
        <p className="muted small creator-line">
          Created by {character.creatorName}
          {character.createdAt ? ` · ${new Date(character.createdAt).toLocaleDateString()}` : ""}
        </p>
      )}
      {character.bio && <p className="muted small">{character.bio}</p>}
      <div className="hp-bar" aria-label={`HP ${character.hp} of ${character.maxHp}`}>
        <div className="hp-fill" style={{ width: `${hpPct}%` }} />
        <span className="hp-text">
          {character.hp} / {character.maxHp}
        </span>
      </div>
      <div className="stat-grid">
        {stats.map(([key, value]) => (
          <div key={key} className="stat">
            <span className="stat-label">{key.toUpperCase()}</span>
            <span className="stat-value">{value}</span>
            <span className="stat-mod">{abilityMod(value)}</span>
          </div>
        ))}
      </div>
      <dl className="meta">
        <div>
          <dt>AC</dt>
          <dd>{character.ac}</dd>
        </div>
        <div>
          <dt>ATK</dt>
          <dd>+{character.attackBonus}</dd>
        </div>
        <div>
          <dt>DMG</dt>
          <dd>
            {character.damageDice[0]}d{character.damageDice[1]}
          </dd>
        </div>
      </dl>

      {m && (
        <div className="combat-box">
          <h3>Combat — {m.name}</h3>
          <div className="hp-bar monster" aria-label={`${m.name} HP`}>
            <div className="hp-fill enemy" style={{ width: `${mPct}%` }} />
            <span className="hp-text">
              {m.hp} / {m.maxHp}
            </span>
          </div>
          <p className="muted small">
            AC {m.ac} · ATK +{m.attackBonus} · {m.damageDice[0]}d{m.damageDice[1]}
          </p>
          {combat?.initiative && (
            <p className="muted small">
              Initiative: {combat.initiative.player} vs {combat.initiative.monster}
              {combat.initiative.playerWins ? " — you go first" : " — monster goes first"}
            </p>
          )}
          {combat?.defending && <p className="muted small defending-note">Defending — AC +2</p>}
        </div>
      )}

      {character.inventory.length > 0 && (
        <>
          <h3>Inventory</h3>
          <ul className="inventory">
            {character.inventory.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
