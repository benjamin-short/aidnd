import { randomUUID } from "node:crypto";
import type { Character } from "./character.js";
import { getOrCreateHero } from "./character.js";
import {
  createMessageHistory,
  generateResponse,
  type ChatMessage,
} from "./dm.js";
import { formatLoreContext, retrieveLore } from "./lore.js";
import { applyMechanicsHints } from "./tools.js";

export type UiMessage = {
  role: "user" | "assistant";
  content: string;
};

export type GameSession = {
  id: string;
  createdAt: number;
  character: Character;
  llmMessages: ChatMessage[];
  uiMessages: UiMessage[];
};

const sessions = new Map<string, GameSession>();

export function getSession(id: string): GameSession | undefined {
  return sessions.get(id);
}

export async function startSession(): Promise<GameSession> {
  const character = await getOrCreateHero();
  const lore = await retrieveLore("story premise opening scene");
  const loreBlock = formatLoreContext(lore);

  const openingPrompt = loreBlock
    ? `Begin the adventure with this premise and lore:\n${loreBlock}`
    : `Begin the adventure by describing the starting scene. No external lore files were loaded yet—use the world of Odea and the Twisted Tea Kettle as a default opening. The player character is ${character.name}, a ${character.race} ${character.charClass}.`;

  const history = createMessageHistory();
  const { reply, messages } = await generateResponse(history, openingPrompt);

  const session: GameSession = {
    id: randomUUID(),
    createdAt: Date.now(),
    character,
    llmMessages: messages,
    uiMessages: [{ role: "assistant", content: reply }],
  };
  sessions.set(session.id, session);
  return session;
}

export async function sendPlayerMessage(
  sessionId: string,
  userInput: string,
): Promise<GameSession> {
  const session = sessions.get(sessionId);
  if (!session) {
    throw new Error("Session not found. Start a new adventure.");
  }

  const trimmed = userInput.trim();
  if (!trimmed) {
    throw new Error("Empty message.");
  }

  session.uiMessages.push({ role: "user", content: trimmed });

  let augmented = applyMechanicsHints(trimmed, session.character);
  const lore = await retrieveLore(trimmed);
  const loreBlock = formatLoreContext(lore);
  if (loreBlock) {
    augmented += `\n\nRelevant Info:\n${loreBlock}`;
  }

  const { reply, messages } = await generateResponse(
    session.llmMessages,
    augmented,
  );
  session.llmMessages = messages;
  session.uiMessages.push({ role: "assistant", content: reply });
  return session;
}

export function publicSession(session: GameSession) {
  return {
    id: session.id,
    character: session.character,
    messages: session.uiMessages,
    model: undefined as string | undefined,
  };
}
