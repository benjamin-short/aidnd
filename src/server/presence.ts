import type { User } from "./auth.js";

export type PresenceEntry = {
  userId: string;
  username: string;
  lastSeen: number;
  sessionId: string | null;
};

const online = new Map<string, PresenceEntry>();
const WINDOW_MS = 30_000;

export function heartbeat(user: User, sessionId: string | null = null): PresenceEntry {
  const entry: PresenceEntry = {
    userId: user.id,
    username: user.username,
    lastSeen: Date.now(),
    sessionId: sessionId ?? online.get(user.id)?.sessionId ?? null,
  };
  online.set(user.id, entry);
  return entry;
}

export function setSession(userId: string, sessionId: string | null): void {
  const entry = online.get(userId);
  if (entry) {
    entry.sessionId = sessionId;
    entry.lastSeen = Date.now();
  }
}

export function getOnline(windowMs = WINDOW_MS): PresenceEntry[] {
  const cutoff = Date.now() - windowMs;
  const out: PresenceEntry[] = [];
  for (const entry of online.values()) {
    if (entry.lastSeen >= cutoff) out.push(entry);
  }
  out.sort((a, b) => a.username.localeCompare(b.username));
  return out;
}

export function isOnline(userId: string, windowMs = WINDOW_MS): boolean {
  const entry = online.get(userId);
  return Boolean(entry && entry.lastSeen >= Date.now() - windowMs);
}
