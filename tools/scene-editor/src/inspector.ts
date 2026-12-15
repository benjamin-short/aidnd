import type { SceneLayout } from "./types";
import { PROP_KINDS, FLOOR_COLORS, FLOOR_PATTERNS, type EditState } from "./state";
import { esc } from "./dom";

function field(label: string, html: string): string {
  return `<div class="field-row"><label>${esc(label)}</label>${html}</div>`;
}

function num(id: string, value: number, step = 2): string {
  return `<input class="num-input" type="number" id="${id}" value="${value}" step="${step}" />`;
}

export function renderInspector(state: EditState, host: HTMLElement, targets: string[]) {
  const s = state.scene;
  const sel = state.selected;
  const lines: string[] = [];

  lines.push(`<p class="eyebrow">Scene</p>`);
  lines.push(field("Name", `<input class="text-input" type="text" id="f-name" value="${esc(s.name)}" />`));
  lines.push(`<div class="row-2">` + field("Width", num("f-w", s.size.width)) + field("Height", num("f-h", s.size.height)) + `</div>`);
  lines.push(`<div class="row-2">` + field("Viewport W", num("f-vw", s.viewport?.width ?? 960)) + field("Viewport H", num("f-vh", s.viewport?.height ?? 624)) + `</div>`);

  lines.push(`<p class="eyebrow" style="margin-top:0.8rem">Floor</p>`);
  lines.push(`<div class="color-input"><input id="f-floor-color" type="color" value="${s.floor.color ?? "#2a2f28"}" /><span class="hint">${esc(s.floor.color ?? "#2a2f28")}</span></div>`);
  lines.push(field("Pattern", `<select class="select" id="f-floor-pattern">${FLOOR_PATTERNS.map(p => `<option value="${p}" ${s.floor.pattern === p ? "selected" : ""}>${p}</option>`).join("")}</select>`));

  lines.push(`<p class="eyebrow" style="margin-top:0.8rem">Selection</p>`);
  if (!sel) {
    lines.push(`<p class="hint">Nothing selected. Pick a tool, then click or drag on the map.</p>`);
  } else if (sel.kind === "prop") {
    const p = s.props.find((x) => x.id === sel.id);
    if (p) {
      lines.push(`<h3 class="h3">${esc(p.kind)}</h3>`);
      lines.push(field("Label", `<input class="text-input" type="text" id="p-label" value="${esc(p.label ?? "")}" />`));
      if (p.r != null) lines.push(`<div class="row-2">` + field("Radius", num("p-r", p.r)) + field("", "") + `</div>`);
      else lines.push(`<div class="row-2">` + field("Width", num("p-w", p.w ?? 40)) + field("Height", num("p-h", p.h ?? 40)) + `</div>`);
      lines.push(`<div class="row-2">` + field("X", num("p-x", p.x)) + field("Y", num("p-y", p.y)) + `</div>`);
      lines.push(field("Color", `<div class="color-input"><input id="p-color" type="color" value="${p.color ?? "#4a3a2a"}" /><span class="hint">${esc(p.color ?? "")}</span></div>`));
      lines.push(field("", `<label class="hint" style="display:flex;gap:0.4rem;align-items:center;text-transform:none;letter-spacing:0;font-size:0.5rem"><input type="checkbox" id="p-solid" ${p.solid !== false ? "checked" : ""}/> Blocks movement</label>`));
      lines.push(`<button class="btn red wide" id="del-sel">Delete prop</button>`);
    }
  } else if (sel.kind === "hotspot") {
    const h = s.hotspots.find((x) => x.id === sel.id);
    if (h) {
      lines.push(`<h3 class="h3">${esc(h.kind)} hotspot</h3>`);
      lines.push(field("Label", `<input class="text-input" type="text" id="h-label" value="${esc(h.label)}" />`));
      lines.push(field("Prompt", `<input class="text-input" type="text" id="h-prompt" value="${esc(h.prompt ?? "")}" />`));
      lines.push(field("Radius", num("h-radius", h.radius ?? 56)));
      lines.push(`<div class="row-2">` + field("X", num("h-x", h.x)) + field("Y", num("h-y", h.y)) + `</div>`);
      if (h.kind === "npc") {
        lines.push(field("NPC", `<select class="select" id="h-ref">${state.npcs.map(n => `<option value="${esc(n.id)}" ${h.refId === n.id ? "selected" : ""}>${esc(n.name)} (${esc(n.id)})</option>`).join("")}</select>`));
      } else if (h.kind === "clue") {
        lines.push(field("Clue", `<select class="select" id="h-ref">${state.clues.map(c => `<option value="${esc(c.id)}" ${h.refId === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`));
      } else if (h.kind === "monster") {
        lines.push(field("Monster", `<select class="select" id="h-ref">${state.monsters.map(m => `<option value="${esc(m.id)}" ${h.refId === m.id ? "selected" : ""}>${esc(m.name)} (HP ${m.hp ?? "?"} · AC ${m.ac ?? "?"})</option>`).join("")}</select>`));
      }
      lines.push(`<button class="btn red wide" id="del-sel">Delete hotspot</button>`);
    }
  } else if (sel.kind === "exit") {
    const e = s.exits.find((x) => x.id === sel.id);
    if (e) {
      lines.push(`<h3 class="h3">Exit</h3>`);
      lines.push(field("Label", `<input class="text-input" type="text" id="e-label" value="${esc(e.label)}" />`));
      lines.push(field("Target scene", `<select class="select" id="e-to">${targets.map(t => `<option value="${esc(t)}" ${e.to === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`));
      lines.push(`<div class="row-2">` + field("X", num("e-x", e.x)) + field("Y", num("e-y", e.y)) + `</div>`);
      lines.push(`<div class="row-2">` + field("Width", num("e-w", e.w)) + field("Height", num("e-h", e.h)) + `</div>`);
      lines.push(`<button class="btn red wide" id="del-sel">Delete exit</button>`);
    }
  } else if (sel.kind === "wall") {
    const w = s.walls[sel.index];
    if (w) {
      lines.push(`<h3 class="h3">Wall</h3>`);
      lines.push(`<div class="row-2">` + field("X", num("w-x", w.x)) + field("Y", num("w-y", w.y)) + `</div>`);
      lines.push(`<div class="row-2">` + field("Width", num("w-w", w.w)) + field("Height", num("w-h", w.h)) + `</div>`);
      lines.push(field("Color", `<div class="color-input"><input id="w-color" type="color" value="${w.color ?? "#2a2f28"}" /><span class="hint">${esc(w.color ?? "")}</span></div>`));
      lines.push(`<button class="btn red wide" id="del-sel">Delete wall</button>`);
    }
  } else if (sel.kind === "spawn" && s.spawn) {
    lines.push(`<h3 class="h3">Spawn</h3>`);
    lines.push(`<div class="row-2">` + field("X", num("s-x", s.spawn.x)) + field("Y", num("s-y", s.spawn.y)) + `</div>`);
    lines.push(`<p class="hint">Drag the marker on the map, or type a position.</p>`);
  } else if (sel.kind === "dm" && s.dm) {
    lines.push(`<h3 class="h3">Winx</h3>`);
    lines.push(`<div class="row-2">` + field("X", num("d-x", s.dm.x)) + field("Y", num("d-y", s.dm.y)) + `</div>`);
    lines.push(`<p class="hint">Drag the marker on the map, or type a position. Winx is the narrator.</p>`);
  }

  host.innerHTML = lines.join("");
  return host;
}
