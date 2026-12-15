import { useCallback, useEffect, useMemo, useState } from "react";
import type { WorldData, WorldMap, WorldNpc, WorldLocation, WorldScene } from "../clientApi";
import {
  getAdminWorld,
  createAdminMap,
  deleteAdminMap,
  saveAdminMap,
  createAdminNpc,
  saveAdminNpc,
  deleteAdminNpc,
} from "../clientApi";
import { MapBuilderCanvas } from "./MapBuilderCanvas";
import { SceneEditor } from "./SceneEditor";

type Selection =
  | { kind: "location"; id: string }
  | { kind: "scene"; id: string }
  | { kind: "npc"; id: string };

const LOCATION_TYPES = ["room", "area", "tavern", "inn", "plaza", "port", "cave", "dungeon", "field", "wilderness", "region"];
const SCENE_TYPES = ["scene", "moment", "beat", "event"];

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export function MapBuilder({ onClose }: { onClose: () => void }) {
  const [world, setWorld] = useState<WorldData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"map" | "npcs">("map");
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingScene, setEditingScene] = useState<string | null>(null);

  const selectedMap = useMemo(
    () => world?.maps.find((m) => m.id === selectedMapId) ?? null,
    [world, selectedMapId],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const w = await getAdminWorld();
      setWorld(w);
      setSelectedMapId((cur) => cur && w.maps.some((m) => m.id === cur) ? cur : w.maps[0]?.id ?? null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function persistMap(map: WorldMap) {
    setBusy(true);
    saveAdminMap(map.id, map)
      .then(({ map: saved }) => {
        setWorld((w) => w ? { ...w, maps: w.maps.map((m) => (m.id === saved.id ? saved : m)) } : w);
        setError(null);
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        load();
      })
      .finally(() => setBusy(false));
  }

  function updateMap(mutator: (map: WorldMap) => WorldMap) {
    if (!selectedMap || !world) return;
    const base = { ...selectedMap, locations: [...selectedMap.locations], scenes: [...selectedMap.scenes] };
    const next = mutator(base);
    // optimistic update so the editor opens immediately
    setWorld((w) => (w ? { ...w, maps: w.maps.map((m) => (m.id === next.id ? next : m)) } : w));
    persistMap(next);
  }

  // ----- persistence helpers -----
  async function handleCreateMap(name: string, type: string) {
    setError(null);
    try {
      const { map } = await createAdminMap({ name, type });
      setWorld((w) => w ? { ...w, maps: [...w.maps, map] } : w);
      setSelectedMapId(map.id);
      setSelection(null);
      setDraft(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleDeleteMap(mapId: string) {
    if (!confirm(`Delete map "${mapId}" and all of its locations and scenes?`)) return;
    setError(null);
    try {
      await deleteAdminMap(mapId);
      setWorld((w) => (w ? { ...w, maps: w.maps.filter((m) => m.id !== mapId) } : w));
      setSelectedMapId((cur) => (cur === mapId ? null : cur));
      setSelection(null);
      setDraft(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function addLocation(type: string) {
    if (!selectedMap) return;
    const id = `${slugify(type)}-${Math.random().toString(36).slice(2, 6)}`;
    const x = 0.2 + Math.random() * 0.6;
    const y = 0.2 + Math.random() * 0.6;
    const loc: WorldLocation = {
      id,
      name: `New ${type}`,
      type,
      hub: false,
      x,
      y,
      description: "",
      links: [],
    };
    updateMap((map) => ({ ...map, locations: [...map.locations, loc] }));
    setSelection({ kind: "location", id });
  }

  function addScene() {
    if (!selectedMap || selectedMap.locations.length === 0) {
      setError("Add at least one room or area before adding a scene.");
      return;
    }
    const id = `scene-${Math.random().toString(36).slice(2, 6)}`;
    const locId = selection?.kind === "location" ? selection.id : selectedMap.locations[0]!.id;
    const scene: WorldScene = {
      id,
      location: locId,
      name: "New scene",
      type: "scene",
      description: "",
      importance: "",
      order: selectedMap.scenes.length + 1,
    };
    updateMap((map) => ({ ...map, scenes: [...map.scenes, scene] }));
    setSelection({ kind: "scene", id });
  }

  function deleteLocation(id: string) {
    if (!selectedMap) return;
    if (!confirm("Delete this location? Linked scenes and connections will also be removed.")) return;
    updateMap((map) => ({
      ...map,
      hub: map.hub === id ? null : map.hub,
      locations: map.locations
        .filter((l) => l.id !== id)
        .map((l) => ({ ...l, links: l.links.filter((link) => link !== id) })),
      scenes: map.scenes.filter((s) => s.location !== id),
    }));
    setSelection(null);
    setDraft(null);
  }

  function deleteScene(id: string) {
    if (!selectedMap) return;
    if (!confirm("Delete this scene?")) return;
    updateMap((map) => ({ ...map, scenes: map.scenes.filter((s) => s.id !== id) }));
    setSelection(null);
    setDraft(null);
  }

  function moveLocation(id: string, x: number, y: number) {
    updateMap((map) => ({
      ...map,
      locations: map.locations.map((l) => (l.id === id ? { ...l, x, y } : l)),
    }));
  }

  function setHub(locationId: string | null) {
    updateMap((map) => ({
      ...map,
      hub: locationId,
      locations: map.locations.map((l) => ({ ...l, hub: l.id === locationId })),
    }));
  }

  function toggleLink(locationId: string, targetId: string) {
    updateMap((map) => ({
      ...map,
      locations: map.locations.map((l) => {
        if (l.id === locationId) {
          const links = l.links.includes(targetId) ? l.links.filter((x) => x !== targetId) : [...l.links, targetId];
          return { ...l, links };
        }
        if (l.id === targetId) {
          const links = l.links.includes(locationId) ? l.links.filter((x) => x !== locationId) : [...l.links, locationId];
          return { ...l, links };
        }
        return l;
      }),
    }));
  }

  // ----- editor draft helpers -----
  const selectedLocation = selection?.kind === "location"
    ? selectedMap?.locations.find((l) => l.id === selection.id) ?? null
    : null;
  const selectedScene = selection?.kind === "scene"
    ? selectedMap?.scenes.find((s) => s.id === selection.id) ?? null
    : null;

  const selectedNpc = selection?.kind === "npc"
    ? world?.npcs.find((n) => n.id === selection.id) ?? null
    : null;

  useEffect(() => {
    if (selection?.kind === "location" && selectedLocation) {
      setDraft({ ...selectedLocation });
    } else if (selection?.kind === "scene" && selectedScene) {
      setDraft({ ...selectedScene });
    } else if (selection?.kind === "npc" && selectedNpc) {
      setDraft({
        ...selectedNpc,
        knowsText: selectedNpc.knows.join("\n"),
        doesNotKnowText: selectedNpc.doesNotKnow.join("\n"),
      });
    } else {
      setDraft(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.kind, selection?.id]);

  async function saveLocationDraft() {
    if (!selectedMap || !selectedLocation || !draft) return;
    const id = selectedLocation.id;
    const next: WorldLocation = {
      ...selectedLocation,
      name: String(draft.name ?? selectedLocation.name),
      type: String(draft.type ?? selectedLocation.type),
      description: String(draft.description ?? ""),
      notes: String(draft.notes ?? "") || undefined,
      x: Math.max(0, Math.min(1, Number(draft.x ?? selectedLocation.x))),
      y: Math.max(0, Math.min(1, Number(draft.y ?? selectedLocation.y))),
      w: Math.max(0.05, Math.min(1, Number(draft.w ?? selectedLocation.w ?? 0.2))),
      h: Math.max(0.05, Math.min(1, Number(draft.h ?? selectedLocation.h ?? 0.14))),
      stackWith: String(draft.stackWith ?? "") || undefined,
      level: String(draft.level ?? "") === "" ? undefined : Number(draft.level),
    };
    updateMap((map) => ({
      ...map,
      locations: map.locations.map((l) => (l.id === id ? next : l)),
    }));
    setDraft(null);
  }

  async function saveSceneDraft() {
    if (!selectedMap || !selectedScene || !draft) return;
    const id = selectedScene.id;
    const next: WorldScene = {
      ...selectedScene,
      name: String(draft.name ?? selectedScene.name),
      type: String(draft.type ?? selectedScene.type),
      location: String(draft.location ?? selectedScene.location),
      description: String(draft.description ?? ""),
      importance: String(draft.importance ?? ""),
      order: Number(draft.order ?? selectedScene.order) || 0,
    };
    updateMap((map) => ({
      ...map,
      scenes: map.scenes.map((s) => (s.id === id ? next : s)),
    }));
    setDraft(null);
  }

  // ----- NPC library -----
  async function addNpc() {
    setError(null);
    const location = selectedMap?.locations[0]?.id ?? "";
    try {
      const { npc } = await createAdminNpc({
        name: "New NPC",
        type: "npc",
        location,
        description: "",
        disposition: "uncertain",
        knows: [],
        doesNotKnow: [],
      });
      setWorld((w) => (w ? { ...w, npcs: [...w.npcs, npc] } : w));
      setSelection({ kind: "npc", id: npc.id });
      setTab("npcs");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function saveNpcDraft() {
    if (!selectedNpc || !draft) return;
    setError(null);
    const next: WorldNpc = {
      ...selectedNpc,
      name: String(draft.name ?? selectedNpc.name),
      type: String(draft.type ?? selectedNpc.type),
      location: String(draft.location ?? selectedNpc.location),
      description: String(draft.description ?? ""),
      disposition: String(draft.disposition ?? "") || undefined,
      knows: String(draft.knowsText ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
      doesNotKnow: String(draft.doesNotKnowText ?? "").split("\n").map((s) => s.trim()).filter(Boolean),
      notes: String(draft.notes ?? "") || undefined,
    };
    try {
      const { npc } = await saveAdminNpc(next.id, next);
      setWorld((w) => (w ? { ...w, npcs: w.npcs.map((n) => (n.id === npc.id ? npc : n)) } : w));
      setDraft(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function deleteNpc(id: string) {
    if (!confirm("Delete this NPC?")) return;
    setError(null);
    try {
      await deleteAdminNpc(id);
      setWorld((w) => (w ? { ...w, npcs: w.npcs.filter((n) => n.id !== id) } : w));
      setSelection(null);
      setDraft(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // ----- render -----
  const selectedMapScenes = selectedMap?.scenes ?? [];
  const allLocations = world?.maps.flatMap((m) => m.locations.map((l) => ({ ...l, mapName: m.name }))) ?? [];

  return (
    <div className="map-builder">
      <header className="map-builder-topbar">
        <div>
          <p className="eyebrow">Admin · Map Builder</p>
          <h2>World builder</h2>
          <p className="muted small">Drop in rooms, areas and scenes — and build the NPC library. Changes save immediately.</p>
        </div>
        <button type="button" className="ghost small-btn" onClick={onClose}>← Back to lobby</button>
      </header>

      {error && <p className="error map-builder-error">{error}</p>}
      {busy && <p className="muted small">Saving…</p>}

      <div className="map-builder-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "map"} className={`tab ${tab === "map" ? "active" : ""}`} onClick={() => setTab("map")}>Map builder</button>
        <button type="button" role="tab" aria-selected={tab === "npcs"} className={`tab ${tab === "npcs" ? "active" : ""}`} onClick={() => setTab("npcs")}>NPC library</button>
      </div>

      {loading ? (
        <p className="muted">Loading world…</p>
      ) : tab === "map" ? (
        <div className="map-builder-main">
          <div className="panel map-builder-canvas-panel">
            {selectedMap ? (
              <>
                <div className="map-builder-center-head">
                  <div>
                    <strong>{selectedMap.name}</strong>
                    <span className="muted small"> · {selectedMap.type} · hub: {selectedMap.locations.find((l) => l.id === selectedMap.hub)?.name ?? "none"}</span>
                  </div>
                  <div className="map-builder-actions">
                    <button type="button" className="ghost small-btn" onClick={() => addLocation("room")}>+ Room</button>
                    <button type="button" className="ghost small-btn" onClick={() => addLocation("area")}>+ Area</button>
                    <button type="button" className="ghost small-btn danger" onClick={() => handleDeleteMap(selectedMap.id)}>Delete map</button>
                  </div>
                </div>
                <MapBuilderCanvas
                  map={selectedMap}
                  selectedId={selection?.kind === "location" ? selection.id : null}
                  onSelect={(id) => setSelection(id ? { kind: "location", id } : null)}
                  onMove={(id, x, y) => moveLocation(id, x, y)}
                />
                <p className="muted small">Drag nodes to position them · click a node to edit it · hub is gold</p>
              </>
            ) : (
              <p className="muted">Select or create a map.</p>
            )}
          </div>

          <div className="map-builder-bottom-grid">
          <aside className="panel map-builder-left">
            <h3>Maps</h3>
            <ul className="mb-list">
              {world?.maps.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`mb-list-item ${m.id === selectedMapId ? "active" : ""}`}
                    onClick={() => { setSelectedMapId(m.id); setSelection(null); setDraft(null); }}
                  >
                    {m.name}
                    <span className="muted small">{m.locations.length} locations · {m.scenes.length} scenes</span>
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="ghost small-btn" onClick={() => setDraft({ kind: "map", name: "", type: "city", description: "" })}>+ New map</button>

            {draft?.kind === "map" && (
              <form
                className="mb-new-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(draft.name ?? "").trim();
                  if (!name) return;
                  handleCreateMap(name, String(draft.type ?? "city"));
                  setDraft(null);
                }}
              >
                <label className="field">
                  <span>Name</span>
                  <input value={String(draft.name ?? "")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Aetherhaven" autoFocus />
                </label>
                <label className="field">
                  <span>Type</span>
                  <select value={String(draft.type ?? "city")} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                    <option value="city">city</option>
                    <option value="region">region</option>
                    <option value="realm">realm</option>
                    <option value="dungeon">dungeon</option>
                  </select>
                </label>
                <button type="submit" className="primary small-btn">Create map</button>
                <button type="button" className="ghost small-btn" onClick={() => setDraft(null)}>Cancel</button>
              </form>
            )}

            <h3>Scenes</h3>
            {selectedMapScenes.length === 0 ? (
              <p className="muted small">No scenes yet — add one with “+ Scene”.</p>
            ) : (
              <ul className="mb-list">
                {[...selectedMapScenes].sort((a, b) => a.order - b.order).map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={`mb-list-item ${selection?.kind === "scene" && selection.id === s.id ? "active" : ""}`}
                      onClick={() => { setSelection({ kind: "scene", id: s.id }); setDraft(null); }}
                    >
                      {s.name}
                      <span className="muted small">{selectedMap?.locations.find((l) => l.id === s.location)?.name ?? s.location}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="ghost small-btn" onClick={addScene}>+ Scene</button>
          </aside>

          <aside className="panel map-builder-right">
            {selection?.kind === "location" && selectedLocation && draft ? (
              <>
                <h3>Location</h3>
                <form
                  className="mb-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveLocationDraft();
                  }}
                >
                  <label className="field">
                    <span>Name</span>
                    <input value={String(draft.name ?? "")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <select value={String(draft.type ?? "room")} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                      {LOCATION_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <div className="mb-xy-row">
                    <label className="field">
                      <span>X</span>
                      <input type="number" min={0} max={1} step={0.01} value={String(draft.x ?? 0.5)} onChange={(e) => setDraft({ ...draft, x: e.target.value })} />
                    </label>
                    <label className="field">
                      <span>Y</span>
                      <input type="number" min={0} max={1} step={0.01} value={String(draft.y ?? 0.5)} onChange={(e) => setDraft({ ...draft, y: e.target.value })} />
                    </label>
                  </div>
                  <div className="mb-xy-row">
                    <label className="field">
                      <span>Map width</span>
                      <input type="number" min={0.05} max={1} step={0.01} value={String(draft.w ?? 0.2)} onChange={(e) => setDraft({ ...draft, w: e.target.value })} />
                    </label>
                    <label className="field">
                      <span>Map height</span>
                      <input type="number" min={0.05} max={1} step={0.01} value={String(draft.h ?? 0.14)} onChange={(e) => setDraft({ ...draft, h: e.target.value })} />
                    </label>
                  </div>
                  <div className="mb-xy-row">
                    <label className="field">
                      <span>Stack on</span>
                      <select value={String(draft.stackWith ?? "")} onChange={(e) => setDraft({ ...draft, stackWith: e.target.value })}>
                        <option value="">— own spot —</option>
                        {selectedMap?.locations.filter((l) => l.id !== selectedLocation.id).map((l) => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Level (−1 = B1)</span>
                      <input type="number" step={1} value={String(draft.level ?? "")} onChange={(e) => setDraft({ ...draft, level: e.target.value })} placeholder="0" />
                    </label>
                  </div>
                  <label className="field">
                    <span>Description</span>
                    <textarea rows={3} value={String(draft.description ?? "")} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Notes (admin only)</span>
                    <textarea rows={2} value={String(draft.notes ?? "")} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
                  </label>
                  <div className="mb-hub-row">
                    <button
                      type="button"
                      className={`ghost small-btn ${selectedMap?.hub === selectedLocation.id ? "active" : ""}`}
                      onClick={() => setHub(selectedMap?.hub === selectedLocation.id ? null : selectedLocation.id)}
                    >
                      {selectedMap?.hub === selectedLocation.id ? "★ Hub (click to clear)" : "Set as hub"}
                    </button>
                    <button type="button" className="ghost small-btn" onClick={() => setEditingScene(selectedLocation.id)}>
                      Edit playfield…
                    </button>
                    <button type="button" className="ghost small-btn danger" onClick={() => deleteLocation(selectedLocation.id)}>Delete</button>
                  </div>
                  <button type="submit" className="primary small-btn">Save location</button>
                </form>

                <h4>Connections</h4>
                <div className="mb-links">
                  {selectedMap?.locations.filter((l) => l.id !== selectedLocation.id).map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={`mb-link-chip ${selectedLocation.links.includes(l.id) ? "active" : ""}`}
                      onClick={() => toggleLink(selectedLocation.id, l.id)}
                    >
                      {l.name}
                    </button>
                  ))}
                </div>
              </>
            ) : selection?.kind === "scene" && selectedScene && draft ? (
              <>
                <h3>Scene</h3>
                <form
                  className="mb-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveSceneDraft();
                  }}
                >
                  <label className="field">
                    <span>Name</span>
                    <input value={String(draft.name ?? "")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <select value={String(draft.type ?? "scene")} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                      {SCENE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Location</span>
                    <select value={String(draft.location ?? "")} onChange={(e) => setDraft({ ...draft, location: e.target.value })}>
                      {selectedMap?.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Order</span>
                    <input type="number" min={0} step={1} value={String(draft.order ?? 0)} onChange={(e) => setDraft({ ...draft, order: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Description</span>
                    <textarea rows={3} value={String(draft.description ?? "")} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Important (feeds the DM)</span>
                    <textarea rows={4} value={String(draft.importance ?? "")} onChange={(e) => setDraft({ ...draft, importance: e.target.value })} placeholder="What the DM must never forget about this scene…" />
                  </label>
                  <div className="mb-hub-row">
                    <button type="button" className="ghost small-btn danger" onClick={() => deleteScene(selectedScene.id)}>Delete scene</button>
                    <button type="submit" className="primary small-btn">Save scene</button>
                  </div>
                </form>
              </>
            ) : (
              <div className="mb-empty">
                <h3>Nothing selected</h3>
                <p className="muted small">Click a node on the canvas to edit a location, or a scene in the list.</p>
                <h4>How it works</h4>
                <ul className="mb-help">
                  <li><strong>Rooms &amp; areas</strong> are places on the map.</li>
                  <li><strong>Scenes</strong> are moments — with an “Important” note that is injected into the DM context when the player is in that location.</li>
                  <li><strong>NPCs</strong> live in the NPC library and define what each character knows and doesn&rsquo;t know.</li>
                </ul>
              </div>
            )}
          </aside>
          </div>
        </div>
      ) : (
        <div className="map-builder-grid npc-grid">
          <aside className="panel map-builder-left">
            <h3>NPC library</h3>
            <ul className="mb-list">
              {world?.npcs.map((n) => {
                const loc = allLocations.find((l) => l.id === n.location);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={`mb-list-item ${selection?.kind === "npc" && selection.id === n.id ? "active" : ""}`}
                      onClick={() => { setSelection({ kind: "npc", id: n.id }); setDraft(null); }}
                    >
                      {n.name}
                      <span className="muted small">{n.location ? loc?.name ?? n.location : "no location"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="ghost small-btn" onClick={addNpc}>+ New NPC</button>
          </aside>

          <aside className="panel map-builder-right">
            {selection?.kind === "npc" && selectedNpc && draft ? (
              <>
                <h3>NPC</h3>
                <form
                  className="mb-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveNpcDraft();
                  }}
                >
                  <label className="field">
                    <span>Name</span>
                    <input value={String(draft.name ?? "")} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <input value={String(draft.type ?? "npc")} onChange={(e) => setDraft({ ...draft, type: e.target.value })} placeholder="npc" />
                  </label>
                  <label className="field">
                    <span>Location</span>
                    <select value={String(draft.location ?? "")} onChange={(e) => setDraft({ ...draft, location: e.target.value })}>
                      <option value="">— none —</option>
                      {allLocations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.mapName})</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Disposition</span>
                    <input value={String(draft.disposition ?? "")} onChange={(e) => setDraft({ ...draft, disposition: e.target.value })} placeholder="friendly / hostile / uncertain" />
                  </label>
                  <label className="field">
                    <span>Description</span>
                    <textarea rows={3} value={String(draft.description ?? "")} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Knows (one per line)</span>
                    <textarea rows={4} value={String(draft.knowsText ?? "")} onChange={(e) => setDraft({ ...draft, knowsText: e.target.value })} placeholder="What this character knows…" />
                  </label>
                  <label className="field">
                    <span>Does NOT know (one per line)</span>
                    <textarea rows={4} value={String(draft.doesNotKnowText ?? "")} onChange={(e) => setDraft({ ...draft, doesNotKnowText: e.target.value })} placeholder="What this character does NOT know — the DM must not leak these…" />
                  </label>
                  <label className="field">
                    <span>Notes (admin only)</span>
                    <textarea rows={2} value={String(draft.notes ?? "")} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
                  </label>
                  <div className="mb-hub-row">
                    <button type="button" className="ghost small-btn danger" onClick={() => deleteNpc(selectedNpc.id)}>Delete NPC</button>
                    <button type="submit" className="primary small-btn">Save NPC</button>
                  </div>
                </form>
              </>
            ) : (
              <div className="mb-empty">
                <h3>Nothing selected</h3>
                <p className="muted small">Pick an NPC from the library, or add a new one.</p>
              </div>
            )}
          </aside>
        </div>
      )}
      {editingScene && (
        <SceneEditor
          locationId={editingScene}
          npcs={(world?.npcs ?? []).map((n) => ({ id: n.id, name: n.name }))}
          locations={allLocations.map((l) => ({ id: l.id, name: l.name }))}
          onClose={() => setEditingScene(null)}
        />
      )}
    </div>
  );
}
