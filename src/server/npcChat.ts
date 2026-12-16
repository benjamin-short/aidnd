import fs from "node:fs/promises";
import path from "node:path";
import { config } from "./config.js";
import { loadWorld } from "./world.js";
import { loadMystery } from "./mystery.js";

/**
 * Conversational NPC dialogue. Talking to an NPC is a separate, self-contained
 * LLM call (it does not touch the DM session log), so the model speaks *as*
 * the NPC while the DM keeps narrating the world. Every NPC is bounded by
 * what it knows and must not know — the same secret boundary as the world and
 * mystery projections.
 */

export type NpcIdentity = {
  id: string;
  name: string;
  type: string;
  location: string;
  description: string;
  disposition?: string;
  /** Sense DC for sneak/steal attempts */
  passivePerception: number;
  /** What the NPC carries — trade and steal targets (per-session changes shadow this) */
  inventory: string[];
  /** Items this NPC will accept in a trade */
  wants: string[];
  /** DM-only: things this NPC knows (player-safe projection drops these) */
  knows: string[];
  /** DM-only: things this NPC must not reveal */
  doesNotKnow: string[];
  notes?: string;
};

/** Load one NPC by id from data/npcs/<id>.json. */
export async function loadNpc(id: string): Promise<NpcIdentity | null> {
  const safe = id.replace(/[^a-z0-9_-]/gi, "");
  if (!safe) return null;
  const file = path.join(config.dataDir, "npcs", `${safe}.json`);
  try {
    const raw = await fs.readFile(file, "utf8");
    const n = JSON.parse(raw) as Partial<NpcIdentity>;
    if (!n.id) return null;
    return {
      id: String(n.id),
      name: String(n.name ?? "Someone"),
      type: String(n.type ?? "npc"),
      location: String(n.location ?? ""),
      description: String(n.description ?? ""),
      disposition: n.disposition ? String(n.disposition) : undefined,
      passivePerception:
        typeof n.passivePerception === "number" && Number.isFinite(n.passivePerception)
          ? Math.round(n.passivePerception)
          : 10,
      inventory: Array.isArray(n.inventory) ? n.inventory.map(String) : [],
      wants: Array.isArray(n.wants) ? n.wants.map(String) : [],
      knows: Array.isArray(n.knows) ? n.knows.map(String) : [],
      doesNotKnow: Array.isArray(n.doesNotKnow) ? n.doesNotKnow.map(String) : [],
      notes: n.notes ? String(n.notes) : undefined,
    };
  } catch {
    // Fall back to mystery NPCs so every story NPC is talkable even without
    // a dedicated world file.
    return loadMysteryNpc(safe);
  }
}

/**
 * Mystery NPCs (data/story/mysteries/*.json npcs[]) as a fallback identity.
 * They have no knows list of their own; unrevealed case secrets become
 * doesNotKnow so the leak guard still protects them.
 */
async function loadMysteryNpc(id: string): Promise<NpcIdentity | null> {
  const dir = path.join(config.dataDir, "story", "mysteries");
  let files: string[] = [];
  try {
    files = await fs.readdir(dir);
  } catch {
    return null;
  }
  for (const f of files.filter((x) => x.endsWith(".json"))) {
    try {
      const m = JSON.parse(await fs.readFile(path.join(dir, f), "utf8")) as {
        npcs?: { id?: string; name?: string; role?: string; location?: string; description?: string; disposition?: string }[];
        secrets?: { description?: string; revealToPlayer?: boolean }[];
      };
      const n = (m.npcs ?? []).find((x) => x.id === id);
      if (!n) continue;
      const secrets = (m.secrets ?? [])
        .filter((s) => s.revealToPlayer === false && typeof s.description === "string")
        .map((s) => s.description as string);
      return {
        id,
        name: String(n.name ?? id),
        type: String(n.role ?? "npc"),
        location: String(n.location ?? ""),
        description: String(n.description ?? ""),
        disposition: n.disposition ? String(n.disposition) : undefined,
        passivePerception: 10,
        inventory: [],
        wants: [],
        knows: [],
        doesNotKnow: secrets,
      };
    } catch {
      // skip malformed mystery files
    }
  }
  return null;
}

function styleFor(disposition: string | undefined): string {
  switch (disposition) {
    case "friendly":
      return "warm and open, but guarded about anything that could implicate them";
    case "hostile":
      return "cold and clipped, not eager to talk";
    case "suspicious":
      return "wary and evasive — answers with questions, measures the speaker";
    default:
      return "reserved and careful with words";
  }
}

/** Build the in-character system prompt for an NPC. */
export function npcSystemPrompt(npc: NpcIdentity, playerCharName?: string): string {
  const knows = npc.knows.length ? npc.knows.map((k) => `- ${k}`).join("\n") : "- (nothing particular)";
  const notKnow = npc.doesNotKnow.length
    ? npc.doesNotKnow.map((k) => `- ${k}`).join("\n")
    : "- (none)";
  return [
    `You are ${npc.name}, a ${npc.type} in the world of Odea, currently at ${npc.location || "an unknown place"}.`,
    `In one line: ${npc.description}`,
    `Your manner: ${styleFor(npc.disposition)}.`,
    "",
    "STAY IN CHARACTER. You are the NPC, never the Dungeon Master. Do not narrate the scene, resolve dice, or control the player.",
    "Speak in first person, directly to the person in front of you, as if standing in the room with them. Open with what you SAY, not with scenery.",
    "Do not describe the weather, the room, or the setting unless asked. No stage-play narration beyond one tiny physical gesture.",
    "Keep it short — one to three sentences of spoken dialogue, optionally with one brief physical action in *asterisks* on its own line, written in third person present tense (for example *He sets the glass down.*), never first person.",
    "Answer what was actually asked, in character. Never invent new facts about named people, places, objects or events: if it is not in your knowledge below, say you do not know, or answer vaguely like a real person would.",
    "Plain text only: no headings, lists, bold, or other markdown.",
    "",
    "You KNOW these things and may mention them if the conversation turns there:",
    knows,
    "",
    "You DO NOT KNOW these, and you must not reveal, hint at, imply, or guess them. If asked, deflect, stay ignorant, or change the subject the way a real person would:",
    notKnow,
    "",
    npc.notes ? `Your DM guidance (do not quote it): ${npc.notes}` : "",
    playerCharName ? `The person you are talking to is ${playerCharName}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export type NpcChatResult = {
  reply: string;
  npcId: string;
  npcName: string;
};

/** Per-conversation NPC dialogue history, bounded so context cannot grow unbounded. */
const MAX_TURNS = 12;
const histories = new Map<string, { role: "user" | "assistant"; content: string }[]>();

export function resetNpcHistory(key: string): void {
  histories.delete(key);
}

/**
 * Speak as an NPC in response to a player's line. Returns the NPC's dialogue.
 * Throws if the NPC cannot be resolved or the model returns nothing.
 */
export async function talkToNpc(
  npcId: string,
  playerText: string,
  playerCharName?: string,
  conversationKey?: string,
): Promise<NpcChatResult> {
  const npc = await loadNpc(npcId);
  if (!npc) throw new Error(`Unknown NPC: ${npcId}`);
  // Pull in the active mystery so the NPC stays consistent with the case
  // (knows/doesNotKnow already bound what they can say).
  const mystery = await loadMystery("marsa-vanily").catch(() => null);
  const caseLine = mystery ? `\n\nThe case in play: ${mystery.summary}` : "";

  const { sampleReply } = await import("./dm.js");
  const key = conversationKey ? `${npcId}:${conversationKey}` : npcId;
  const history = histories.get(key) ?? [];
  const messages = [
    { role: "system" as const, content: npcSystemPrompt(npc, playerCharName) + caseLine },
    ...history,
    { role: "user" as const, content: playerText },
  ];
  // Short, grounded replies: a capped length keeps small models from rambling or inventing lore.
  const reply = await sampleReply(messages, undefined, { maxTokens: 200, temperature: 0.6 });

  // Secret guard: if the reply names something the NPC must not know, replace
  // it with an in-character deflection rather than leaking the case secret.
  const leak = npcLeaksSecret(npc, reply);
  const safeReply = leak
    ? "*They frown, the question sliding off them like rain off oiled cloth.* I don't rightly know about that. Best not to ask questions that carry."
    : reply;

  history.push({ role: "user", content: playerText }, { role: "assistant", content: safeReply });
  if (history.length > MAX_TURNS) history.splice(0, history.length - MAX_TURNS);
  histories.set(key, history);

  return { reply: safeReply, npcId: npc.id, npcName: npc.name };
}

/** Public NPC list for the client (no knows/doesNotKnow/notes). */
export async function publicNpcList(): Promise<{ id: string; name: string; type: string; location: string; disposition?: string }[]> {
  const world = await loadWorld();
  return world.npcs.map((n) => ({
    id: n.id,
    name: n.name,
    type: n.type,
    location: n.location,
    disposition: n.disposition,
  }));
}

/**
 * Guard: an NPC must not reveal anything on its own doesNotKnow list. The
 * model is instructed to deflect, but a determined prompt could still steer it;
 * this is the belt-and-braces check. Returns the offending term if the reply
 * leaks a secret the NPC is supposed to be ignorant of.
 */
export function npcLeaksSecret(npc: NpcIdentity, reply: string): string | null {
  const lower = reply.toLowerCase();
  for (const secret of npc.doesNotKnow) {
    const term = secret.toLowerCase();
    if (term.length >= 6 && lower.includes(term)) return secret;
  }
  return null;
}