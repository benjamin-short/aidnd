import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";

export type User = {
  id: string;
  username: string;
  createdAt: number;
  /** Salted scrypt hash — never return this to clients */
  passwordHash: string;
  salt: string;
  /** Admins can build maps, scenes, and the NPC library */
  admin?: boolean;
};

/** token hash -> { userId, expires }. Persisted so dev restarts don't log everyone out. */
type StoredSession = { userId: string; expires: number };
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sessions = new Map<string, StoredSession>();
let sessionsLoaded: Promise<void> | null = null;

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function sessionsFile(): string {
  // No ".json" suffix: findUserByUsername only reads *.json files in this dir.
  return path.join(config.dataDir, "users", ".sessions");
}

function loadSessions(): Promise<void> {
  sessionsLoaded ??= (async () => {
    try {
      const raw = JSON.parse(await fs.readFile(sessionsFile(), "utf8")) as Record<string, StoredSession>;
      const now = Date.now();
      for (const [h, v] of Object.entries(raw)) {
        if (v && typeof v.userId === "string" && v.expires > now) sessions.set(h, v);
      }
    } catch {
      // no file yet / unreadable: start empty
    }
  })();
  return sessionsLoaded;
}

async function saveSessions(): Promise<void> {
  try {
    await ensureUsersDir();
    await fs.writeFile(sessionsFile(), JSON.stringify(Object.fromEntries(sessions)), { encoding: "utf8", mode: 0o600 });
  } catch (err) {
    console.warn("could not persist sessions:", err instanceof Error ? err.message : err);
  }
}

async function issueToken(userId: string): Promise<string> {
  await loadSessions();
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(hashToken(token), { userId, expires: Date.now() + SESSION_TTL_MS });
  await saveSessions();
  return token;
}

function usersDir(): string {
  return path.join(config.dataDir, "users");
}

async function ensureUsersDir(): Promise<string> {
  const dir = usersDir();
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

async function readUserFile(id: string): Promise<User | null> {
  const dir = await ensureUsersDir();
  try {
    const raw = await fs.readFile(path.join(dir, `${id}.json`), "utf8");
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

async function writeUserFile(user: User): Promise<void> {
  const dir = await ensureUsersDir();
  await fs.writeFile(path.join(dir, `${user.id}.json`), JSON.stringify(user, null, 2), "utf8");
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

export function publicUser(user: User) {
  return { id: user.id, username: user.username, createdAt: user.createdAt, admin: Boolean(user.admin) };
}

/** Persist admin rights for usernames listed in ADMIN_USERS (idempotent). */
async function ensureAdminFromEnv(user: User): Promise<User> {
  if (!config.adminUsers.length) return user;
  if (config.adminUsers.includes(user.username.toLowerCase()) && !user.admin) {
    user.admin = true;
    await writeUserFile(user);
  }
  return user;
}

export async function getUserById(id: string): Promise<User | null> {
  const user = await readUserFile(id);
  if (!user) return null;
  return await ensureAdminFromEnv(user);
}

export async function findUserByUsername(username: string): Promise<User | null> {
  const dir = await ensureUsersDir();
  const entries = await fs.readdir(dir);
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const user = await readUserFile(entry.replace(/\.json$/, ""));
    if (user && user.username.toLowerCase() === username.toLowerCase()) return user;
  }
  return null;
}

export async function registerUser(username: string, password: string): Promise<{ user: User; token: string }> {
  const trimmedName = username.trim();
  if (trimmedName.length < 2) throw new Error("Username must be at least 2 characters.");
  if (password.length < 4) throw new Error("Password must be at least 4 characters.");

  const existing = await findUserByUsername(trimmedName);
  if (existing) throw new Error("Username already taken.");

  const salt = crypto.randomBytes(16).toString("hex");
  const user: User = {
    id: crypto.randomUUID(),
    username: trimmedName,
    createdAt: Date.now(),
    passwordHash: hashPassword(password, salt),
    salt,
    admin: config.adminUsers.includes(trimmedName.toLowerCase()),
  };
  await writeUserFile(user);
  const token = await issueToken(user.id);
  return { user, token };
}

export async function loginUser(username: string, password: string): Promise<{ user: User; token: string }> {
  const user = await findUserByUsername(username.trim());
  if (!user) throw new Error("Invalid username or password.");
  const candidate = hashPassword(password, user.salt);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(user.passwordHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error("Invalid username or password.");
  }
  const token = await issueToken(user.id);
  return { user, token };
}

export async function authenticateTokenAsync(token: string | undefined | null): Promise<User | null> {
  if (!token) return null;
  await loadSessions();
  const entry = sessions.get(hashToken(token));
  if (!entry) return null;
  if (entry.expires <= Date.now()) {
    sessions.delete(hashToken(token));
    return null;
  }
  const user = await readUserFile(entry.userId);
  if (!user) return null;
  return await ensureAdminFromEnv(user);
}

export function logoutToken(token: string): void {
  void loadSessions().then(() => {
    sessions.delete(hashToken(token));
    return saveSessions();
  });
}
