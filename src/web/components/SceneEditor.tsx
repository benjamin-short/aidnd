import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Character, SceneExit, SceneHotspot, SceneLayout, SceneProp, ScenePropKind, SceneWall } from "../clientApi";
import { deleteAdminScene, getAdminScene, saveAdminScene } from "../clientApi";
import { drawScene, type DrawState } from "../sceneRender";
import { useCustomSprites } from "../spriteStore";
import { ScenePlayfield } from "./ScenePlayfield";
import { ScenePlacement, type ScenePreselect } from "./ScenePlacement";

type Tool = "select" | "wall" | "prop" | "hotspot" | "exit" | "spawn" | "dm" | "drop" | "delete";
type Sel = { kind: "wall" | "prop" | "hotspot" | "exit"; index: number } | null;

const PROP_KINDS: ScenePropKind[] = ["rect", "circle", "ellipse", "table", "rug", "fireplace", "bar", "shelf", "crate", "barrel", "stall", "tree", "fountain", "lamp", "crate-stack", "ledge"];
const PROP_LABEL: Partial<Record<ScenePropKind, string>> = {
  rect: "Stone block", circle: "Circle", ellipse: "Ellipse", table: "Table", rug: "Rug",
  fireplace: "Fireplace", bar: "Bar", shelf: "Shelf", crate: "Crate", barrel: "Barrel",
  stall: "Stall", tree: "Tree", fountain: "Fountain", lamp: "Lamp",
  "crate-stack": "Crate stack", ledge: "Ledge",
};
const PROP_COLORS: Record<ScenePropKind, string> = {
  rect: "#8a7460", circle: "#7c8a60", ellipse: "#7c6a8a", table: "#9a6a44", rug: "#7a3a44",
  fireplace: "#b05030", bar: "#6a4a34", shelf: "#5f7a4a", crate: "#8a6a3a", barrel: "#7a5a34",
  stall: "#b08040", tree: "#3f7a3f", fountain: "#4a7ab0", lamp: "#e8c050",
  "crate-stack": "#a87c44", ledge: "#6a6a72",
};
const PROP_SIZE: Partial<Record<ScenePropKind, { w?: number; h?: number; r?: number }>> = {
  table: { w: 90, h: 60 }, rug: { w: 200, h: 140 }, fireplace: { w: 120, h: 40 }, bar: { w: 160, h: 60 },
  shelf: { w: 130, h: 24 }, crate: { w: 56, h: 52 }, stall: { w: 190, h: 110 }, tree: { r: 42 },
  fountain: { r: 70 }, circle: { r: 30 }, ellipse: { w: 80, h: 50 }, barrel: { r: 24 }, rect: { w: 100, h: 40 },
  "crate-stack": { w: 72, h: 64 }, ledge: { w: 120, h: 28 },
};
const HOTSPOT_COLORS: Record<SceneHotspot["kind"], string> = { npc: "#d8c8e8", monster: "#e89090", sign: "#ffdc87", clue: "#7ddfcc" };

function defaultLayout(id: string, name: string): SceneLayout {
  return {
    id, name,
    size: { width: 960, height: 624 },
    viewport: { width: 960, height: 624 },
    spawn: { x: 480, y: 312 },
    floor: { color: "#333a33", pattern: "stones" },
    walls: [], props: [], hotspots: [], exits: [],
  };
}

/** Bounding box of an item in world coordinates, for hit tests. */
function bounds(l: SceneLayout, sel: NonNullable<Sel>): { x: number; y: number; w: number; h: number } | null {
  if (sel.kind === "wall") { const w = l.walls[sel.index]; return w ? { x: w.x, y: w.y, w: w.w, h: w.h } : null; }
  if (sel.kind === "exit") { const e = l.exits[sel.index]; return e ? { x: e.x, y: e.y, w: e.w, h: e.h } : null; }
  if (sel.kind === "prop") {
    const p = l.props[sel.index]!;
    const w = p.w ?? (p.r ?? 24) * 2, h = p.h ?? (p.r ?? 24) * 2;
    return { x: p.x - w / 2, y: p.y - h / 2, w, h };
  }
  const hsp = l.hotspots[sel.index]!;
  const r = Math.max(hsp.radius ?? 20, 22);
  return { x: hsp.x - r, y: hsp.y - r, w: r * 2, h: r * 2 };
}

function hit(l: SceneLayout, x: number, y: number): Sel {
  const inside = (b: { x: number; y: number; w: number; h: number }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  for (let i = l.hotspots.length - 1; i >= 0; i--) if (inside(bounds(l, { kind: "hotspot", index: i })!)) return { kind: "hotspot", index: i };
  for (let i = l.props.length - 1; i >= 0; i--) if (inside(bounds(l, { kind: "prop", index: i })!)) return { kind: "prop", index: i };
  for (let i = l.exits.length - 1; i >= 0; i--) if (inside(bounds(l, { kind: "exit", index: i })!)) return { kind: "exit", index: i };
  for (let i = l.walls.length - 1; i >= 0; i--) if (inside(bounds(l, { kind: "wall", index: i })!)) return { kind: "wall", index: i };
  return null;
}

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(uid++).toString(36)}`;

export function SceneEditor({
  locationId,
  npcs,
  locations,
  testCharacter,
  initialPlayMode = false,
  preselect,
  onClose,
}: {
  locationId: string;
  npcs: { id: string; name: string }[];
  locations: { id: string; name: string }[];
  testCharacter?: Character | null;
  initialPlayMode?: boolean;
  preselect?: ScenePreselect | null;
  onClose: () => void;
}) {
  const [layout, setLayout] = useState<SceneLayout | null>(null);
  const [existed, setExisted] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [propKind, setPropKind] = useState<ScenePropKind>("table");
  const [hotspotKind, setHotspotKind] = useState<SceneHotspot["kind"]>("npc");
  const [sel, setSel] = useState<Sel>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playMode, setPlayMode] = useState(initialPlayMode);
  const [dropPos, setDropPos] = useState<{ x: number; y: number } | null>(null);
  const [testRunKey, setTestRunKey] = useState(0);
  const [testNote, setTestNote] = useState<string | null>(null);
  const [testLookKey, setTestLookKey] = useState<string>(testCharacter ? "hero" : "Human");
  const { sprites: customSprites } = useCustomSprites();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const reloadLayout = useCallback(() => {
    getAdminScene(locationId)
      .then(({ layout: raw }) => {
        if (raw) setLayout(raw as unknown as SceneLayout);
      })
      .catch(() => undefined);
  }, [locationId]);
  const dragRef = useRef<
    | { mode: "move"; sel: NonNullable<Sel>; ox: number; oy: number }
    | { mode: "draw"; start: { x: number; y: number } }
    | null
  >(null);
  /** Live rectangle while dragging a wall/exit. */
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useEffect(() => {
    getAdminScene(locationId)
      .then(({ layout: raw }) => {
        setExisted(Boolean(raw));
        setLayout(raw ? (raw as unknown as SceneLayout) : defaultLayout(locationId, locationId));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [locationId]);

  const scale = layout ? Math.min(920 / layout.size.width, 560 / layout.size.height) : 1;
  const view = layout ? { w: layout.size.width * scale, h: layout.size.height * scale } : { w: 0, h: 0 };

  // --- draw: the actual game renderer, with light editor overlays on top ---
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !layout) return;

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, layout.size.width, layout.size.height);

    // The same compositor the players see — real floors, walls, props, exits,
    // NPC/monster sprites, clues and markers. A fixed clock keeps the editor
    // preview calm (no flickering fire/juggling) while still showing the art.
    const state: DrawState = {
      time: 0,
      view: { x: 0, y: 0, w: layout.size.width, h: layout.size.height },
      discoveredClues: new Set<string>(),
      cellar: new Set<string>(),
      fired: new Map<string, number>(),
      slainSpots: new Set<string>(),
      nearHotspot: null,
      sprites: [],
      dm: layout.dm ? { x: layout.dm.x, y: layout.dm.y, name: "DM" } : null,
    };
    try {
      drawScene(ctx, layout, state);
    } catch {
      // A half-edited layout should never blank the whole editor.
    }

    // Very faint placement grid (editor-only) — keep it subtle over the art.
    ctx.strokeStyle = "rgba(255,255,255,0.045)";
    ctx.lineWidth = 1 / scale;
    for (let x = 0; x <= layout.size.width; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, layout.size.height); ctx.stroke();
    }
    for (let y = 0; y <= layout.size.height; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(layout.size.width, y); ctx.stroke();
    }

    const text = (s: string, x: number, y: number, color: string) => {
      ctx.font = `${11 / scale}px monospace`;
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.fillText(s, x, y);
    };

    // Hotspot reach rings + ref labels (editor-only guides).
    for (const h of layout.hotspots) {
      ctx.strokeStyle = HOTSPOT_COLORS[h.kind];
      ctx.lineWidth = 1.5 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.beginPath(); ctx.arc(h.x, h.y, h.radius ?? 40, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      text(`${h.kind}${h.refId ? `:${h.refId}` : ""}`, h.x, h.y + 4, HOTSPOT_COLORS[h.kind]);
    }

    // Exit destination labels (the doors themselves are drawn by the real renderer).
    for (const e of layout.exits) {
      text(`→ ${e.to}`, e.x + e.w / 2, e.y - 5, "#e8c050");
    }

    if (layout.spawn) {
      ctx.strokeStyle = "#7ac88a"; ctx.lineWidth = 2 / scale;
      ctx.beginPath(); ctx.moveTo(layout.spawn.x - 10, layout.spawn.y); ctx.lineTo(layout.spawn.x + 10, layout.spawn.y);
      ctx.moveTo(layout.spawn.x, layout.spawn.y - 10); ctx.lineTo(layout.spawn.x, layout.spawn.y + 10); ctx.stroke();
      text("spawn", layout.spawn.x, layout.spawn.y + 22, "#7ac88a");
    }
    if (layout.dm) {
      text("DM", layout.dm.x, layout.dm.y - 12, "#b08ae8");
    }
    if (sel) {
      const b = bounds(layout, sel);
      if (b) { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2 / scale; ctx.strokeRect(b.x, b.y, b.w, b.h); }
    }
    if (draft) {
      ctx.strokeStyle = "#e8efe6";
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.strokeRect(draft.x, draft.y, draft.w, draft.h);
      ctx.setLineDash([]);
    }
  }, [layout, sel, scale, draft]);

  const selItem = useMemo(() => {
    if (!sel || !layout) return null;
    if (sel.kind === "wall") return layout.walls[sel.index];
    if (sel.kind === "prop") return layout.props[sel.index];
    if (sel.kind === "hotspot") return layout.hotspots[sel.index];
    return layout.exits[sel.index];
  }, [sel, layout]);

  const testLook = useMemo(() => {
    if (testLookKey === "hero" && testCharacter) {
      return { name: testCharacter.name, race: testCharacter.race, appearance: testCharacter.appearance };
    }
    if (testLookKey.startsWith("custom:")) {
      const spriteId = testLookKey.slice("custom:".length);
      const sp = customSprites.find((s) => s.id === spriteId);
      return {
        name: sp?.name ?? spriteId,
        race: "Human",
        appearance: {
          gender: "Nonbinary" as const,
          hair: "Sweep" as const,
          headwear: "None" as const,
          beard: "None" as const,
          tunic: "#338b92",
          trim: "#efb953",
          hairColor: "#713f30",
          hatColor: "#604687",
          spriteId,
        },
      };
    }
    return { name: "Tester", race: testLookKey || "Human" };
  }, [testLookKey, testCharacter, customSprites]);

  const playLayout = useMemo(() => {
    if (!layout) return null;
    if (!dropPos) return layout;
    return { ...layout, spawn: dropPos };
  }, [layout, dropPos]);

  // In test mode the WASD keys must reach the playfield, not a focused button/select.
  useEffect(() => {
    if (!playMode) return;
    const t = window.setTimeout(() => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      const canvas = document.querySelector<HTMLCanvasElement>(".scene-test-playfield canvas");
      canvas?.focus?.();
    }, 30);
    return () => window.clearTimeout(t);
  }, [playMode, testRunKey]);

  if (!layout) return (
    <div className="scene-editor-overlay"><div className="scene-editor panel">
      <header><h3>Playfield · {locationId}</h3><button type="button" className="ghost small-btn" onClick={onClose}>Close</button></header>
      {error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>}
    </div></div>
  );

  const toWorld = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  const patch = (fn: (l: SceneLayout) => SceneLayout) => { setSel(null); setLayout((l) => (l ? fn(structuredClone(l)) : l)); };

  const onDown = (e: React.PointerEvent) => {
    const { x, y } = toWorld(e);
    if (tool === "drop") {
      setDropPos({ x: Math.round(x), y: Math.round(y) });
      setTestRunKey((k) => k + 1);
      setTestNote("Dropped character — walk with WASD / Arrow keys or click.");
      setPlayMode(true);
      return;
    }
    if (tool === "spawn") return patch((l) => ({ ...l, spawn: { x: Math.round(x), y: Math.round(y) } }));
    if (tool === "dm") return patch((l) => ({ ...l, dm: { x: Math.round(x), y: Math.round(y) } }));
    if (tool === "prop") {
      const size = PROP_SIZE[propKind] ?? {};
      return patch((l) => {
        l.props.push({ id: nextId(propKind), kind: propKind, x: Math.round(x), y: Math.round(y), ...size, label: undefined });
        return l;
      });
    }
    if (tool === "hotspot") {
      return patch((l) => {
        l.hotspots.push({ id: nextId(hotspotKind), kind: hotspotKind, x: Math.round(x), y: Math.round(y), label: `New ${hotspotKind}`, prompt: undefined });
        return l;
      });
    }
    if (tool === "wall" || tool === "exit") {
      dragRef.current = { mode: "draw", start: { x, y } };
      setDraft({ x, y, w: 0, h: 0 });
      try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      return;
    }
    const found = hit(layout, x, y);
    if (tool === "delete") {
      if (!found) return;
      return patch((l) => {
        if (found.kind === "wall") l.walls.splice(found.index, 1);
        if (found.kind === "prop") l.props.splice(found.index, 1);
        if (found.kind === "hotspot") l.hotspots.splice(found.index, 1);
        if (found.kind === "exit") l.exits.splice(found.index, 1);
        return l;
      });
    }
    setSel(found);
    if (found) {
      const b = bounds(layout, found)!;
      dragRef.current = { mode: "move", sel: found, ox: x - b.x, oy: y - b.y };
      try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = toWorld(e);
    if (drag.mode === "draw") {
      setDraft({
        x: Math.round(Math.min(drag.start.x, x)),
        y: Math.round(Math.min(drag.start.y, y)),
        w: Math.round(Math.abs(x - drag.start.x)),
        h: Math.round(Math.abs(y - drag.start.y)),
      });
      return;
    }
    setLayout((l) => {
      if (!l) return l;
      const nx = Math.round(x - drag.ox), ny = Math.round(y - drag.oy);
      const copy = structuredClone(l);
      const b = bounds(copy, drag.sel)!;
      const dx = nx - b.x, dy = ny - b.y;
      if (drag.sel.kind === "wall") Object.assign(copy.walls[drag.sel.index], { x: nx, y: ny });
      if (drag.sel.kind === "exit") Object.assign(copy.exits[drag.sel.index], { x: nx, y: ny });
      if (drag.sel.kind === "prop") Object.assign(copy.props[drag.sel.index], { x: b.x + dx + b.w / 2, y: b.y + dy + b.h / 2 });
      if (drag.sel.kind === "hotspot") Object.assign(copy.hotspots[drag.sel.index], { x: b.x + dx + b.w / 2, y: b.y + dy + b.h / 2 });
      return copy;
    });
  };

  const onUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    const rect = draft;
    setDraft(null);
    if (!drag || drag.mode !== "draw" || !rect || rect.w < 8 || rect.h < 8) return; // too small — ignore
    patch((l) => {
      if (tool === "wall") l.walls.push({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });
      if (tool === "exit") {
        l.exits.push({
          id: nextId("exit"),
          to: locations[0]?.id ?? "",
          x: rect.x, y: rect.y, w: rect.w, h: rect.h,
          label: locations[0]?.name ?? "Exit",
        });
      }
      return l;
    });
  };

  async function save() {
    if (!layout) return;
    setBusy(true);
    setError(null);
    try {
      const { layout: saved } = await saveAdminScene(layout.id, layout);
      setLayout(saved);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!layout || !existed || !confirm("Delete this playfield? The room becomes unwalkable.")) return;
    setBusy(true);
    try {
      await deleteAdminScene(layout.id);
      setExisted(false);
      setLayout(defaultLayout(layout.id, layout.name));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const setField = (field: string, value: unknown) =>
    patch((l) => {
      const item = sel && (sel.kind === "wall" ? l.walls[sel.index] : sel.kind === "prop" ? l.props[sel.index] : sel.kind === "hotspot" ? l.hotspots[sel.index] : l.exits[sel.index]) as Record<string, unknown> | undefined;
      if (item) item[field] = value;
      return l;
    });

  const num = (v: string, fallback: number) => (v.trim() === "" || !Number.isFinite(Number(v)) ? fallback : Number(v));

  return (
    <div className="scene-editor-overlay">
      <div className="scene-editor panel" role="dialog" aria-label={`Playfield editor for ${locationId}`}>
        <header className="scene-editor-head">
          <div>
            <p className="eyebrow">Admin · Playfield</p>
            <h3>{layout.name} <span className="muted small">({layout.id} · {layout.size.width}×{layout.size.height}px · light {Math.round((layout.light ?? 1) * 100)}%)</span></h3>
          </div>
          <div className="scene-editor-actions">
            <button
              type="button"
              className={`small-btn ${playMode ? "primary" : "ghost"}`}
              onClick={() => {
                setTestNote(null);
                if (!playMode) setTestRunKey((k) => k + 1);
                setPlayMode((v) => !v);
              }}
            >
              {playMode ? "✏ Back to Edit" : "▶ Test Walk"}
            </button>
            <button type="button" className="primary small-btn" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
            {existed && <button type="button" className="ghost small-btn danger" disabled={busy} onClick={remove}>Delete</button>}
            <button type="button" className="ghost small-btn" onClick={onClose}>Close</button>
          </div>
        </header>
        {error && <p className="error">{error}</p>}
        {playMode && playLayout ? (
          <div className="scene-test-wrap">
            <div className="scene-test-bar">
              <label className="sprite-inline-pair">
                <span>Character</span>
                <select
                  value={testLookKey}
                  onChange={(e) => {
                    setTestLookKey(e.target.value);
                    e.currentTarget.blur();
                    const canvas = document.querySelector<HTMLCanvasElement>(".scene-test-playfield canvas");
                    canvas?.focus?.();
                  }}
                >
                  {testCharacter && <option value="hero">{testCharacter.name} ({testCharacter.race})</option>}
                  {["Human", "Elf", "Dwarf", "Orc", "Mystic"].map((r) => (
                    <option key={r} value={r}>{r} Adventurer</option>
                  ))}
                  {customSprites.map((s) => (
                    <option key={s.id} value={`custom:${s.id}`}>Custom: {s.name}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="ghost small-btn"
                onClick={() => {
                  setDropPos(null);
                  setTestRunKey((k) => k + 1);
                  setTestNote("Reset to room spawn.");
                }}
              >
                ↺ Reset to Spawn
              </button>
              <button
                type="button"
                className="ghost small-btn"
                onClick={() => {
                  setPlayMode(false);
                  setTool("drop");
                }}
              >
                📍 Pick Drop Spot
              </button>
              <span className="muted small">
                {testNote ?? "WASD / Arrow keys or click to walk · E to test hotspots"}
              </span>
            </div>
            <div className="scene-test-playfield">
              <ScenePlayfield
                key={`${playLayout.id}:${testRunKey}`}
                layout={playLayout}
                myUserId="editor-tester"
                myUsername={testLook.name}
                myLook={testLook}
                remoteSprites={[]}
                cellar={[]}
                onInteractNpc={(h) => setTestNote(`Talked to NPC "${h.label}"${h.refId ? ` (${h.refId})` : ""}.`)}
                onInteractClue={(h) => setTestNote(`Inspected clue "${h.label}".`)}
                onInteractSign={(h) => setTestNote(`Read sign "${h.label}".`)}
                onInteractMonster={(h) => setTestNote(`Engaged monster "${h.label}"${h.refId ? ` (${h.refId})` : ""}.`)}
                onInteractDm={() => setTestNote("Talked to DM.")}
                onExit={(to) => setTestNote(`Stepped on exit → "${to}" (kept in room test).`)}
              />
            </div>
          </div>
        ) : (
        <>
        <div className="scene-editor-toolbar" role="toolbar" aria-label="Tools">
          {(["select", "wall", "prop", "hotspot", "exit", "spawn", "dm", "drop", "delete"] as Tool[]).map((t) => (
            <button key={t} type="button" className={`ghost small-btn ${tool === t ? "active" : ""}`} onClick={() => { setTool(t); setSel(null); }}>
              {t === "drop" ? "📍 drop & walk" : t}
            </button>
          ))}
          {(tool === "prop" || tool === "hotspot") && (
            <div className={`scene-place-picker ${tool}`}>
              {tool === "prop" ? (
                PROP_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`ghost small-btn ${propKind === k ? "active" : ""}`}
                    onClick={() => setPropKind(k)}
                    title={`Place a ${k}`}
                  >
                    {PROP_LABEL[k] ?? k}
                  </button>
                ))
              ) : (
                (["npc", "monster", "sign", "clue"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`ghost small-btn ${hotspotKind === k ? "active" : ""}`}
                    onClick={() => setHotspotKind(k)}
                    title={`Place a ${k} hotspot`}
                  >
                    {k}
                  </button>
                ))
              )}
            </div>
          )}
          <span className="muted small scene-editor-help">
            {tool === "select" && "Click to select · drag to move"}
            {tool === "wall" && "Drag to draw a wall"}
            {tool === "exit" && "Drag to draw an exit door"}
            {tool === "prop" && "Click to place the prop"}
            {tool === "hotspot" && "Click to place the hotspot"}
            {tool === "spawn" && "Click to set the entry point"}
            {tool === "dm" && "Click to place the DM"}
            {tool === "drop" && "Click anywhere on the room to drop a character & start walking"}
            {tool === "delete" && "Click an item to remove it"}
          </span>
        </div>
        <div className="scene-editor-body">
          <canvas
            ref={canvasRef}
            width={view.w}
            height={view.h}
            className="scene-editor-canvas"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          />
          <aside className="scene-editor-side">
            <div className="scene-editor-side-grid">
            <div className="scene-editor-side-main">
            {selItem ? (
              <>
                <h4>{{ wall: "Wall", prop: "Prop", hotspot: "Hotspot", exit: "Exit" }[sel!.kind]}</h4>
                <div className="mb-xy-row">
                  <label className="field"><span>X</span><input type="number" value={String(Math.round((selItem as unknown as { x: number }).x))} onChange={(e) => setField("x", num(e.target.value, 0))} /></label>
                  <label className="field"><span>Y</span><input type="number" value={String(Math.round((selItem as unknown as { y: number }).y))} onChange={(e) => setField("y", num(e.target.value, 0))} /></label>
                </div>
                {sel!.kind === "wall" && (
                  <>
                    <div className="mb-xy-row">
                      <label className="field"><span>W</span><input type="number" value={String((selItem as SceneWall).w)} onChange={(e) => setField("w", num(e.target.value, 0))} /></label>
                      <label className="field"><span>H</span><input type="number" value={String((selItem as SceneWall).h)} onChange={(e) => setField("h", num(e.target.value, 0))} /></label>
                    </div>
                    <label className="field"><span>Color</span><input type="color" value={(selItem as SceneWall).color ?? "#5a4a52"} onChange={(e) => setField("color", e.target.value)} /></label>
                  </>
                )}
                {sel!.kind === "prop" && (
                  <>
                    <div className="mb-xy-row">
                      <label className="field"><span>W</span><input type="number" value={String((selItem as SceneProp).w ?? "")} onChange={(e) => setField("w", e.target.value === "" ? undefined : num(e.target.value, 40))} /></label>
                      <label className="field"><span>H</span><input type="number" value={String((selItem as SceneProp).h ?? "")} onChange={(e) => setField("h", e.target.value === "" ? undefined : num(e.target.value, 40))} /></label>
                    </div>
                    <label className="field"><span>Radius</span><input type="number" value={String((selItem as SceneProp).r ?? "")} onChange={(e) => setField("r", e.target.value === "" ? undefined : num(e.target.value, 24))} /></label>
                    <label className="field"><span>Color</span><input type="color" value={(selItem as SceneProp).color ?? PROP_COLORS[(selItem as SceneProp).kind]} onChange={(e) => setField("color", e.target.value)} /></label>
                    <label className="field"><span>Label</span><input value={(selItem as SceneProp).label ?? ""} onChange={(e) => setField("label", e.target.value || undefined)} /></label>
                    <label className="field checkbox"><input type="checkbox" checked={(selItem as SceneProp).solid !== false} onChange={(e) => setField("solid", e.target.checked)} /> Blocks movement</label>
                  </>
                )}
                {sel!.kind === "hotspot" && (
                  <>
                    {(selItem as SceneHotspot).kind === "npc" ? (
                      <label className="field"><span>NPC</span>
                        <select value={(selItem as SceneHotspot).refId ?? ""} onChange={(e) => setField("refId", e.target.value || undefined)}>
                          <option value="">— none —</option>
                          {npcs.map((n) => <option key={n.id} value={n.id}>{n.name} ({n.id})</option>)}
                        </select>
                      </label>
                    ) : (
                      <label className="field"><span>Ref id</span><input value={(selItem as SceneHotspot).refId ?? ""} placeholder={(selItem as SceneHotspot).kind === "monster" ? "goblin" : "clue id"} onChange={(e) => setField("refId", e.target.value || undefined)} /></label>
                    )}
                    <label className="field"><span>Label</span><input value={(selItem as SceneHotspot).label} onChange={(e) => setField("label", e.target.value)} /></label>
                    <label className="field"><span>Prompt</span><textarea rows={2} value={(selItem as SceneHotspot).prompt ?? ""} onChange={(e) => setField("prompt", e.target.value || undefined)} /></label>
                    <label className="field"><span>Radius</span><input type="number" value={String((selItem as SceneHotspot).radius ?? 40)} onChange={(e) => setField("radius", num(e.target.value, 40))} /></label>
                    <label className="field"><span>Facing</span>
                      <select
                        value={String((selItem as SceneHotspot).facing ?? 0)}
                        onChange={(e) => setField("facing", Number(e.target.value))}
                      >
                        <option value="0">Front (toward camera)</option>
                        <option value="1">Right</option>
                        <option value="-1">Left</option>
                        <option value="2">Back (away)</option>
                      </select>
                    </label>
                  </>
                )}
                {sel!.kind === "exit" && (
                  <>
                    <label className="field"><span>Leads to</span>
                      <select value={(selItem as SceneExit).to} onChange={(e) => setField("to", e.target.value)}>
                        {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.id})</option>)}
                      </select>
                    </label>
                    <div className="mb-xy-row">
                      <label className="field"><span>W</span><input type="number" value={String((selItem as SceneExit).w)} onChange={(e) => setField("w", num(e.target.value, 60))} /></label>
                      <label className="field"><span>H</span><input type="number" value={String((selItem as SceneExit).h)} onChange={(e) => setField("h", num(e.target.value, 24))} /></label>
                    </div>
                    <label className="field"><span>Label</span><input value={(selItem as SceneExit).label} onChange={(e) => setField("label", e.target.value)} /></label>
                  </>
                )}
              </>
            ) : (
              <>
                <h4>Room</h4>
                <label className="field"><span>Name</span><input value={layout.name} onChange={(e) => setLayout({ ...layout, name: e.target.value })} /></label>
                <div className="mb-xy-row">
                  <label className="field"><span>Width</span><input type="number" min={320} value={layout.size.width} onChange={(e) => setLayout({ ...layout, size: { ...layout.size, width: Math.max(320, num(e.target.value, layout.size.width)) } })} /></label>
                  <label className="field"><span>Height</span><input type="number" min={240} value={layout.size.height} onChange={(e) => setLayout({ ...layout, size: { ...layout.size, height: Math.max(240, num(e.target.value, layout.size.height)) } })} /></label>
                </div>
                <label className="field"><span>Floor color</span><input type="color" value={layout.floor.color ?? "#333a33"} onChange={(e) => setLayout({ ...layout, floor: { ...layout.floor, color: e.target.value } })} /></label>
                <label className="field"><span>Floor pattern</span>
                  <select value={layout.floor.pattern ?? "stones"} onChange={(e) => setLayout({ ...layout, floor: { ...layout.floor, pattern: e.target.value as SceneLayout["floor"]["pattern"] } })}>
                    {["planks", "stones", "tiles", "grass", "sand", "none"].map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="field"><span>Ambient light · {Math.round((layout.light ?? 1) * 100)}%</span>
                  <input type="range" min={0} max={100} value={Math.round((layout.light ?? 1) * 100)} onChange={(e) => setLayout({ ...layout, light: Number(e.target.value) / 100 })} />
                </label>
                <p className="muted small">{layout.walls.length} walls · {layout.props.length} props · {layout.hotspots.length} hotspots · {layout.exits.length} exits. Select an item to edit it.</p>
              </>
            )}
            </div>
            <div className="scene-editor-side-placement">
              {!playMode && (
                <ScenePlacement
                  roomId={locationId}
                  npcs={npcs}
                  hotspots={layout.hotspots}
                  onPlaced={reloadLayout}
                  preselect={preselect}
                />
              )}
            </div>
            </div>
          </aside>
        </div>
        </>
        )}
      </div>
    </div>
  );
}