export type AbilityScores = {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
};

export type Character = {
  id?: string;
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
  ownerId?: string | null;
  creatorName?: string;
  createdAt?: number;
  bio?: string;
};

export type UiMessage = {
  role: "user" | "assistant";
  content: string;
  chip?: string;
  userId?: string | null;
  username?: string;
};

export type Difficulty = {
  id: "friendly" | "neutral" | "hostile";
  dmName: string;
  label: string;
  tagline: string;
  level: number;
};

export type MonsterState = {
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  notes?: string;
};

export type CombatState = {
  active: boolean;
  monster: MonsterState;
  round: number;
} | null;

export type User = {
  id: string;
  username: string;
  createdAt: number;
};

export type SessionPayload = {
  id: string;
  name?: string;
  ownerId?: string | null;
  difficulty?: string;
  dmName?: string;
  status?: "lobby" | "playing" | "ended";
  players?: string[];
  invited?: string[];
  createdAt?: number;
  updatedAt?: number;
  character: Character;
  characters?: Record<string, Character>;
  messages: UiMessage[];
  model?: string;
  resumed?: boolean;
  flags?: string[];
  combat?: CombatState;
  error?: string;
};

export type SessionSummary = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  ownerId: string | null;
  difficulty: string;
};

export type CharacterCreateInput = {
  name: string;
  race?: string;
  class?: string;
  stats?: AbilityScores;
};

let token: string | null = null;

export function setToken(t: string | null) {
  token = t;
  if (t) localStorage.setItem("aidnd_token", t);
  else localStorage.removeItem("aidnd_token");
}

export function getToken(): string | null {
  if (token) return token;
  token = localStorage.getItem("aidnd_token");
  return token;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const authToken = getToken();
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

export function getHealth() {
  return request<{ ok: boolean; model: string; baseUrl: string; hasApiKey: boolean }>("/api/health");
}

export function getDifficulties() {
  return request<{ difficulties: Difficulty[] }>("/api/difficulties");
}

export function me() {
  return request<{ user: User | null }>("/api/auth/me");
}

export function register(username: string, password: string) {
  return request<{ token: string; user: User }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function login(username: string, password: string) {
  return request<{ token: string; user: User }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function logout() {
  return request<{ ok: boolean }>("/api/auth/logout", { method: "POST" });
}

export function createCharacter(input: CharacterCreateInput) {
  return request<{ character: Character }>("/api/character/create", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function listCharacters() {
  return request<{ characters: Character[] }>("/api/characters");
}

export function loadCharacter(id: string) {
  return request<{ character: Character }>(`/api/characters/${id}`);
}

export function listSessions() {
  return request<{ sessions: SessionSummary[]; currentId: string | null; user: User | null }>("/api/sessions");
}

export function startSession(opts: {
  difficulty?: string;
  name?: string;
  resume?: string;
  character?: CharacterCreateInput;
  characterId?: string;
  status?: "lobby" | "playing";
}) {
  return request<SessionPayload>("/api/session/start", {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

export function loadCurrentSession() {
  return request<SessionPayload>("/api/session/current");
}

export function loadSession(id: string) {
  return request<SessionPayload>(`/api/session/${id}`);
}

export function renameSession(id: string, name: string) {
  return request<SessionPayload>(`/api/session/${id}/rename`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function deleteSession(id: string) {
  return request<{ ok: boolean }>(`/api/session/${id}`, { method: "DELETE" });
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

export function startCombat(sessionId: string, monster = "goblin") {
  return request<SessionPayload>(`/api/session/${sessionId}/combat/start`, {
    method: "POST",
    body: JSON.stringify({ monster }),
  });
}

export function combatTurn(sessionId: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/combat/turn`, { method: "POST" });
}

export function endCombat(sessionId: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/combat/end`, { method: "POST" });
}

export type WorldLocation = {
  id: string;
  name: string;
  type: string;
  hub?: boolean;
  x: number;
  y: number;
  description: string;
  notes?: string;
  links: string[];
};

export type WorldMap = {
  id: string;
  name: string;
  type: string;
  description: string;
  hub: string | null;
  locations: WorldLocation[];
};

export type WorldNpc = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
  notes?: string;
};

export type WorldItem = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
  notes?: string;
};

export type WorldData = {
  maps: WorldMap[];
  npcs: WorldNpc[];
  items: WorldItem[];
  rules: { name: string; content: string }[];
};

export function getWorld() {
  return request<WorldData>("/api/world");
}

export function getMap(mapId: string) {
  return request<{ map: WorldMap; hub: WorldLocation | null; npcs: WorldNpc[]; items: WorldItem[] }>(`/api/world/${mapId}`);
}

export type PresenceEntry = {
  userId: string;
  username: string;
  sessionId: string | null;
  lastSeen: number;
};

export type LobbySummary = {
  id: string;
  name: string;
  difficulty: string;
  dmName: string;
  ownerId: string | null;
  players: string[];
  invited: string[];
  createdAt: number;
  characterName: string;
  isMine: boolean;
  invitedToMe: boolean;
  alreadyJoined: boolean;
};

export function heartbeat(sessionId?: string | null) {
  return request<{ ok: boolean }>("/api/presence", {
    method: "POST",
    body: JSON.stringify(sessionId ? { sessionId } : {}),
  });
}

export function getPresence() {
  return request<{ online: PresenceEntry[] }>("/api/presence");
}

export function getLobbies() {
  return request<{ lobbies: LobbySummary[] }>("/api/lobbies");
}

export function beginLobby(id: string) {
  return request<SessionPayload>(`/api/session/${id}/begin`, { method: "POST" });
}

export function joinLobby(id: string, characterId?: string, character?: CharacterCreateInput) {
  return request<SessionPayload>(`/api/session/${id}/join`, {
    method: "POST",
    body: JSON.stringify(characterId ? { characterId } : character ? { character } : {}),
  });
}

export function inviteToLobby(id: string, username: string) {
  return request<SessionPayload>(`/api/session/${id}/invite`, {
    method: "POST",
    body: JSON.stringify({ username }),
  });
}

export function endLobby(id: string) {
  return request<SessionPayload>(`/api/session/${id}/end`, { method: "POST" });
}
