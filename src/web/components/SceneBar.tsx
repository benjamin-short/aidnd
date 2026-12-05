import { useEffect, useState } from "react";
import type { PublicWorldMap } from "../clientApi";
import { getWorld } from "../clientApi";

export function SceneBar({
  scene,
  onChange,
  disabled,
}: {
  scene: string | null;
  onChange: (sceneId: string) => void;
  disabled: boolean;
}) {
  const [maps, setMaps] = useState<PublicWorldMap[]>([]);

  useEffect(() => {
    getWorld()
      .then((w) => setMaps(w.maps))
      .catch(() => setMaps([]));
  }, []);

  const locations = maps.flatMap((m) => m.locations);
  const current = locations.find((l) => l.id === scene);

  return (
    <div className="scene-bar">
      <span className="scene-label">Scene</span>
      <select
        value={scene ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label="Current scene"
      >
        <option value="">— choose —</option>
        {locations.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      {current && <span className="muted small">{current.type}</span>}
    </div>
  );
}
