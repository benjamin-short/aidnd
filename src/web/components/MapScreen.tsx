import { useEffect, useMemo, useState } from "react";
import type { PartyDot, PublicWorld, PublicWorldMap, PublicWorldLocation, SceneLayout } from "../clientApi";
import { getSceneLayouts, getWorld } from "../clientApi";
import { miniSceneDataUrl } from "../mapArt";

/** Room footprint in map units (viewBox is 0..140 x 0..92). */
const MAP_W = 140;
const MAP_H = 92;
const PAD_X = 16;
const PAD_Y = 13;

const toMapX = (nx: number) => PAD_X + nx * (MAP_W - 2 * PAD_X);
const toMapY = (ny: number) => PAD_Y + ny * (MAP_H - 2 * PAD_Y);

function footprint(loc: PublicWorldLocation): { w: number; h: number } {
  return {
    w: (loc.w ?? 0.22) * (MAP_W - 2 * PAD_X) * 0.76,
    h: (loc.h ?? 0.16) * (MAP_H - 2 * PAD_Y) * 0.76,
  };
}

function levelOf(loc: PublicWorldLocation): number {
  return loc.level ?? 0;
}

function levelBadge(loc: PublicWorldLocation): string | null {
  if (!loc.stackWith || loc.level === undefined || loc.level === 0) return null;
  return loc.level < 0 ? `B${-loc.level}` : `L${loc.level}`;
}

function MapSvg({
  map,
  layouts,
  activeLevel,
  onLevelChange,
  selected,
  onSelect,
  currentId,
  visited,
  party,
  myUserId,
}: {
  map: PublicWorldMap;
  layouts: Record<string, SceneLayout>;
  activeLevel: number;
  onLevelChange: (lvl: number) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  currentId?: string | null;
  /** Rooms the player has been to; undefined shows everything (lobby view). */
  visited?: string[];
  party?: PartyDot[];
  myUserId?: string | null;
}) {
  const locationById = useMemo(() => new Map(map.locations.map((l) => [l.id, l])), [map.locations]);
  const known = (id: string) => visited === undefined || visited.includes(id) || id === currentId;

  // Locations visible on the currently selected floor level
  const rooms = useMemo(() => {
    return map.locations
      .filter((loc) => levelOf(loc) === activeLevel)
      .map((loc) => {
        const stackParent = loc.stackWith ? locationById.get(loc.stackWith) : null;
        const cx = toMapX((stackParent ?? loc).x);
        const cy = toMapY((stackParent ?? loc).y);
        const size = footprint(loc);
        // When viewing B1, give the cellar a slightly larger readable footprint
        const scale = activeLevel < 0 ? 1.55 : 1;
        return { loc, x: cx, y: cy, w: size.w * scale, h: size.h * scale };
      });
  }, [map.locations, activeLevel, locationById]);

  const hasPort = map.type === "city" || map.locations.some((l) => l.type === "port");
  const portLoc = map.locations.find((l) => l.type === "port");
  const portY = portLoc ? toMapY(portLoc.y) : MAP_H * 0.72;

  return (
    <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="map-svg" role="img" aria-label={`Map of ${map.name}`}>
      <defs>
        <pattern id="cobble-grid" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill={activeLevel < 0 ? "#13151b" : "#1d231e"} />
          <rect x="0.3" y="0.3" width="2.5" height="2.4" rx="0.4" fill={activeLevel < 0 ? "#181b22" : "#222923"} />
          <rect x="3.2" y="3.2" width="2.5" height="2.4" rx="0.4" fill={activeLevel < 0 ? "#171a21" : "#202721"} />
        </pattern>
        <pattern id="sea-waves" width="10" height="6" patternUnits="userSpaceOnUse">
          <rect width="10" height="6" fill="#132c3d" />
          <path d="M1 3 Q3 2 5 3 T9 3" fill="none" stroke="rgba(130, 200, 235, 0.22)" strokeWidth="0.45" />
        </pattern>
      </defs>

      {/* Regional terrain backdrop */}
      <rect width={MAP_W} height={MAP_H} rx="2" fill="url(#cobble-grid)" />

      {/* Harbor coastline & water on ground floor for port cities */}
      {activeLevel === 0 && hasPort && (
        <g>
          <path
            d={`M 0 ${portY - 4} Q ${MAP_W * 0.28} ${portY - 9}, ${MAP_W * 0.56} ${portY + 4} T ${MAP_W} ${portY + 8} L ${MAP_W} ${MAP_H} L 0 ${MAP_H} Z`}
            fill="url(#sea-waves)"
          />
          <path
            d={`M 0 ${portY - 4} Q ${MAP_W * 0.28} ${portY - 9}, ${MAP_W * 0.56} ${portY + 4} T ${MAP_W} ${portY + 8}`}
            fill="none"
            stroke="#5b5446"
            strokeWidth="1.6"
          />
        </g>
      )}

      {/* Subtle decorative greenery on ground floor */}
      {activeLevel === 0 && (
        <g opacity="0.55">
          {[
            [9, 12], [18, 9], [128, 13], [132, 22], [10, 44], [129, 54],
          ].map(([tx, ty], i) => (
            <g key={i} transform={`translate(${tx}, ${ty})`}>
              <circle r="2.6" fill="#1f4226" />
              <circle cx="-0.4" cy="-0.4" r="1.7" fill="#356b3a" />
            </g>
          ))}
        </g>
      )}

      {/* Paved roads / wooden walkways connecting rooms on this floor */}
      {rooms.flatMap(({ loc, x, y }) =>
        loc.links.map((targetId) => {
          const targetRoom = rooms.find((r) => r.loc.id === targetId);
          if (!targetRoom || loc.id > targetId) return null;
          if (!known(loc.id) || !known(targetId)) return null;
          const isBoardwalk = loc.type === "port" || targetRoom.loc.type === "port";
          const mx = (x + targetRoom.x) / 2;
          const my = (y + targetRoom.y) / 2;
          // Slight natural road curve rather than stiff straight laser lines
          const ctrlX = mx + (targetRoom.y - y) * 0.1;
          const ctrlY = my - (targetRoom.x - x) * 0.08;
          const d = `M ${x} ${y} Q ${ctrlX} ${ctrlY} ${targetRoom.x} ${targetRoom.y}`;
          return (
            <g key={`${loc.id}-${targetId}`}>
              <path d={d} fill="none" stroke="#111413" strokeWidth={isBoardwalk ? 4.4 : 5.2} strokeLinecap="round" />
              <path
                d={d}
                fill="none"
                stroke={isBoardwalk ? "#5e452e" : "#44423b"}
                strokeWidth={isBoardwalk ? 3.2 : 3.8}
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke={isBoardwalk ? "#3d2b1c" : "rgba(220,210,185,0.18)"}
                strokeWidth={isBoardwalk ? 0.5 : 0.7}
                strokeDasharray={isBoardwalk ? "1 1.4" : "1.8 2"}
              />
            </g>
          );
        }),
      )}

      {/* Room footprints — rendered as actual miniature game screens! */}
      {rooms.map(({ loc, x, y, w, h }) => {
        const isSelected = selected === loc.id;
        const seen = known(loc.id);
        const layout = layouts[loc.id];
        const miniUrl = seen && layout ? miniSceneDataUrl(layout, Math.max(48, w * 3), Math.max(36, h * 3)) : null;

        // Check for stacked rooms below/above this location
        const stackedHere = map.locations.filter((other) => other.stackWith === loc.id || loc.stackWith === other.id);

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
            {/* Active selection / current-room glow */}
            {currentId === loc.id && (
              <rect
                x={-w / 2 - 1.5}
                y={-h / 2 - 1.5}
                width={w + 3}
                height={h + 3}
                rx="1.6"
                className="map-here"
                fill="none"
                strokeWidth="0.9"
              />
            )}

            {/* Outer architectural frame / drop shadow */}
            <rect x={-w / 2 + 0.7} y={-h / 2 + 0.9} width={w} height={h} rx="1.2" fill="rgba(0,0,0,0.55)" />

            {miniUrl ? (
              <image
                href={miniUrl}
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                preserveAspectRatio="none"
                style={{ imageRendering: "pixelated" }}
              />
            ) : (
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx="1.1"
                fill={seen ? (loc.hub ? "#4f3e22" : "#28352d") : "#13171d"}
              />
            )}

            {/* Room border */}
            <rect
              x={-w / 2}
              y={-h / 2}
              width={w}
              height={h}
              rx="1.1"
              fill="none"
              stroke={isSelected ? "#f5ecd8" : loc.hub ? "#c9a456" : seen ? "rgba(232,239,230,0.55)" : "rgba(120,130,140,0.3)"}
              strokeWidth={isSelected ? 1.1 : loc.hub ? 0.85 : 0.55}
              strokeDasharray={seen ? undefined : "1.6 1.2"}
            />

            {seen ? (
              <>
                {/* Crisp bottom nameplate banner instead of covering the mini room */}
                <g transform={`translate(0, ${h / 2 + 2.5})`}>
                  <rect
                    x={-Math.max(w * 0.48, loc.name.length * 1.1 + 3)}
                    y={-2.2}
                    width={Math.max(w * 0.96, loc.name.length * 2.2 + 6)}
                    height={4.4}
                    rx="1"
                    fill="rgba(12, 15, 18, 0.88)"
                    stroke={isSelected ? "#e8c050" : "rgba(232, 239, 230, 0.25)"}
                    strokeWidth="0.35"
                  />
                  <text y="0.9" textAnchor="middle" fontSize="2.5" fill="#f0e8d8" style={{ pointerEvents: "none", userSelect: "none" }}>
                    {loc.hub ? "★ " : ""}
                    {loc.name}
                    {currentId === loc.id ? " (you)" : ""}
                  </text>
                </g>

                {/* Stairwell badge to jump between Ground and Basement */}
                {stackedHere.map((st) => {
                  const stKnown = known(st.id);
                  const stLvl = levelOf(st);
                  const badge = stLvl < 0 ? `▼ B${-stLvl}` : stLvl === 0 ? "▲ Ground" : `▲ L${stLvl}`;
                  return (
                    <g
                      key={st.id}
                      transform={`translate(${w / 2 - 1}, ${-h / 2 + 2.2})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onLevelChange(stLvl);
                        if (stKnown) onSelect(st.id);
                      }}
                      style={{ cursor: "pointer" }}
                    >
                      <rect x={-12} y={-2} width={12.5} height={4} rx="0.8" fill="#18131a" stroke="#c4a35a" strokeWidth="0.35" />
                      <text x={-5.8} y="0.9" textAnchor="middle" fontSize="2.1" fill={stKnown ? "#f2d27a" : "#8c96a0"} style={{ userSelect: "none" }}>
                        {stKnown ? badge : `${badge} ?`}
                      </text>
                    </g>
                  );
                })}
              </>
            ) : (
              <text y="1.6" textAnchor="middle" fontSize="4.2" fill="rgba(160,170,180,0.5)" style={{ pointerEvents: "none", userSelect: "none" }}>
                ?
              </text>
            )}
          </g>
        );
      })}

      {/* Live party markers placed at exact room-relative coordinates inside each mini-screen */}
      {(party ?? []).map((dot) => {
        const room = rooms.find((r) => r.loc.id === dot.scene);
        if (!room || !known(room.loc.id)) return null;
        const mine = dot.userId === myUserId;
        const px = room.x - room.w / 2 + Math.max(0.06, Math.min(0.94, dot.nx)) * room.w;
        const py = room.y - room.h / 2 + Math.max(0.06, Math.min(0.94, dot.ny)) * room.h;
        return (
          <g key={dot.userId} transform={`translate(${px}, ${py})`}>
            <circle r={mine ? 1.8 : 1.4} fill={mine ? "#ffd86b" : "#7ddfcc"} stroke="#120d0a" strokeWidth="0.45" className={mine ? "map-you" : ""}>
              <title>{mine ? "You" : dot.name}</title>
            </circle>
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
  visited,
  party,
  myUserId,
}: {
  onClose: () => void;
  embedded?: boolean;
  currentLocationId?: string | null;
  visited?: string[];
  party?: PartyDot[];
  myUserId?: string | null;
}) {
  const [world, setWorld] = useState<PublicWorld | null>(null);
  const [layouts, setLayouts] = useState<Record<string, SceneLayout>>({});
  const [mapId, setMapId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeLevel, setActiveLevel] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getWorld(), getSceneLayouts().catch(() => ({ layouts: {} }))])
      .then(([w, l]) => {
        setWorld(w);
        setLayouts(l.layouts);
        if (w.maps.length > 0) {
          const initialMap =
            (currentLocationId && w.maps.find((m) => m.locations.some((loc) => loc.id === currentLocationId))) ||
            w.maps[0]!;
          setMapId(initialMap.id);
          const hereLoc = currentLocationId ? initialMap.locations.find((loc) => loc.id === currentLocationId) : null;
          if (hereLoc) {
            setSelectedId(hereLoc.id);
            setActiveLevel(levelOf(hereLoc));
          } else if (initialMap.hub) {
            setSelectedId(initialMap.hub);
            setActiveLevel(0);
          }
        }
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [currentLocationId]);

  const map = world?.maps.find((m) => m.id === mapId) ?? null;
  const levels = useMemo(() => {
    if (!map) return [0];
    const set = new Set(map.locations.map(levelOf));
    return [...set].sort((a, b) => b - a);
  }, [map]);

  const selected = map?.locations.find((l) => l.id === selectedId) ?? null;
  const selectedKnown = selected ? visited === undefined || visited.includes(selected.id) || selected.id === currentLocationId : false;
  const selectedNpcs = selected && selectedKnown ? world?.npcs.filter((n) => n.location === selected.id) ?? [] : [];
  const selectedItems = selected && selectedKnown ? world?.items.filter((i) => i.location === selected.id) ?? [] : [];
  const hereCount = (party ?? []).filter((d) => d.scene === selectedId).length;

  const selectLocation = (id: string) => {
    setSelectedId(id);
    const target = map?.locations.find((l) => l.id === id);
    if (target) setActiveLevel(levelOf(target));
  };

  return (
    <div className={`map-screen${embedded ? " embedded" : ""}`}>
      {!embedded && (
        <header className="map-topbar">
          <div>
            <p className="eyebrow">World · Atlas</p>
            <h2>{map?.name ?? "Maps"}</h2>
          </div>
          <div className="map-controls">
            {world && world.maps.length > 1 && (
              <select value={mapId ?? ""} onChange={(e) => { setMapId(e.target.value); setSelectedId(null); setActiveLevel(0); }}>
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
        </header>
      )}

      {error && <p className="error">{error}</p>}

      {!map ? (
        <p className="muted">Loading maps…</p>
      ) : (
        <div className="map-layout">
          <div className="map-canvas panel">
            {levels.length > 1 && (
              <div className="map-level-tabs">
                {levels.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={`ghost small-btn ${activeLevel === lvl ? "active" : ""}`}
                    onClick={() => setActiveLevel(lvl)}
                  >
                    {lvl === 0 ? "Ground Floor" : lvl < 0 ? `Basement (B${-lvl})` : `Floor L${lvl}`}
                  </button>
                ))}
              </div>
            )}
            <MapSvg
              map={map}
              layouts={layouts}
              activeLevel={activeLevel}
              onLevelChange={setActiveLevel}
              selected={selectedId}
              onSelect={selectLocation}
              currentId={currentLocationId}
              visited={visited}
              party={party}
              myUserId={myUserId}
            />
            <p className="muted small map-hint">
              {visited === undefined
                ? `Click any room to inspect its layout, NPCs, and connections.`
                : "Explored rooms show their interior layout. ● marks the party — click a room for details."}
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
                          <button key={targetId} type="button" className="ghost small-btn link-chip" onClick={() => selectLocation(targetId)}>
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
