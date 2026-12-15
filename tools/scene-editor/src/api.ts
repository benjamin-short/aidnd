import type { SceneLayout, SceneSummary, NpcOption, ClueOption, MonsterOption, ScenesApi } from "./types";

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error ?? `Request failed (${res.status})`) as Error & { errors?: string[] };
    if (Array.isArray(body?.errors)) err.errors = body.errors;
    throw err;
  }
  return body as T;
}

export const api: ScenesApi = {
  async list() {
    const { scenes } = await request<{ scenes: SceneSummary[] }>("/api/scenes");
    return scenes;
  },
  async get(id) {
    const { layout } = await request<{ layout: SceneLayout }>(`/api/scenes/${encodeURIComponent(id)}`);
    return layout;
  },
  async save(layout) {
    const { layout: saved } = await request<{ layout: SceneLayout }>(`/api/scenes/${encodeURIComponent(layout.id)}`, {
      method: "PUT",
      body: JSON.stringify(layout),
    });
    return saved;
  },
  async create(id, name) {
    const { layout } = await request<{ layout: SceneLayout }>("/api/scenes", {
      method: "POST",
      body: JSON.stringify({ id, name }),
    });
    return layout;
  },
  async npcs() {
    const { npcs } = await request<{ npcs: NpcOption[] }>("/api/npcs");
    return npcs;
  },
  async clues() {
    const { clues } = await request<{ clues: ClueOption[] }>("/api/clues");
    return clues;
  },
  async monsters() {
    const { monsters } = await request<{ monsters: MonsterOption[] }>("/api/monsters");
    return monsters;
  },
};

/** Scenes that exist in the world maps (for the exit dropdown). */
export async function mapScenes(): Promise<string[]> {
  const { scenes } = await request<{ scenes: string[] }>("/api/scenes/targets");
  return scenes;
}
