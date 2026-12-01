export type SpritePosition = {
  userId: string;
  x: number;
  y: number;
  updatedAt: number;
};

const positions = new Map<string, Map<string, SpritePosition>>();
const WINDOW_MS = 10_000;

export function setSpritePosition(sessionId: string, userId: string, x: number, y: number): SpritePosition {
  if (!positions.has(sessionId)) positions.set(sessionId, new Map());
  const sessionMap = positions.get(sessionId)!;
  const entry: SpritePosition = { userId, x, y, updatedAt: Date.now() };
  sessionMap.set(userId, entry);
  return entry;
}

export function getSpritePositions(sessionId: string): SpritePosition[] {
  const sessionMap = positions.get(sessionId);
  if (!sessionMap) return [];
  const cutoff = Date.now() - WINDOW_MS;
  const out: SpritePosition[] = [];
  for (const entry of sessionMap.values()) {
    if (entry.updatedAt >= cutoff) out.push(entry);
  }
  return out;
}

export function clearSpritePosition(sessionId: string, userId: string): void {
  positions.get(sessionId)?.delete(userId);
}
