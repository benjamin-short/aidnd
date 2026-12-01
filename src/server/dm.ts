import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { assertOmlxConfigured, config } from "./config.js";
import { getDifficulty, type DifficultyId } from "./difficulty.js";
import { getDifficultyForAdventure, type AdventureId } from "./adventures.js";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

let client: OpenAI | null = null;

export function getClient(): OpenAI {
  assertOmlxConfigured();
  if (!client) {
    client = new OpenAI({
      apiKey: config.omlx.apiKey,
      baseURL: config.omlx.baseUrl,
      timeout: config.omlx.timeoutMs,
    });
  }
  return client;
}

export function systemPromptFor(difficultyId: DifficultyId = "neutral", adventureId: AdventureId = "murder"): string {
  // Adventure-specific prompts take precedence; fall back to the generic one
  const adventure = getDifficultyForAdventure(adventureId, difficultyId);
  if (adventure) return adventure.systemPrompt;
  return getDifficulty(difficultyId).systemPrompt;
}

export function createMessageHistory(
  difficultyId: DifficultyId = "neutral",
  adventureId: AdventureId = "murder",
): ChatMessage[] {
  return [{ role: "system", content: systemPromptFor(difficultyId, adventureId) }];
}

export async function sampleReply(
  messages: ChatMessage[],
  model = config.omlx.model,
): Promise<string> {
  const openai = getClient();
  const response = await openai.chat.completions.create({
    model,
    messages: messages as ChatCompletionMessageParam[],
  });

  const choice = response.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === "string" && content.length > 0) {
    return content;
  }

  throw new Error(
    `oMLX returned an empty completion. Raw choice: ${JSON.stringify(choice ?? null)}`,
  );
}

export async function generateResponse(
  messages: ChatMessage[],
  userText: string,
): Promise<{ reply: string; messages: ChatMessage[] }> {
  const next = [...messages, { role: "user" as const, content: userText }];
  const reply = await sampleReply(next);
  next.push({ role: "assistant", content: reply });
  return { reply, messages: next };
}

/**
 * Stream a DM reply chunk by chunk. Calls onChunk(text) for each delta,
 * then resolves with the full reply. Throws if the stream fails.
 */
export async function streamReply(
  messages: ChatMessage[],
  userText: string,
  onChunk: (text: string) => void,
  model = config.omlx.model,
): Promise<{ reply: string; messages: ChatMessage[] }> {
  const openai = getClient();
  const next = [...messages, { role: "user" as const, content: userText }];

  const stream = await openai.chat.completions.create({
    model,
    messages: next as ChatCompletionMessageParam[],
    stream: true,
  });

  let reply = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta?.content;
    if (typeof delta === "string" && delta.length > 0) {
      reply += delta;
      onChunk(delta);
    }
  }

  if (reply.length === 0) {
    throw new Error("oMLX returned an empty stream.");
  }

  next.push({ role: "assistant", content: reply });
  return { reply, messages: next };
}
