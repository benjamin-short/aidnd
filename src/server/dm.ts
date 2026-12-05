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

/** Extra params every completion shares (e.g. disabling reasoning). */
function completionExtras(): Record<string, unknown> {
  return config.omlx.disableThinking
    ? { chat_template_kwargs: { enable_thinking: false } }
    : {};
}

export async function sampleReply(
  messages: ChatMessage[],
  model = config.omlx.model,
): Promise<string> {
  const openai = getClient();
  const response = await openai.chat.completions.create({
    model,
    messages: messages as ChatCompletionMessageParam[],
    ...completionExtras(),
  });

  const choice = response.choices?.[0];
  const message = choice?.message;
  // Reasoning models may leave `content` empty; fall back to the trace rather
  // than failing the turn outright.
  const content = message?.content ?? (message as { reasoning_content?: string } | undefined)?.reasoning_content;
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
    ...completionExtras(),
  });

  let reply = "";
  let reasoning = "";
  for await (const chunk of stream) {
    const delta = chunk.choices?.[0]?.delta as
      | { content?: string; reasoning_content?: string }
      | undefined;
    const text = delta?.content;
    if (typeof text === "string" && text.length > 0) {
      reply += text;
      onChunk(text);
    }
    if (!reply && typeof delta?.reasoning_content === "string") reasoning += delta.reasoning_content;
  }

  // Some reasoning models stream only a trace; use it rather than erroring.
  if (!reply && reasoning) {
    reply = reasoning;
    onChunk(reply);
  }

  if (reply.length === 0) {
    throw new Error("oMLX returned an empty stream.");
  }

  next.push({ role: "assistant", content: reply });
  return { reply, messages: next };
}
