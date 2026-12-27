import type { Appearance } from "../server/appearance";
export type AdventureTheme = {
  className: string;
  icon: string;
  atmosphere: string;
};

export type AdventureDifficulty = {
  id: "friendly" | "neutral" | "hostile";
  dmName: string;
  label: string;
  tagline: string;
  level: number;
  snark: string;
};

export type Adventure = {
  id: "murder" | "fog" | "power";
  title: string;
  tagline: string;
  world: string;
  scene: string;
  theme: AdventureTheme;
  difficulties: AdventureDifficulty[];
};

export type AbilityScores = {
  str: number;
  dex: number;
  con: number;
  int: number;
  wis: number;
  cha: number;
};

export type Character = {
  appearance?: Appearance;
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
  /** Progression */
  level?: number;
  xp?: number;
  equipped?: { weapon?: string; armor?: string; shield?: string };
  spellSlots?: Record<string, number>;
  gold?: number;
};

export type UiMessage = {
  narrationId?: string;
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

/** One action per turn, BG3-style; "end-turn" lets the monster act. */
export type PlayerCombatAction = "attack" | "move" | "skip-offline" | "second-wind" | "dash" | "disengage" | "dodge" | "end-turn" | "cast" | "oil" | "use-item";

export type Condition = { id: "prone" | "grappled" | "poisoned" | "frightened" | "paralyzed" | "burning"; rounds: number };

export type Surface = { id: string; kind: "oil" | "fire"; x: number; y: number; r: number; rounds: number };

/** Melee reach in world px — mirrors REACH_PX in src/server/combat.ts. */
export const COMBAT_REACH_PX = 60;

export type Initiative = { roll: number; mod: number; total: number };

export type PlayerCombatant = {
  race: string;
  appearance?: Appearance;
  id: string;
  userId?: string | null;
  pos?: { x: number; y: number } | null;
  dodging?: boolean;
  windUsed?: boolean;
  kind: "player";
  hp: number;
  maxHp: number;
  name: string;
  initiative: Initiative;
  conditions?: Condition[];
  concentrating?: string | null;
  /** Bonus action spent this turn (Second Wind / item use) */
  bonusUsed?: boolean;
  /** Reaction spent this round (opportunity attack) */
  reactionUsed?: boolean;
};

export type MonsterCombatant = {
  id: string;
  kind: "monster";
  refId: string;
  name: string;
  hp: number;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  /** Where it stands (world px); it moves toward you on its slot */
  pos: { x: number; y: number } | null;
  /** The encounter hotspot it came from */
  hotspotId?: string;
  alive: boolean;
  reacted?: boolean;
  initiative: Initiative;
  conditions?: Condition[];
  concentrating?: string | null;
};

export type Combatant = PlayerCombatant | MonsterCombatant;

export const isMonsterCombatant = (c: Combatant): c is MonsterCombatant => c.kind === "monster";

export type CombatEffect = {
  id: string;
  age: number;
  actor: string;
  kind: "dagger" | "sword" | "second-wind" | "dash" | "dodge" | "disengage";
  target?: { x: number; y: number } | null;
  amount?: number;
};
export type CombatState = {
  effects?: CombatEffect[];
  lastExchange?: string;
  resolving?: boolean;
  offlineTurn?: boolean;
  active: boolean;
  /** The player plus every monster in the encounter, in spawn order */
  combatants: Combatant[];
  round: number;
  /** Initiative order (combatant ids), highest first; cursor indexes the next slot */
  initiative?: { order?: string[]; cursor?: number } | null;
  /** Dodge: attacks against you have disadvantage until your next turn */
  dodging?: boolean;
  /** Disengage: movement doesn't provoke opportunity attacks this turn */
  disengaged?: boolean;
  /** Your one action for this turn is spent */
  actionUsed?: boolean;
  /** Movement budget for this turn, world px */
  movement?: { used: number; max: number };
  /** World encounter this fight came from (scene + hotspot id) */
  source?: { scene: string; hotspotId: string } | null;
  /** Oil/fire on the ground */
  surfaces?: Surface[];
  /** Bless: party-wide +1d4 to attacks and saves */
  bless?: { by: string; rounds: number } | null;
} | null;

export type User = {
  id: string;
  username: string;
  createdAt: number;
  admin?: boolean;
};

export type DiceResult = {
  sides: number;
  numDice: number;
  rolls: number[];
  modifier: number;
  total: number;
  label: string;
  timestamp: number;
};

export type NpcTalk = {
  npcId: string;
  npcName: string;
  userId: string;
  username: string;
  lines: { speaker: "player" | "npc"; text: string }[];
  startedAt: number;
  updatedAt: number;
};

export type QuestStep = { label: string; done: boolean };
export type Quest = { id: string; title: string; detail: string; status: "active" | "complete"; steps: QuestStep[] };

export type SessionPayload = {
  playerScenes?: Record<string,string>;
  id: string;
  adventure?: string;
  scene?: string | null;
  diceHistory?: DiceResult[];
  name?: string;
  ownerId?: string | null;
  difficulty?: string;
  dmName?: string;
  status?: "lobby" | "playing" | "ended";
  players?: string[];
  invited?: string[];
  /** Solo lobby (private to its owner) — hidden from the public lobby list */
  solo?: boolean;
  /** userIds that have pressed ready in the lobby */
  ready?: string[];
  createdAt?: number;
  updatedAt?: number;
  character: Character;
  characters?: Record<string, Character>;
  messages: UiMessage[];
  model?: string;
  resumed?: boolean;
  flags?: string[];
  knownClues?: string[];
  quests?: Quest[];
  /** Monster hotspots defeated this session ("scene:hotspotId") */
  slainSpots?: string[];
  npcTalks?: Record<string, NpcTalk>;
  /** The local player is currently hidden */
  hidden?: boolean;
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
  appearance?: Appearance;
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

/**
 * API origin override. Empty in the browser (same-origin, proxied by Vite in
 * dev); packaged desktop builds set VITE_API_BASE to the sidecar server, e.g.
 * http://127.0.0.1:8787, because the webview origin is not the API origin.
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/+$/, "");

function apiUrl(url: string): string {
  return url.startsWith("/api") ? API_BASE + url : url;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const authToken = getToken();
  const res = await fetch(apiUrl(url), {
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

export function getDifficulties(adventure?: string) {
  return request<{ difficulties: Difficulty[] }>(
    `/api/difficulties${adventure ? `?adventure=${encodeURIComponent(adventure)}` : ""}`,
  );
}

export function getAdventures() {
  return request<{ adventures: Adventure[] }>("/api/adventures");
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
  adventure?: string;
  name?: string;
  resume?: string;
  character?: CharacterCreateInput;
  characterId?: string;
  status?: "lobby" | "playing";
  /** Private lobby hidden from the public lobby list */
  solo?: boolean;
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

/**
 * Stream a DM reply. Calls onChunk(text) for each delta; resolves with the full payload.
 * Supports cancellation via an AbortSignal.
 */
export async function sendMessageStream(
  sessionId: string,
  content: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
): Promise<SessionPayload> {
  const authToken = getToken();
  const res = await fetch(apiUrl(`/api/session/${sessionId}/message/stream`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({ content }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let errorMessage: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    // SSE events are separated by a blank line
    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const event of events) {
      for (const line of event.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data: ")) continue;
        const raw = trimmed.slice(6);
        try {
          const parsed = JSON.parse(raw) as { type: string; text?: string; error?: string };
          if (parsed.type === "chunk" && typeof parsed.text === "string") {
            onChunk(parsed.text);
          } else if (parsed.type === "error") {
            errorMessage = parsed.error ?? "Stream error";
          }
        } catch {
          // ignore malformed event
        }
      }
    }
  }

  if (errorMessage) throw new Error(errorMessage);

  // Fetch the final session payload (the stream only carries deltas)
  return loadSession(sessionId);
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

/** Practice fight (monster id) or a world encounter (hotspotId from the scene layout). */
export function startCombat(sessionId: string, opts: { monster?: string; hotspotId?: string; playerPos?: {x:number;y:number} | null } = {}) {
  return request<SessionPayload>(`/api/session/${sessionId}/combat/start`, {
    method: "POST",
    body: JSON.stringify(opts),
  });
}

/**
 * `movementUsed` reports how far the player walked this turn (px);
 * `playerPos` is where they stand — the server gates melee on reach.
 * `targetId` picks which monster the attack swings at (required for packs).
 */
export function combatTurn(
  sessionId: string,
  action: PlayerCombatAction = "attack",
  movementUsed?: number,
  playerPos?: { x: number; y: number } | null,
  targetId?: string | null,
  path?: {x:number;y:number}[],
  spell?: string,
  slot?: number,
  item?: string,
) {
  return request<SessionPayload>(`/api/session/${sessionId}/combat/turn`, {
    method: "POST",
    body: JSON.stringify({
      action,
      ...(movementUsed != null ? { movementUsed } : {}),
      ...(playerPos ? { playerPos } : {}),
      path,
      ...(targetId ? { targetId } : {}),
      ...(spell ? { spell } : {}),
      ...(slot != null ? { slot } : {}),
      ...(item ? { item } : {}),
    }),
  });
}

export function rollDice(sessionId: string, sides: number, numDice = 1, modifier = 0) {
  return request<SessionPayload>(`/api/session/${sessionId}/roll`, {
    method: "POST",
    body: JSON.stringify({ sides, numDice, modifier }),
  });
}

export function setScene(sessionId: string, sceneId: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/scene`, {
    method: "POST",
    body: JSON.stringify({ sceneId }),
  });
}

export function restCharacter(sessionId: string, kind: "short" | "long" = "short") {
  return request<SessionPayload>(`/api/session/${sessionId}/rest`, { method: "POST", body: JSON.stringify({ kind }) });
}

export function exportCase(sessionId: string) {
  const authToken = getToken();
  return fetch(apiUrl(`/api/session/${sessionId}/export`), {
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  }).then(async (res) => {
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error ?? `Export failed (${res.status})`);
    }
    return res.blob();
  });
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
  /** Map-display footprint (fractions of the map width/height) */
  w?: number;
  h?: number;
  /** Draw this room stacked on another (e.g. a cellar under its tavern) */
  stackWith?: string;
  /** Floor level for stacked rooms (0 ground, -1 basement…) */
  level?: number;
  description: string;
  notes?: string;
  links: string[];
};

export type WorldScene = {
  id: string;
  location: string;
  name: string;
  type: string;
  description: string;
  importance: string;
  order: number;
};

export type WorldMap = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  description: string;
  hub: string | null;
  locations: WorldLocation[];
  scenes: WorldScene[];
};

export type WorldNpc = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  location: string;
  description: string;
  disposition?: string;
  passivePerception?: number;
  inventory?: string[];
  wants?: string[];
  knows: string[];
  doesNotKnow: string[];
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

/** Player-safe projections — no DM-only fields. */
export type PublicWorldLocation = {
  id: string;
  name: string;
  type: string;
  hub?: boolean;
  x: number;
  y: number;
  w?: number;
  h?: number;
  stackWith?: string;
  level?: number;
  description: string;
  notes?: string;
  links: string[];
};

export type PublicWorldMap = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  description: string;
  hub: string | null;
  locations: PublicWorldLocation[];
};

export type PublicWorldNpc = {
  id: string;
  name: string;
  type: string;
  adventure?: string;
  location: string;
  description: string;
  disposition?: string;
  /** Sense DC for sneak/steal attempts */
  passivePerception?: number;
  /** What the NPC carries — targeted by steal/trade */
  inventory?: string[];
  /** Items this NPC will accept in a trade */
  wants?: string[];
};

export type PublicWorldItem = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
};

export type PublicWorld = {
  maps: PublicWorldMap[];
  npcs: PublicWorldNpc[];
  items: PublicWorldItem[];
  rules: { name: string; content: string }[];
};

export function getWorld() {
  return request<PublicWorld>("/api/world");
}

export function getMap(mapId: string) {
  return request<{
    map: PublicWorldMap;
    hub: WorldLocation | null;
    npcs: PublicWorldNpc[];
    items: PublicWorldItem[];
  }>(`/api/world/${mapId}`);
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
  shareCode?: string;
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

/** Toggle the caller's ready state in a lobby. The adventure starts when everyone is ready. */
export function toggleReady(sessionId: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/ready`, { method: "POST", body: "{}" });
}

export function beginLobby(id: string) {
  return request<SessionPayload>(`/api/session/${id}/begin`, { method: "POST" });
}

export function joinLobbyByCode(code: string, characterId?: string, character?: CharacterCreateInput) {
  return request<SessionPayload>("/api/lobbies/join-by-code", {
    method: "POST",
    body: JSON.stringify({
      code,
      ...(characterId ? { characterId } : {}),
      ...(character ? { character } : {}),
    }),
  });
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

export type MysteryClue = {
  id: string;
  name: string;
  description: string;
  location: string;
  tags: string[];
};

export type MysteryNpc = {
  id: string;
  name: string;
  role: string;
  location: string;
  description: string;
  disposition: string;
};

export type Mystery = {
  id: string;
  title: string;
  location: string;
  status: string;
  summary: string;
  clues: MysteryClue[];
  npcs: MysteryNpc[];
  secrets: { id: string; description: string; revealToPlayer: boolean }[];
};

export type PublicMysteryClue = {
  id: string;
  name: string;
  location: string;
  found: boolean;
  description?: string;
  tags?: string[];
};

export type PublicMystery = {
  id: string;
  title: string;
  location: string;
  status: string;
  summary: string;
  clues: PublicMysteryClue[];
  npcs: MysteryNpc[];
  secrets: { id: string; description: string }[];
};

export function getMystery(id: string, sessionId?: string) {
  return request<{ mystery: PublicMystery; knownClues: string[]; playerView: string }>(
    `/api/mysteries/${id}${sessionId ? `?session=${encodeURIComponent(sessionId)}` : ""}`,
  );
}

export function discoverClue(sessionId: string, clueId: string) {
  return request<SessionPayload>(`/api/session/${sessionId}/discover`, {
    method: "POST",
    body: JSON.stringify({ clueId }),
  });
}

export type SpriteEntry = {
  look?: Pick<Character,"name"|"race"|"appearance">;
  userId: string;
  x: number;
  y: number;
  scene: string;
  updatedAt: number;
};

export function postSpritePosition(sessionId: string, x: number, y: number, scene?: string) {
  const authToken = getToken();
  return fetch(apiUrl(`/api/session/${sessionId}/sprite`), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({ x, y, ...(scene ? { scene } : {}) }),
  }).catch(() => undefined);
}

export function leavePlayfield(sessionId: string) {
  const token = getToken();
  if (!token) return;
  void fetch(apiUrl(`/api/session/${sessionId}/sprite`), {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ leave: true }),
  }).catch(() => {});
}

/** A live player's position, normalized to its room's size (0..1) for the map. */
export type PartyDot = { userId: string; name: string; scene: string; nx: number; ny: number };

export function getSprites(sessionId: string, revision: string) {
  return request<{
    cellar: string[];
    npcTalks: Record<string, NpcTalk>;
    /** Locations this player has travelled through — map fog of war */
    visited?: string[];
    /** Where every live player stands, normalized per room */
    party?: PartyDot[];
    /** The local player is currently hidden */
    hidden?: boolean;
    sprites: SpriteEntry[];
    scene: string | null;
    combat: CombatState;
    slainSpots: string[];
    quests?: Quest[];
    character?: Character;
    revision: string;
    messages?: UiMessage[];
    liveText: string;
  }>(`/api/session/${sessionId}/sprite?revision=${encodeURIComponent(revision)}`);
}

// --- scene layouts (walkable playfields) ---
export type SceneWall = { x: number; y: number; w: number; h: number; color?: string };

export type ScenePropKind =
  | "rect"
  | "circle"
  | "ellipse"
  | "table"
  | "rug"
  | "fireplace"
  | "bar"
  | "shelf"
  | "crate"
  | "barrel"
  | "stall"
  | "tree"
  | "fountain"
  | "lamp"
  | "crate-stack"
  | "ledge";

export type SceneProp = {
  id: string;
  kind: ScenePropKind;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  color?: string;
  solid?: boolean;
  /** Height in world px — tall enough to climb */
  height?: number;
  label?: string;
};

export type SceneHotspot = {
  id: string;
  kind: "npc" | "clue" | "sign" | "monster";
  refId?: string;
  /** -1 left · 0 front · 1 right · 2 back */
  facing?: -1 | 0 | 1 | 2;
  x: number;
  y: number;
  radius?: number;
  label: string;
  prompt?: string;
};

export type SceneExit = {
  id: string;
  to: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
};

export type SceneLayout = {
  id: string;
  name: string;
  size: { width: number; height: number };
  viewport?: { width: number; height: number };
  spawn?: { x: number; y: number };
  dm?: { x: number; y: number };
  /** Ambient brightness 0 (pitch dark) … 1 (full daylight); default 1 */
  light?: number;
  floor: { color?: string; pattern?: "planks" | "stones" | "tiles" | "grass" | "sand" | "none" };
  walls: SceneWall[];
  props: SceneProp[];
  hotspots: SceneHotspot[];
  exits: SceneExit[];
};

export function getSceneLayouts() {
  return request<{ layouts: Record<string, SceneLayout> }>("/api/scenes/layouts");
}

export function getSceneLayout(locationId: string) {
  return request<{ layout: SceneLayout }>(`/api/scenes/${encodeURIComponent(locationId)}/layout`);
}

/** Talk to an NPC in-character. Returns the NPC's dialogue line. */
export function talkToNpc(npcId: string, message: string, sessionId?: string, characterName?: string) {
  return request<{ reply: string; npcId: string; npcName: string }>(`/api/npcs/${encodeURIComponent(npcId)}/talk`, {
    method: "POST",
    body: JSON.stringify({ message, sessionId, characterName }),
  });
}

// --- admin / map builder ---
export function getAdminWorld() {
  return request<WorldData>("/api/admin/world");
}

export function createAdminMap(body: { id?: string; name?: string; type?: string; adventure?: string; description?: string }) {
  return request<{ ok: true; map: WorldMap }>("/api/admin/maps", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteAdminMap(mapId: string) {
  return request<{ ok: true }>(`/api/admin/maps/${encodeURIComponent(mapId)}`, { method: "DELETE" });
}

export function saveAdminMap(mapId: string, map: WorldMap) {
  return request<{ ok: true; map: WorldMap }>(`/api/admin/maps/${encodeURIComponent(mapId)}`, {
    method: "PUT",
    body: JSON.stringify(map),
  });
}

export function createAdminNpc(npc: Omit<WorldNpc, "id"> & { id?: string }) {
  return request<{ ok: true; npc: WorldNpc }>("/api/admin/npcs", {
    method: "POST",
    body: JSON.stringify(npc),
  });
}

export function saveAdminNpc(npcId: string, npc: WorldNpc) {
  return request<{ ok: true; npc: WorldNpc }>(`/api/admin/npcs/${encodeURIComponent(npcId)}`, {
    method: "PUT",
    body: JSON.stringify(npc),
  });
}

export function deleteAdminNpc(npcId: string) {
  return request<{ ok: true }>(`/api/admin/npcs/${encodeURIComponent(npcId)}`, { method: "DELETE" });
}

export function saveLook(sessionId:string, look:Appearance) {
  return request<{ok:boolean}>(`/api/session/${sessionId}/appearance`,{method:"POST",body:JSON.stringify(look)});
}

export function explore(sessionId: string, id: string, pos?: { x: number; y: number } | null) {
  return request<SessionPayload>(`/api/session/${sessionId}/explore`, {
    method: "POST",
    body: JSON.stringify({ id, pos }),
  });
}

/** The speaker closed the NPC dialog — end the shared conversation. */
export function endNpcTalk(sessionId: string, npcId: string) {
  return request<{ npcTalks: Record<string, NpcTalk> }>(`/api/session/${sessionId}/talk-end`, {
    method: "POST",
    body: JSON.stringify({ npcId }),
  });
}

/** Trade with or pickpocket an NPC. */
export function npcAction(sessionId: string, npcId: string, action: "trade" | "steal", item?: string, mode?: "barter" | "buy" | "sell") {
  return request<SessionPayload>(`/api/session/${sessionId}/npc-action`, {
    method: "POST",
    body: JSON.stringify({ npcId, action, item, mode }),
  });
}

/** Toggle hiding. While hidden, NPCs' view cones roll perception on entry. */
export function setHidden(sessionId: string, hide: boolean) {
  return request<SessionPayload>(`/api/session/${sessionId}/hide`, {
    method: "POST",
    body: JSON.stringify({ hide }),
  });
}

/** The player entered an NPC's view cone while hidden — the server rolls it. */
export function npcPerception(sessionId: string, npcId: string) {
  return request<{ ok: true }>(`/api/session/${sessionId}/perception`, {
    method: "POST",
    body: JSON.stringify({ npcId }),
  });
}

// --- admin scene playfields ---
export function getAdminScene(sceneId: string) {
  return request<{ layout: Record<string, unknown> | null }>(`/api/admin/scenes/${encodeURIComponent(sceneId)}`);
}

export function saveAdminScene(sceneId: string, layout: SceneLayout) {
  return request<{ ok: true; layout: SceneLayout }>(`/api/admin/scenes/${encodeURIComponent(sceneId)}`, {
    method: "PUT",
    body: JSON.stringify(layout),
  });
}

export function deleteAdminScene(sceneId: string) {
  return request<{ ok: true }>(`/api/admin/scenes/${encodeURIComponent(sceneId)}`, { method: "DELETE" });
}

// --- custom sprites & routing ---
export type SpriteFrameKey = "idle" | "walkA" | "walkB" | "sideIdle" | "sideA" | "sideB" | "flex";

export type CustomSprite = {
  id: string;
  name: string;
  adventure?: string;
  width: number;
  height: number;
  playable: boolean;
  fps: number;
  frames: Partial<Record<SpriteFrameKey, string>>;
  updatedAt?: number;
};

export type SpriteRoutes = {
  npcs: Record<string, string>;
  monsters: Record<string, string>;
  races: Record<string, string>;
};

export type SpriteTargets = {
  npcs: { id: string; name: string; location?: string; adventure?: string }[];
  monsters: { id: string; name: string }[];
  races: string[];
};

export function getSpriteCatalog() {
  return request<{ sprites: CustomSprite[]; routes: SpriteRoutes }>("/api/sprites/catalog");
}

export function getAdminSprites() {
  return request<{ sprites: CustomSprite[]; routes: SpriteRoutes; targets: SpriteTargets }>("/api/admin/sprites");
}

export function createAdminSprite(sprite: Partial<CustomSprite> & { name: string }) {
  return request<{ ok: true; sprite: CustomSprite }>("/api/admin/sprites", {
    method: "POST",
    body: JSON.stringify(sprite),
  });
}

export function saveAdminSprite(spriteId: string, sprite: CustomSprite) {
  return request<{ ok: true; sprite: CustomSprite }>(`/api/admin/sprites/${encodeURIComponent(spriteId)}`, {
    method: "PUT",
    body: JSON.stringify(sprite),
  });
}

export function deleteAdminSprite(spriteId: string) {
  return request<{ ok: true }>(`/api/admin/sprites/${encodeURIComponent(spriteId)}`, { method: "DELETE" });
}

export function saveAdminSpriteRoutes(routes: SpriteRoutes) {
  return request<{ ok: true; routes: SpriteRoutes }>("/api/admin/sprites/routes", {
    method: "PUT",
    body: JSON.stringify(routes),
  });
}

// --- admin libraries & placement ---
export type MonsterRow = {
  id: string;
  name: string;
  hp: number;
  ac: number;
  attackBonus: number;
  damageDice: [number, number];
  dexMod: number;
  xp: number;
  damageType: string;
  notes: string;
};

export type ClueRow = {
  id: string;
  name: string;
  description: string;
  location: string;
  tags: string[];
  mysteryId: string;
  mysteryTitle: string;
};

export function getAdminMonsters() {
  return request<{ monsters: MonsterRow[] }>("/api/admin/monsters");
}

export function createAdminMonster(monster: Partial<MonsterRow> & { name: string }) {
  return request<{ ok: true; monster: MonsterRow }>("/api/admin/monsters", {
    method: "POST",
    body: JSON.stringify(monster),
  });
}

export function saveAdminMonster(id: string, monster: MonsterRow) {
  return request<{ ok: true; monster: MonsterRow }>(`/api/admin/monsters/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(monster),
  });
}

export function deleteAdminMonster(id: string) {
  return request<{ ok: true }>(`/api/admin/monsters/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function getAdminClues() {
  return request<{ clues: ClueRow[]; mysteries: { id: string; title: string }[] }>("/api/admin/clues");
}

export function createAdminClue(clue: Partial<ClueRow> & { mysteryId: string; name: string }) {
  return request<{ ok: true; clue: ClueRow }>("/api/admin/clues", {
    method: "POST",
    body: JSON.stringify(clue),
  });
}

export function saveAdminClue(id: string, clue: ClueRow) {
  return request<{ ok: true; clue: ClueRow }>(`/api/admin/clues/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(clue),
  });
}

export function deleteAdminClue(id: string, mysteryId: string) {
  return request<{ ok: true }>(
    `/api/admin/clues/${encodeURIComponent(id)}?mystery=${encodeURIComponent(mysteryId)}`,
    { method: "DELETE" },
  );
}

export function placeAdminHotspot(input: {
  roomId: string;
  kind: "npc" | "monster" | "clue" | "sign";
  refId?: string;
  label?: string;
  prompt?: string;
  x?: number;
  y?: number;
}) {
  return request<{ ok: true; layout: SceneLayout; hotspot: SceneHotspot }>("/api/admin/placement", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function removeAdminHotspot(roomId: string, hotspotId: string) {
  return request<{ ok: true; layout: SceneLayout }>(
    `/api/admin/placement?room=${encodeURIComponent(roomId)}&hotspot=${encodeURIComponent(hotspotId)}`,
    { method: "DELETE" },
  );
}

/** Equip / unequip a weapon, armor or shield (by item name from inventory). */
export function equipItem(sessionId: string, slot: "weapon" | "armor" | "shield", item: string | null) {
  return request<SessionPayload>(`/api/session/${sessionId}/equip`, {
    method: "POST",
    body: JSON.stringify({ slot, item }),
  });
}

// --- catalogs (static data, fetched once) ---
export type ItemDef = {
  id: string;
  name: string;
  type: "weapon" | "armor" | "shield" | "consumable" | "trinket" | "gear";
  price: number;
  damageDice?: [number, number];
  acBase?: number;
  dexCap?: number;
  acBonus?: number;
  damageType?: string;
  rangeFt?: number;
  heal?: [number, number, number];
};
export type SpellDef = {
  id: string;
  name: string;
  level: number;
  school: string;
  kind: "attack" | "save" | "auto";
  save?: string;
  rangeFt: number;
  damage?: { dice: [number, number]; perSlotAbove?: number; type: string };
  heal?: { dice: [number, number]; perSlotAbove?: number };
  condition?: { id: string; rounds: number };
  concentration?: boolean;
  description: string;
  classes: string[];
};

let itemsCache: ItemDef[] | null = null;
export async function getItems(): Promise<ItemDef[]> {
  if (!itemsCache) itemsCache = (await request<{ items: ItemDef[] }>("/api/items")).items;
  return itemsCache;
}

const spellCache = new Map<string, SpellDef[]>();
export async function getSpells(cls: string): Promise<SpellDef[]> {
  const key = cls.toLowerCase();
  const hit = spellCache.get(key);
  if (hit) return hit;
  const { spells } = await request<{ spells: SpellDef[] }>(`/api/spells?class=${encodeURIComponent(key)}`);
  spellCache.set(key, spells);
  return spells;
}
