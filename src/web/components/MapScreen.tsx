import { useEffect, useMemo, useState } from "react";
import type { PublicWorld, PublicWorldMap } from "../clientApi";
import { getWorld } from "../clientApi";

function MapSvg({
  map,
  selected,
  onSelect,
  currentId,
}: {
  map: PublicWorldMap;
  selected: string | null;
  onSelect: (id: string) => void;
  currentId?: string | null;
}) {
  const locationById = useMemo(() => new Map(map.locations.map((l) => [l.id, l])), [map.locations]);

  return (
    <svg viewBox="0 0 100 100" className="map-svg" role="img" aria-label={`Map of ${map.name}`}>
      {/* connections */}
      {map.locations.flatMap((loc) =>
        loc.links
          .map((targetId) => {
            const target = locationById.get(targetId);
            if (!target) return null;
            // draw each connection once (id < targetId)
            if (loc.id > targetId) return null;
            return (
              <line
                key={`${loc.id}-${targetId}`}
                x1={loc.x * 100}
                y1={loc.y * 100}
                x2={target.x * 100}
                y2={target.y * 100}
                stroke="rgba(196,163,90,0.35)"
                strokeWidth="0.6"
                strokeDasharray="2 1.5"
              />
            );
          })
          .filter(Boolean),
      )}
      {/* hub ring */}
      {map.locations
        .filter((l) => l.hub)
        .map((hub) => (
          <circle
            key={`ring-${hub.id}`}
            cx={hub.x * 100}
            cy={hub.y * 100}
            r="8"
            fill="none"
            stroke="rgba(196,163,90,0.5)"
            strokeWidth="0.7"
            strokeDasharray="1.2 1"
          />
        ))}
      {/* nodes */}
      {map.locations.map((loc) => {
        const isSelected = selected === loc.id;
        return (
          <g
            key={loc.id}
            transform={`translate(${loc.x * 100}, ${loc.y * 100})`}
            className={`map-node ${isSelected ? "selected" : ""} ${loc.hub ? "hub" : ""}`}
            onClick={() => onSelect(loc.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onSelect(loc.id);
            }}
          >
            {currentId === loc.id && <circle r="5.4" className="map-here" fill="none" strokeWidth="0.8" />}
            <circle r={loc.hub ? 3.6 : 2.6} fill={loc.hub ? "#c4a35a" : "#2a3a30"} stroke={isSelected ? "#e8efe6" : "rgba(232,239,230,0.4)"} strokeWidth={isSelected ? 0.9 : 0.5} />
            <text y="7" textAnchor="middle" fontSize="3" fill="#e8efe6" style={{ pointerEvents: "none", userSelect: "none" }}>
              {loc.name}
              {currentId === loc.id ? " (you)" : ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function MapScreen({
  onClose,
  embedded = false,
  currentLocationId = null,
}: {
  onClose: () => void;
  /** Inside the in-game menu: no title bar, no rules dump. */
  embedded?: boolean;
  /** Marks where the player is standing. */
  currentLocationId?: string | null;
}) {
  const [world, setWorld] = useState<PublicWorld | null>(null);
  const [mapId, setMapId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getWorld()
      .then((w) => {
        setWorld(w);
        if (w.maps.length > 0) {
          setMapId(w.maps[0]!.id);
          const hub = w.maps[0]!.hub;
          const here = currentLocationId && w.maps[0]!.locations.some((l) => l.id === currentLocationId);
          if (here) setSelectedId(currentLocationId);
          else if (hub) setSelectedId(hub);
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const map = world?.maps.find((m) => m.id === mapId) ?? null;
  const selected = map?.locations.find((l) => l.id === selectedId) ?? null;
  const selectedNpcs = selected ? world?.npcs.filter((n) => n.location === selected.id) ?? [] : [];
  const selectedItems = selected ? world?.items.filter((i) => i.location === selected.id) ?? [] : [];

  return (
    <div className={`map-screen${embedded ? " embedded" : ""}`}>
      {!embedded && <header className="map-topbar">
        <div>
          <p className="eyebrow">World · Maps</p>
          <h2>{map?.name ?? "Maps"}</h2>
        </div>
        <div className="map-controls">
          {world && world.maps.length > 1 && (
            <select value={mapId ?? ""} onChange={(e) => { setMapId(e.target.value); setSelectedId(null); }}>
              {world.maps.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="ghost small-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </header>}

      {error && <p className="error">{error}</p>}

      {!map ? (
        <p className="muted">Loading maps…</p>
      ) : (
        <div className="map-layout">
          <div className="map-canvas panel">
            <MapSvg map={map} selected={selectedId} onSelect={setSelectedId} currentId={currentLocationId} />
            <p className="muted small map-hint">
              Hub: {map.hub ? map.locations.find((l) => l.id === map.hub)?.name : "none"}. Click a node for details.
            </p>
          </div>
          <aside className="map-detail panel">
            {selected ? (
              <>
                <h3>{selected.name}</h3>
                <p className="muted small">
                  {selected.type}
                  {selected.hub ? " · hub" : ""}
                </p>
                <p className="map-desc">{selected.description}</p>
                {selected.notes && <p className="muted small">{selected.notes}</p>}

                {selected.links.length > 0 && (
                  <>
                    <h4>Connections</h4>
                    <div className="link-chips">
                      {selected.links.map((targetId) => {
                        const target = map.locations.find((l) => l.id === targetId);
                        return (
                          <button key={targetId} type="button" className="ghost small-btn link-chip" onClick={() => setSelectedId(targetId)}>
                            {target?.name ?? targetId}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {selectedNpcs.length > 0 && (
                  <>
                    <h4>NPCs</h4>
                    <ul className="detail-list">
                      {selectedNpcs.map((n) => (
                        <li key={n.id}>
                          <strong>{n.name}</strong>
                          <span className="muted small">{n.description}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {selectedItems.length > 0 && (
                  <>
                    <h4>Items</h4>
                    <ul className="detail-list">
                      {selectedItems.map((i) => (
                        <li key={i.id}>
                          <strong>{i.name}</strong>
                          <span className="muted small">{i.description}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            ) : (
              <p className="muted">Select a location on the map.</p>
            )}
          </aside>
        </div>
      )}

      {!embedded && world && world.rules.length > 0 && (
        <section className="panel rules-panel">
          <h3>Rules (followed by the DM)</h3>
          {world.rules.map((r) => (
            <details key={r.name} className="rule-doc">
              <summary>{r.name}</summary>
              <pre>{r.content}</pre>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
