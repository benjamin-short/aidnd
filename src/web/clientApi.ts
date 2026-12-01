export type AbilityScores = {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
};

export type Character = {
  name: string;
  race: string;
  charClass: string;
  stats: AbilityScores;
  skills: Record<string, number>;
  inventory: string[];
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
};

export type UiMessage = {
  role: "user" | "assistant";
  content: string;
  chip?: string;
};

export type SessionPayload = {
  id: string;
  createdAt?: number;
  updatedAt?: number;
  character: Character;
  messages: UiMessage[];
  model?: string;
  resumed?: boolean;
  flags?: string[];
  error?: string;
};

export type SessionSummary = {
  id: string;
  createdAt: number;
  updatedAt: number;
  name: string;
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export function getHealth() {
  return request<{
    ok: boolean;
    model: string;
    baseUrl: string;
    hasApiKey: boolean;
  }>("/api/health");
}

export function startSession(resume?: string) {
  return request<SessionPayload>("/api/session/start", {
    method: "POST",
    body: JSON.stringify(resume ? { resume } : {}),
  });
}

export function loadCurrentSession() {
  return request<SessionPayload>("/api/session/current");
}

export function listSessions() {
  return request<{ sessions: SessionSummary[]; currentId: string | null }>(
    "/api/sessions",
  );
}

export function sendMessage(sessionId: string, content: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/message`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

export type ActionKind = "attack" | "check" | "damage" | "heal";

export function performAction(
  sessionId: string,
  kind: ActionKind,
  opts: { skill?: string; dc?: number; amount?: number; userText?: string } = {},
) {
  return request<SessionPayload>(`/api/session/${sessionId}/action`, {
    method: "POST",
    body: JSON.stringify({ kind, ...opts }),
  });
}
