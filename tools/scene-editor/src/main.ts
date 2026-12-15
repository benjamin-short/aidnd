import { api, mapScenes } from "./api";
import { setupCanvas, drawEditorScene, hitTest, screenToWorld, type CanvasView } from "./canvas";
import { makeState, validateScene, newProp, newHotspot, newExit, newWall, uid, PROP_KINDS, FLOOR_COLORS, type EditState, type Selection } from "./state";
import { renderInspector } from "./inspector";
import { $, el } from "./dom";
import type { SceneLayout } from "./types";

const canvas = $<HTMLCanvasElement>("#canvas")!;
const view = setupCanvas(canvas);
const inspectorHost = $<HTMLElement>("#inspector-body")!;
const statusMsg = $<HTMLElement>("#status-msg")!;
const statusErrors = $<HTMLElement>("#status-errors")!;

let state: EditState;
let targets: string[] = [];
let lastSig = "";
let targetsReady = false;

function render() {
  const sig = JSON.stringify({ s: state.scene, sel: state.selected, tool: state.tool, errors: state.errors, drag: drag ? drag.kind + ":" + (drag as { preview?: unknown }).preview : "" });
  if (sig === lastSig) return;
  lastSig = sig;
  const previewWall = drag && drag.kind === "draw" ? drag.preview : null;
  drawEditorScene(view, state, performance.now(), previewWall);
  renderInspector(state, inspectorHost, targets);
  wireInspector();
  updateStatus();
  updatePalette();
}

function updateStatus() {
  const errors = validateScene(state.scene, targets);
  state.errors = errors;
  statusErrors.textContent = errors.length ? errors.join(" · ") : "";
  statusErrors.className = errors.length ? "errors" : "ok";
  if (errors.length) statusErrors.textContent = "⚠ " + errors[0] + (errors.length > 1 ? ` (+${errors.length - 1})` : "");
  const parts: string[] = [];
  parts.push(`${state.scene.name} — ${state.scene.size.width}×${state.scene.size.height}`);
  if (state.dirty) parts.push("unsaved changes");
  else if (state.savedAt) parts.push("saved");
  statusMsg.textContent = parts.join(" · ");
}

function updatePalette() {
  document.querySelectorAll<HTMLButtonElement>(".tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === state.tool));
}

async function load(id: string) {
  const layout = await api.get(id);
  state = makeState(layout);
  state.dirty = false;
  state.selected = null;
  lastSig = "";
  await Promise.all([refreshLists(), refreshTargets()]);
  render();
}

async function refreshLists() {
  const [scenes, npcs, clues, monsters] = await Promise.all([api.list(), api.npcs(), api.clues(), api.monsters()]);
  state.scenes = scenes;
  state.npcs = npcs;
  state.clues = clues;
  state.monsters = monsters;
  const select = $<HTMLSelectElement>("#scene-select")!;
  select.innerHTML = scenes.map((s) => `<option value="${s.id}" ${s.id === state.scene.id ? "selected" : ""}>${s.name}</option>`).join("");
}

async function refreshTargets() {
  try {
    targets = await mapScenes();
    if (!targets.includes(state.scene.id)) targets.push(state.scene.id);
    targetsReady = true;
  } catch {
    targets = [state.scene.id];
  }
  updatePalette();
}

function setDirty() {
  state.dirty = true;
  render();
}

function mutate(fn: (s: SceneLayout) => void) {
  fn(state.scene);
  state.selected = null;
  setDirty();
}

async function save() {
  const errors = validateScene(state.scene, targets);
  if (errors.length) {
    state.error = "Fix errors first";
    state.errors = errors;
    render();
    return;
  }
  state.saving = true;
  state.error = null;
  try {
    const saved = await api.save(state.scene);
    state.scene = saved;
    state.dirty = false;
    state.savedAt = Date.now();
    render();
  } catch (e: unknown) {
    state.error = e instanceof Error ? e.message : String(e);
    if (e && typeof e === "object" && "errors" in e) state.errors = (e as { errors?: string[] }).errors ?? [];
    render();
  } finally {
    state.saving = false;
  }
}

function select(sel: Selection) {
  state.selected = sel;
  render();
}

function deleteSelected() {
  const sel = state.selected;
  if (!sel) return;
  if (sel.kind === "prop") state.scene.props = state.scene.props.filter((p) => p.id !== sel.id);
  else if (sel.kind === "hotspot") state.scene.hotspots = state.scene.hotspots.filter((h) => h.id !== sel.id);
  else if (sel.kind === "exit") state.scene.exits = state.scene.exits.filter((e) => e.id !== sel.id);
  else if (sel.kind === "wall") state.scene.walls = state.scene.walls.filter((_, i) => i !== sel.index);
  else if (sel.kind === "spawn") state.scene.spawn = undefined;
  else if (sel.kind === "dm") state.scene.dm = undefined;
  state.selected = null;
  setDirty();
}

function wireInspector() {
  const sel = state.selected;
  const scene = state.scene;
  const num = (id: string, apply: (v: number) => void) => {
    const el = $<HTMLInputElement>(`#${id}`, inspectorHost);
    if (el) el.oninput = () => apply(Number(el.value) || 0);
  };
  const str = (id: string, apply: (v: string) => void) => {
    const el = $<HTMLInputElement>(`#${id}`, inspectorHost);
    if (el) el.oninput = () => apply(el.value);
  };
  const text = (id: string, apply: (v: string) => void) => {
    const el = $<HTMLInputElement>(`#${id}`, inspectorHost);
    if (el) el.oninput = () => apply(el.value);
  };
  const selEl = (id: string, apply: (v: string) => void) => {
    const el = $<HTMLSelectElement>(`#${id}`, inspectorHost);
    if (el) el.onchange = () => apply(el.value);
  };
  const del = $<HTMLButtonElement>("#del-sel", inspectorHost);
  if (del) del.onclick = deleteSelected;
  str("f-name", (v) => { scene.name = v; setDirty(); });
  num("f-w", (v) => { scene.size.width = v; setDirty(); });
  num("f-h", (v) => { scene.size.height = v; setDirty(); });
  num("f-vw", (v) => { scene.viewport = { width: v, height: scene.viewport?.height ?? 624 }; setDirty(); });
  num("f-vh", (v) => { scene.viewport = { width: scene.viewport?.width ?? 960, height: v }; setDirty(); });
  const fc = $<HTMLInputElement>("#f-floor-color", inspectorHost);
  if (fc) fc.oninput = () => { scene.floor.color = fc.value; setDirty(); };
  const fp = $<HTMLSelectElement>("#f-floor-pattern", inspectorHost);
  if (fp) fp.onchange = () => { scene.floor.pattern = fp.value as typeof scene.floor.pattern; setDirty(); };
  if (sel?.kind === "prop") {
    const p = scene.props.find((x) => x.id === sel.id)!;
    text("p-label", (v) => { p.label = v || undefined; setDirty(); });
    num("p-x", (v) => { p.x = v; setDirty(); });
    num("p-y", (v) => { p.y = v; setDirty(); });
    if (p.r != null) num("p-r", (v) => { p.r = v; setDirty(); });
    else { num("p-w", (v) => { p.w = v; setDirty(); }); num("p-h", (v) => { p.h = v; setDirty(); }); }
    const pc = $<HTMLInputElement>("#p-color", inspectorHost);
    if (pc) pc.oninput = () => { p.color = pc.value; setDirty(); };
    const ps = $<HTMLInputElement>("#p-solid", inspectorHost);
    if (ps) ps.onchange = () => { p.solid = ps.checked; setDirty(); };
  } else if (sel?.kind === "hotspot") {
    const h = scene.hotspots.find((x) => x.id === sel.id)!;
    text("h-label", (v) => { h.label = v; setDirty(); });
    text("h-prompt", (v) => { h.prompt = v || undefined; setDirty(); });
    num("h-radius", (v) => { h.radius = v; setDirty(); });
    num("h-x", (v) => { h.x = v; setDirty(); });
    num("h-y", (v) => { h.y = v; setDirty(); });
    selEl("h-ref", (v) => { h.refId = v; setDirty(); });
  } else if (sel?.kind === "exit") {
    const e = scene.exits.find((x) => x.id === sel.id)!;
    text("e-label", (v) => { e.label = v; setDirty(); });
    selEl("e-to", (v) => { e.to = v; setDirty(); });
    num("e-x", (v) => { e.x = v; setDirty(); });
    num("e-y", (v) => { e.y = v; setDirty(); });
    num("e-w", (v) => { e.w = v; setDirty(); });
    num("e-h", (v) => { e.h = v; setDirty(); });
  } else if (sel?.kind === "wall") {
    const w = scene.walls[sel.index];
    if (w) {
      num("w-x", (v) => { w.x = v; setDirty(); });
      num("w-y", (v) => { w.y = v; setDirty(); });
      num("w-w", (v) => { w.w = v; setDirty(); });
      num("w-h", (v) => { w.h = v; setDirty(); });
      const wc = $<HTMLInputElement>("#w-color", inspectorHost);
      if (wc) wc.oninput = () => { w.color = wc.value; setDirty(); };
    }
  } else if (sel?.kind === "spawn" && scene.spawn) {
    num("s-x", (v) => { scene.spawn!.x = v; setDirty(); });
    num("s-y", (v) => { scene.spawn!.y = v; setDirty(); });
  } else if (sel?.kind === "dm" && scene.dm) {
    num("d-x", (v) => { scene.dm!.x = v; setDirty(); });
    num("d-y", (v) => { scene.dm!.y = v; setDirty(); });
  }
}

// --- pointer interaction ---
type Drag =
  | { kind: "move"; sel: NonNullable<Selection>; startX: number; startY: number; orig: { x: number; y: number } }
  | { kind: "draw"; startX: number; startY: number; preview: { x: number; y: number; w: number; h: number } | null };

let drag: Drag | null = null;

function canvasPos(e: PointerEvent): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function handleDown(e: PointerEvent) {
  if (state.preview) return; // no editing while walking the preview
  const { x, y } = canvasPos(e);
  const world = screenToWorld(view, x, y);
  canvas.setPointerCapture(e.pointerId);

  if (state.tool === "wall") {
    drag = { kind: "draw", startX: world.x, startY: world.y, preview: null };
    return;
  }
  if (state.tool !== "select") {
    // create new item at the click
    if (state.tool === "prop") {
      const prop = newProp(state.propKind, world.x, world.y);
      state.scene.props.push(prop);
      select({ kind: "prop", id: prop.id });
      setDirty();
      drag = { kind: "move", sel: { kind: "prop", id: prop.id }, startX: world.x, startY: world.y, orig: { x: prop.x, y: prop.y } };
      return;
    }
    if (state.tool === "hotspot") {
      const hot = newHotspot(state.hotspotKind, world.x, world.y, state.npcs, state.clues, state.monsters);
      state.scene.hotspots.push(hot);
      select({ kind: "hotspot", id: hot.id });
      setDirty();
      drag = { kind: "move", sel: { kind: "hotspot", id: hot.id }, startX: world.x, startY: world.y, orig: { x: hot.x, y: hot.y } };
      return;
    }
    if (state.tool === "exit") {
      const exit = newExit(world.x - 64, world.y - 15);
      state.scene.exits.push(exit);
      select({ kind: "exit", id: exit.id });
      setDirty();
      drag = { kind: "move", sel: { kind: "exit", id: exit.id }, startX: world.x, startY: world.y, orig: { x: exit.x, y: exit.y } };
      return;
    }
    if (state.tool === "spawn") {
      state.scene.spawn = { x: Math.round(world.x), y: Math.round(world.y) };
      select({ kind: "spawn" });
      setDirty();
      drag = null;
      return;
    }
    if (state.tool === "dm") {
      state.scene.dm = { x: Math.round(world.x), y: Math.round(world.y) };
      select({ kind: "dm" });
      setDirty();
      drag = null;
      return;
    }
  }

  // select tool
  const hit = hitTest(view, state, x, y);
  if (hit) {
    const sel: Selection =
      hit.kind === "wall" ? { kind: "wall", index: hit.id as number } : { kind: hit.kind as "prop", id: hit.id as string };
    select(sel);
    // drag to move
    const orig = origPos(sel);
    if (orig) drag = { kind: "move", sel, startX: world.x, startY: world.y, orig };
  } else {
    select(null);
    drag = null;
  }
}

function origPos(sel: NonNullable<Selection>): { x: number; y: number } | null {
  const scene = state.scene;
  if (sel.kind === "prop") { const p = scene.props.find((x) => x.id === sel.id); return p ? { x: p.x, y: p.y } : null; }
  if (sel.kind === "hotspot") { const h = scene.hotspots.find((x) => x.id === sel.id); return h ? { x: h.x, y: h.y } : null; }
  if (sel.kind === "exit") { const e = scene.exits.find((x) => x.id === sel.id); return e ? { x: e.x, y: e.y } : null; }
  if (sel.kind === "spawn" && scene.spawn) return { x: scene.spawn.x, y: scene.spawn.y };
  if (sel.kind === "dm" && scene.dm) return { x: scene.dm.x, y: scene.dm.y };
  if (sel.kind === "wall") { const w = scene.walls[sel.index]; return w ? { x: w.x, y: w.y } : null; }
  return null;
}

function handleMove(e: PointerEvent) {
  if (!drag) return;
  const { x, y } = canvasPos(e);
  const world = screenToWorld(view, x, y);
  const scene = state.scene;

  if (drag.kind === "draw") {
    const w = Math.abs(world.x - drag.startX);
    const h = Math.abs(world.y - drag.startY);
    if (w < 4 && h < 4) { drag.preview = null; return; }
    drag.preview = {
      x: Math.min(world.x, drag.startX),
      y: Math.min(world.y, drag.startY),
      w: Math.max(w, 8),
      h: Math.max(h, 8),
    };
    render();
    return;
  }

  const dx = world.x - drag.startX;
  const dy = world.y - drag.startY;

  if (drag.kind === "move") {
    const sel = drag.sel;
    if (sel.kind === "prop") { const p = scene.props.find((x) => x.id === sel.id); if (p) { p.x = drag.orig.x + dx; p.y = drag.orig.y + dy; } }
    else if (sel.kind === "hotspot") { const h = scene.hotspots.find((x) => x.id === sel.id); if (h) { h.x = drag.orig.x + dx; h.y = drag.orig.y + dy; } }
    else if (sel.kind === "exit") { const e = scene.exits.find((x) => x.id === sel.id); if (e) { e.x = drag.orig.x + dx; e.y = drag.orig.y + dy; } }
    else if (sel.kind === "wall") { const w = scene.walls[sel.index]; if (w) { w.x = drag.orig.x + dx; w.y = drag.orig.y + dy; } }
    else if (sel.kind === "spawn" && scene.spawn) { scene.spawn.x = drag.orig.x + dx; scene.spawn.y = drag.orig.y + dy; }
    else if (sel.kind === "dm" && scene.dm) { scene.dm.x = drag.orig.x + dx; scene.dm.y = drag.orig.y + dy; }
    render();
  }
}

function handleUp(e: PointerEvent) {
  if (!drag) return;
  if (drag.kind === "draw") {
    if (drag.preview) {
      state.scene.walls.push(newWall(drag.preview.x, drag.preview.y, drag.preview.w, drag.preview.h));
      state.selected = { kind: "wall", index: state.scene.walls.length - 1 };
      setDirty();
    }
  } else if (drag.kind === "move") {
    setDirty();
  }
  drag = null;
}

canvas.addEventListener("pointerdown", handleDown);
canvas.addEventListener("pointermove", handleMove);
canvas.addEventListener("pointerup", handleUp);
canvas.addEventListener("pointercancel", handleUp);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

// --- tools / palette / toolbar ---
document.querySelectorAll<HTMLButtonElement>(".tool").forEach((b) => {
  b.onclick = () => {
    state.tool = b.dataset.tool as EditState["tool"];
    state.selected = null;
    render();
  };
});

const propKind = $<HTMLSelectElement>("#prop-kind")!;
propKind.innerHTML = PROP_KINDS.map((k) => `<option value="${k}" ${k === state.propKind ? "selected" : ""}>${k}</option>`).join("");
propKind.onchange = () => { state.propKind = propKind.value; render(); };

const hotspotKind = $<HTMLSelectElement>("#hotspot-kind")!;
hotspotKind.onchange = () => { state.hotspotKind = hotspotKind.value as EditState["hotspotKind"]; render(); };

const sceneSelect = $<HTMLSelectElement>("#scene-select")!;
sceneSelect.onchange = () => { const id = sceneSelect.value; if (id !== state.scene.id && !state.dirty) void load(id); else if (state.dirty) alert("Save or discard unsaved changes first"); };

$<HTMLButtonElement>("#save")!.onclick = () => void save();
$<HTMLButtonElement>("#new-scene")!.onclick = () => {
  const id = prompt("New scene id (lowercase, dashes):", "my-scene")?.trim().toLowerCase();
  if (!id) return;
  const name = prompt("Scene name:", id.replace(/-/g, " ")) ?? id;
  void (async () => {
    try {
      const layout = await api.create(id, name);
      await refreshLists();
      await load(id);
    } catch (e: unknown) { alert(e instanceof Error ? e.message : String(e)); }
  })();
};

// keyboard: delete / arrows / Esc
window.addEventListener("keydown", (e) => {
  const t = e.target;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
  if (e.key === "Escape") {
    if (state.preview) { setPreview(false); return; }
    if (state.selected) { select(null); return; }
    state.tool = "select"; render();
    return;
  }
  if (typing) return;
  if (e.key.toLowerCase() === "s" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); return; }
  if (e.key.toLowerCase() === "p") { setPreview(!state.preview); return; }
  if (state.preview) return; // preview owns the keyboard while walking
  if (e.key === "Delete" || e.key === "Backspace") { deleteSelected(); return; }
  if (e.key.startsWith("Arrow") && state.selected) {
    const sel = state.selected;
    const step = e.shiftKey ? 10 : 2;
    const d = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    const scene = state.scene;
    const move = (p: { x: number; y: number }) => { p.x += d[0]; p.y += d[1]; };
    if (sel.kind === "prop") { const p = scene.props.find((x) => x.id === sel.id); if (p) move(p); }
    else if (sel.kind === "hotspot") { const h = scene.hotspots.find((x) => x.id === sel.id); if (h) move(h); }
    else if (sel.kind === "exit") { const x = scene.exits.find((y) => y.id === sel.id); if (x) { x.x += d[0]; x.y += d[1]; } }
    else if (sel.kind === "spawn" && scene.spawn) move(scene.spawn);
    else if (sel.kind === "dm" && scene.dm) move(scene.dm);
    else if (sel.kind === "wall") { const w = scene.walls[sel.index]; if (w) { w.x += d[0]; w.y += d[1]; } }
    setDirty();
  }
});

window.addEventListener("resize", () => render());

// --- preview mode ---

/** Mirrors the game engine (src/web/sceneEngine.ts) so previewing matches the game. */
const PREVIEW_RADIUS = 12; // PLAYER_RADIUS
const PREVIEW_SPEED = 221; // MOVE_SPEED, world px per second
const PREVIEW_RECT_KINDS = new Set(["rect", "bar", "shelf", "stall", "fireplace", "crate"]);

type PreviewSolid =
  | { type: "rect"; x: number; y: number; w: number; h: number }
  | { type: "circle"; x: number; y: number; r: number };

function previewSolids(scene: SceneLayout): PreviewSolid[] {
  const solids: PreviewSolid[] = scene.walls.map((w) => ({ type: "rect", x: w.x, y: w.y, w: w.w, h: w.h }));
  for (const p of scene.props) {
    if (p.solid === false) continue;
    if (PREVIEW_RECT_KINDS.has(p.kind)) {
      const w = p.w ?? 40;
      const h = p.h ?? 40;
      solids.push({ type: "rect", x: p.x - w / 2, y: p.y - h / 2, w, h });
    } else {
      solids.push({ type: "circle", x: p.x, y: p.y, r: p.r ?? 20 });
    }
  }
  return solids;
}

function previewBlocked(x: number, y: number, solids: PreviewSolid[], scene: SceneLayout): boolean {
  const r = PREVIEW_RADIUS;
  if (x < r || y < r || x > scene.size.width - r || y > scene.size.height - r) return true;
  for (const s of solids) {
    if (s.type === "rect") {
      if (x > s.x - r && x < s.x + s.w + r && y > s.y - r && y < s.y + s.h + r) return true;
    } else if (Math.hypot(x - s.x, y - s.y) < s.r + r) return true;
  }
  return false;
}

let previewLoop: number | null = null;
let player = { x: 0, y: 0 };
const keys = new Set<string>();

function onPreviewKeyDown(e: KeyboardEvent) { keys.add(e.key.toLowerCase()); }
function onPreviewKeyUp(e: KeyboardEvent) { keys.delete(e.key.toLowerCase()); }

function startPreview() {
  const scene = state.scene;
  player = { x: scene.spawn!.x, y: scene.spawn!.y };
  keys.clear();
  window.addEventListener("keydown", onPreviewKeyDown);
  window.addEventListener("keyup", onPreviewKeyUp);
  const solids = previewSolids(scene);
  let last = performance.now();
  const step = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const dx = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0);
    const dy = (keys.has("s") || keys.has("arrowdown") ? 1 : 0) - (keys.has("w") || keys.has("arrowup") ? 1 : 0);
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy);
      const mx = (dx / len) * PREVIEW_SPEED * dt;
      const my = (dy / len) * PREVIEW_SPEED * dt;
      // axis-separated so the player slides along walls instead of sticking
      if (!previewBlocked(player.x + mx, player.y, solids, scene)) player.x += mx;
      if (!previewBlocked(player.x, player.y + my, solids, scene)) player.y += my;
    }
    drawEditorScene(view, state, now);
    // player marker
    const ctx = view.ctx;
    ctx.save();
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.translate(view.offX, view.offY);
    ctx.scale(view.scale, view.scale);
    ctx.fillStyle = "#f4e4a8";
    ctx.beginPath();
    ctx.arc(player.x, player.y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    previewLoop = requestAnimationFrame(step);
  };
  previewLoop = requestAnimationFrame(step);
}

function stopPreview() {
  if (previewLoop != null) cancelAnimationFrame(previewLoop);
  previewLoop = null;
  window.removeEventListener("keydown", onPreviewKeyDown);
  window.removeEventListener("keyup", onPreviewKeyUp);
  keys.clear();
}

const previewBtn = $<HTMLButtonElement>("#preview")!;

/** The single entry point for preview — the button and the `p` key both go through here. */
function setPreview(on: boolean) {
  if (state.preview === on) return;
  if (on && !state.scene.spawn) {
    statusErrors.textContent = "⚠ Preview needs a spawn point";
    statusErrors.className = "errors";
    return;
  }
  state.preview = on;
  previewBtn.textContent = on ? "■ Stop" : "▶ Preview";
  if (on) startPreview(); else stopPreview();
  render();
}

previewBtn.onclick = () => setPreview(!state.preview);

// --- boot ---
void (async () => {
  const scenes = await api.list();
  if (!scenes.length) { statusMsg.textContent = "No scenes found"; return; }
  const target = scenes.find((s) => s.id === "twisted-tea-kettle") ?? scenes[0]!;
  await load(target.id);
  const sel = $<HTMLSelectElement>("#scene-select")!;
  sel.value = target.id;
})();
