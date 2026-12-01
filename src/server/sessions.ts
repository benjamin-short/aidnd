import { randomUUID } from "node:crypto";
import { getOrCreateHero, saveCharacter, type Character } from "./character.js";
import { createMessageHistory, generateResponse } from "./dm.js";
import { formatLoreContext, retrieveLore } from "./lore.js";
import {
  applyHpDelta,
  characterAbilitySummary,
  saveSession,
  type SavedSession,
} from "./persistence.js";
import {
  attackAction,
  damageAction,
  formatActionResult,
  healAction,
  skillCheckAction,
  type ActionResult,
} from "./tools.js";
import { abilityMod } from "./tools.js";

export type UiMessage = {
  role: "user" | "assistant";
  content: string;
  chip?: string;
};

export type GameSession = SavedSession;

const sessions = new Map<string, GameSession>();

export function getSession(id: string): GameSession | undefined {
  return sessions.get(id);
}

export function remember(session: GameSession): void {
  sessions.set(session.id, session);
}

async function persist(session: GameSession): Promise<void> {
  session.updatedAt = Date.now();
  await saveSession(session);
  // Also keep hero sheet in sync
  await saveCharacter(session.character, "hero.json").catch(() => undefined);
}

function characterBlock(character: Character): string {
  return `Player character: ${character.name}, ${character.race} ${character.charClass}. ${characterAbilitySummary(character)}. Stats: STR ${character.stats.str} DEX ${character.stats.dex} CON ${character.stats.con} INT ${character.stats.int} WIS ${character.stats.wis} CHA ${character.stats.cha}. Inventory: ${character.inventory.join(", ") || "none"}.`;
}

export async function startSession(
  opts: { resume?: SavedSession } = {},
): Promise<GameSession> {
  if (opts.resume) {
    remember(opts.resume);
    return opts.resume;
  }

  const character = await getOrCreateHero();
  const lore = await retrieveLore("story premise opening scene Marsa Vanily", 4);
  const loreBlock = formatLoreContext(lore);

  const openingPrompt = loreBlock
    ? `${characterBlock(character)}\n\nBegin the adventure with this premise and lore:\n${loreBlock}`
    : `${characterBlock(character)}\n\nBegin the adventure by describing the starting scene. No external lore files were loaded yet—use the world of Odea and the Twisted Tea Kettle as a default opening.`;

  const history = createMessageHistory();
  const { reply, messages } = await generateResponse(history, openingPrompt);

  const session: GameSession = {
    id: randomUUID(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    character,
    llmMessages: messages,
    uiMessages: [{ role: "assistant", content: reply }],
    flags: [],
  };
  remember(session);
  await persist(session);
  return session;
}

async function narrateAction(
  session: GameSession,
  actionResult: ActionResult,
  userText: string,
): Promise<GameSession> {
  // Apply HP changes to character
  if (actionResult.hpDelta !== undefined) {
    session.character = applyHpDelta(session.character, actionResult.hpDelta);
  }

  const chip = formatActionResult(actionResult);
  const actionLine = `Action: ${actionResult.label}. ${actionResult.detail}`;
  const lore = await retrieveLore(userText || actionLine, 3);
  const loreBlock = formatLoreContext(lore);
  const charCtx = characterBlock(session.character);

  let augmented = `${charCtx}\n\n${actionLine}\n${chip}`;
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;
  augmented += `\n\nNarrate the outcome vividly but concisely. Do not invent dice outcomes beyond the tool results.`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;

  // UI: tool chip + assistant narrative
  session.uiMessages.push({
    role: "assistant",
    content: reply,
    chip,
  });
  await persist(session);
  return session;
}

export async function performAction(
  sessionId: string,
  kind: "attack" | "check" | "damage" | "heal",
  opts: { skill?: string; dc?: number; amount?: number; userText?: string } = {},
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const char = session.character;
  let result: ActionResult;

  switch (kind) {
    case "attack":
      result = attackAction(char);
      break;
    case "check":
      result = skillCheckAction(char, opts.skill ?? "str", opts.dc ?? 15);
      break;
    case "damage":
      result = damageAction(char, opts.amount ?? 5);
      break;
    case "heal":
      result = healAction(char, opts.amount ?? 5);
      break;
    default:
      throw new Error(`Unknown action: ${kind}`);
  }

  return narrateAction(session, result, opts.userText ?? result.label);
}

export async function sendPlayerMessage(
  sessionId: string,
  userInput: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found. Start a new adventure.");

  const trimmed = userInput.trim();
  if (!trimmed) throw new Error("Empty message.");

  session.uiMessages.push({ role: "user", content: trimmed });

  // Light keyword hints still appended (non-mechanics path)
  const lower = trimmed.toLowerCase();
  let augmented = `${characterBlock(session.character)}\n\n${trimmed}`;

  if (/\broll\b|\bcheck\b|\bd20\b/.test(lower)) {
    const mod = abilityMod(session.character.stats.str);
    // Don't invent a roll here — suggest player use the action buttons
    augmented += `\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is ${mod >= 0 ? "+" : ""}${mod}.]`;
  }

  const lore = await retrieveLore(trimmed, 3);
  const loreBlock = formatLoreContext(lore);
  if (loreBlock) augmented += `\n\nRelevant Info:\n${loreBlock}`;

  const { reply, messages } = await generateResponse(session.llmMessages, augmented);
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply });
  await persist(session);
  return session;
}

export function publicSession(session: GameSession) {
  return {
    id: session.id,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    character: session.character,
    messages: session.uiMessages,
    flags: session.flags ?? [],
  };
}
