export type SpritePosition = {
  userId: string;
  x: number;
  y: number;
  /** Location (playfield) the sprite is standing in */
  scene: string;
  updatedAt: number;
};

const positions = new Map<string, Map<string, SpritePosition>>();
const WINDOW_MS = 5_000;

export function setSpritePosition(
  sessionId: string,
  userId: string,
  x: number,
  y: number,
  scene = "default",
): SpritePosition {
  if (!positions.has(sessionId)) positions.set(sessionId, new Map());
  const sessionMap = positions.get(sessionId)!;
  const entry: SpritePosition = { userId, x, y, scene, updatedAt: Date.now() };
  sessionMap.set(userId, entry);
  return entry;
}

/**
 * Sprites in a session. When `scene` is given only sprites standing in that
 * location are returned; otherwise every live sprite is returned.
 */
export function getSpritePositions(sessionId: string, scene?: string): SpritePosition[] {
  const sessionMap = positions.get(sessionId);
  if (!sessionMap) return [];
  const cutoff = Date.now() - WINDOW_MS;
  const out: SpritePosition[] = [];
  for (const entry of sessionMap.values()) {
    if (entry.updatedAt < cutoff) {
      sessionMap.delete(entry.userId);
      continue;
    }
    if (scene !== undefined && entry.scene !== scene) continue;
    out.push(entry);
  }
  return out;
}

export function clearSpritePosition(sessionId: string, userId: string): void {
  positions.get(sessionId)?.delete(userId);
}
export function clearUserSprites(userId: string) {
  for (const map of positions.values()) map.delete(userId);
}
