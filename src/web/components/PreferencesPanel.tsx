import type { Adventure } from "../clientApi";

export function PreferencesPanel({
  adventures,
  selectedAdventure,
  onSelectAdventure,
  ambientOn,
  onToggleAmbient,
}: {
  adventures: Adventure[];
  selectedAdventure: Adventure | null;
  onSelectAdventure: (adventure: Adventure) => void;
  ambientOn: boolean;
  onToggleAmbient: () => void;
}) {
  return (
    <div className="landing panel">
      <p className="eyebrow">My Preferences</p>
      <h2>Preferences</h2>
      <p className="muted">Your favorite adventure and ambience.</p>

      <h3>Favorite adventure</h3>
      <div className="adventure-grid" role="radiogroup" aria-label="Favorite adventure">
        {adventures.map((a) => (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={selectedAdventure?.id === a.id}
            className={`adventure-card ${selectedAdventure?.id === a.id ? "selected" : ""}`}
            onClick={() => onSelectAdventure(a)}
          >
            <span className="adventure-icon" aria-hidden="true">{a.theme.icon}</span>
            <span className="adventure-title">{a.title}</span>
            <span className="adventure-atmosphere">{a.theme.atmosphere}</span>
          </button>
        ))}
      </div>

      <h3>Ambience</h3>
      <button type="button" className="ghost" onClick={onToggleAmbient}>
        {ambientOn ? "🔊 Ambience on" : "🔇 Ambience off"}
      </button>
    </div>
  );
}
