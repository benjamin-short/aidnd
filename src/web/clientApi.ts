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
};

export type SessionPayload = {
  id: string;
  character: Character;
  messages: UiMessage[];
  model?: string;
  error?: string;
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

export function startSession() {
  return request<SessionPayload>("/api/session/start", { method: "POST" });
}

export function sendMessage(sessionId: string, content: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/message`, {
    method: "POST",
    body: JSON.stringify({ content }),
  });
}

export function rollDice(sides = 20, numDice = 1, modifier = 0) {
  return request<{ total: number; rolls: number[]; modifier: number }>(
    "/api/roll",
    {
      method: "POST",
      body: JSON.stringify({ sides, numDice, modifier }),
    },
  );
}
