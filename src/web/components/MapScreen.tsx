import { useEffect, useMemo, useState } from "react";
import type { PartyDot, PublicWorld, PublicWorldMap, PublicWorldLocation } from "../clientApi";
import { getWorld } from "../clientApi";

/** Room footprint in map units (viewBox is 0..100). */
function footprint(loc: PublicWorldLocation): { w: number; h: number } {
  return { w: (loc.w ?? 0.2) * 100, h: (loc.h ?? 0.14) * 100 };
}

/** Rooms drawn stacked on another (cellars under their tavern) sit at the target's center. */
function displayCenter(loc: PublicWorldLocation, byId: Map<string, PublicWorldLocation>) {
  const stack = loc.stackWith ? byId.get(loc.stackWith) : null;
  return { x: (stack ?? loc).x * 100, y: (stack ?? loc).y * 100 };
}

function levelBadge(loc: PublicWorldLocation): string | null {
  if (!loc.stackWith || loc.level === undefined || loc.level === 0) return null;
  return loc.level < 0 ? `B${-loc.level}` : `L${loc.level}`;
}

function MapSvg({
  map,
  selected,
  onSelect,
  currentId,
  visited,
  party,
  myUserId,
}: {
  map: PublicWorldMap;
  selected: string | null;
  onSelect: (id: string) => void;
  currentId?: string | null;
  /** Rooms the player has been to; undefined shows everything (lobby view). */
  visited?: string[];
  party?: PartyDot[];
  myUserId?: string | null;
}) {
  const locationById = useMemo(() => new Map(map.locations.map((l) => [l.id, l])), [map.locations]);
  // undefined visited = no fog (lobby/standalone map). An empty list still fogs.
  const known = (id: string) => visited === undefined || visited.includes(id) || id === currentId;
  // Unexplored rooms stacked on another show only a badge on the base room.
  const hiddenStacks = map.locations.filter((l) => l.stackWith && !known(l.id));
  const rooms = map.locations
    .filter((loc) => known(loc.id) || !loc.stackWith)
    .map((loc) => ({ loc, ...displayCenter(loc, locationById), ...footprint(loc) }))
    .sort((a, b) => Number(Boolean(a.loc.stackWith)) - Number(Boolean(b.loc.stackWith)));

  return (
    <svg viewBox="0 0 100 100" className="map-svg" role="img" aria-label={`Map of ${map.name}`}>
      {/* connections — only between rooms the player knows */}
      {map.locations.flatMap((loc) =>
        loc.links
          .map((targetId) => {
            const target = locationById.get(targetId);
            if (!target || !known(loc.id) || !known(targetId)) return null;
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
            r={Math.max(footprint(hub).w, footprint(hub).h) * 0.72}
            fill="none"
            stroke="rgba(196,163,90,0.5)"
            strokeWidth="0.7"
            strokeDasharray="1.2 1"
          />
        ))}
      {/* room footprints — visited rooms in relief, the rest blanked out */}
      {rooms.map(({ loc, x, y, w, h }) => {
        const isSelected = selected === loc.id;
        const seen = known(loc.id);
        const badge = levelBadge(loc);
        return (
          <g
            key={loc.id}
            transform={`translate(${x}, ${y})`}
            className={`map-node ${isSelected ? "selected" : ""} ${loc.hub ? "hub" : ""}`}
            onClick={() => onSelect(loc.id)}
            role="button"
            tabIndex={0}
            aria-label={seen ? loc.name : "Unexplored location"}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onSelect(loc.id);
            }}
          >
            {currentId === loc.id && <rect x={-w / 2 - 1.2} y={-h / 2 - 1.2} width={w + 2.4} height={h + 2.4} rx="1.6" className="map-here" fill="none" strokeWidth="0.8" />}
            <rect
              x={-w / 2}
              y={-h / 2}
              width={w}
              height={h}
              rx="1.2"
              fill={seen ? (loc.hub ? "#5c4a26" : "#2a3a30") : "#14181f"}
              stroke={isSelected ? "#e8efe6" : seen ? "rgba(232,239,230,0.45)" : "rgba(120,130,140,0.25)"}
              strokeWidth={isSelected ? 0.9 : 0.5}
              strokeDasharray={seen ? undefined : "1.4 1.2"}
            />
            {seen ? (
              <>
                <text y={loc.stackWith ? h / 2 + 3.6 : 1} textAnchor="middle" fontSize="2.6" fill="#e8efe6" style={{ pointerEvents: "none", userSelect: "none" }}>
                  {loc.name}
                  {currentId === loc.id ? " (you)" : ""}
                </text>
                {!loc.stackWith && (
                  <text y={h / 2 - 1.4} textAnchor="middle" fontSize="1.9" fill="rgba(232,239,230,0.55)" style={{ pointerEvents: "none", userSelect: "none" }}>
                    {loc.type}
                  </text>
                )}
                {badge && (
                  <text x={w / 2 - 1} y={-h / 2 + 3} textAnchor="end" fontSize="2.4" fill="#e8c050" style={{ pointerEvents: "none", userSelect: "none" }}>
                    {badge}
                  </text>
                )}
                {hiddenStacks
                  .filter((h) => h.stackWith === loc.id)
                  .map((h) => (
                    <text key={h.id} x={w / 2 - 1} y={-h / 2 + 3} textAnchor="end" fontSize="2.4" fill="rgba(150,160,170,0.6)" style={{ pointerEvents: "none", userSelect: "none" }}>
                      {levelBadge(h) ?? "?"} ?
                    </text>
                  ))}
              </>
            ) : (
              <text y="1.6" textAnchor="middle" fontSize="4" fill="rgba(150,160,170,0.4)" style={{ pointerEvents: "none", userSelect: "none" }}>
                ?
              </text>
            )}
          </g>
        );
      })}
      {/* live players, inside the rooms they stand in */}
      {(party ?? []).map((dot) => {
        const room = rooms.find((r) => r.loc.id === dot.scene);
        if (!room || !known(room.loc.id)) return null;
        const mine = dot.userId === myUserId;
        const px = room.x - room.w / 2 + Math.max(0.06, Math.min(0.94, dot.nx)) * room.w;
        const py = room.y - room.h / 2 + Math.max(0.06, Math.min(0.94, dot.ny)) * room.h;
        return (
          <circle key={dot.userId} cx={px} cy={py} r={mine ? 1.3 : 1} fill={mine ? "#e8c050" : "#7ddfcc"} stroke="#14181f" strokeWidth="0.35" className={mine ? "map-you" : ""}>
            <title>{mine ? "You" : dot.name}</title>
          </circle>
        );
      })}
    </svg>
  );
}

export function MapScreen({
  onClose,
  embedded = false,
  currentLocationId = null,
  visited,
  party,
  myUserId,
}: {
  onClose: () => void;
  /** Inside the in-game menu: no title bar, no rules dump. */
  embedded?: boolean;
  /** Marks where the player is standing. */
  currentLocationId?: string | null;
  /** Rooms the player has travelled through (fog of war). */
  visited?: string[];
  /** Live party positions for the map dots. */
  party?: PartyDot[];
  myUserId?: string | null;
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
  const selectedKnown = selected ? visited === undefined || visited.includes(selected.id) || selected.id === currentLocationId : false;
  const selectedNpcs = selected && selectedKnown ? world?.npcs.filter((n) => n.location === selected.id) ?? [] : [];
  const selectedItems = selected && selectedKnown ? world?.items.filter((i) => i.location === selected.id) ?? [] : [];
  const hereCount = (party ?? []).filter((d) => d.scene === selectedId).length;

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
            <MapSvg map={map} selected={selectedId} onSelect={setSelectedId} currentId={currentLocationId} visited={visited} party={party} myUserId={myUserId} />
            <p className="muted small map-hint">
              {visited === undefined
                ? `Hub: ${map.hub ? map.locations.find((l) => l.id === map.hub)?.name : "none"}. Click a room for details.`
                : "Gold rooms are ones you have visited. ● marks the party — click a room for details."}
            </p>
          </div>
          <aside className="map-detail panel">
            {selected ? selectedKnown ? (
              <>
                <h3>
                  {selected.name}
                  {levelBadge(selected) && <span className="map-level-badge">{levelBadge(selected)}</span>}
                </h3>
                <p className="muted small">
                  {selected.type}
                  {selected.hub ? " · hub" : ""}
                  {selected.stackWith ? ` · below ${map.locations.find((l) => l.id === selected.stackWith)?.name ?? selected.stackWith}` : ""}
                </p>
                <p className="map-desc">{selected.description}</p>
                {selected.notes && <p className="muted small">{selected.notes}</p>}

                {hereCount > 0 && (
                  <p className="muted small">
                    {hereCount} player{hereCount > 1 ? "s" : ""} here now
                    {party ? `: ${party.filter((d) => d.scene === selected.id).map((d) => d.name).join(", ")}` : ""}
                  </p>
                )}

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
              <>
                <h3>Unexplored</h3>
                <p className="muted small">You have not been here yet. Walk there and the map will fill in.</p>
              </>
            ) : (
              <p className="muted">Select a room on the map.</p>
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