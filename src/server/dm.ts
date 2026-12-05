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

/**
 * Pacing rules for the pixel-RPG dialog box: the UI reveals replies paragraph
 * by paragraph behind a continue arrow, so the model must write in short
 * paragraphs rather than walls of text.
 */
export const DIALOG_FORMAT_RULES = `Dialog formatting (this is a pixel-art RPG text box revealed paragraph by paragraph):
- HARD LIMIT: each reply is at most 90 words in total. Be vivid but brief, then stop and hand the turn back to the player. Do not plan ahead for them, list options, or resolve more than one beat per reply.
- Write in short paragraphs of one to two sentences, each separated by a blank line. Hard cap: never more than two sentences in a paragraph — more to say means a new paragraph.
- Pace the scene with line breaks: one beat (action, description, or line of dialogue) per paragraph.
- Put spoken dialogue on its own line, in quotes.
- Plain text only: no markdown (**, *, #, -) — the dialog box renders raw text.
- Never write a wall of text. At most three paragraphs per reply.`;

export function systemPromptFor(difficultyId: DifficultyId = "neutral", adventureId: AdventureId = "murder"): string {
  // Adventure-specific prompts take precedence; fall back to the generic one
  const adventure = getDifficultyForAdventure(adventureId, difficultyId);
  const base = adventure ? adventure.systemPrompt : getDifficulty(difficultyId).systemPrompt;
  return `${base}\n\n${DIALOG_FORMAT_RULES}`;
}

export function createMessageHistory(
  difficultyId: DifficultyId = "neutral",
  adventureId: AdventureId = "murder",
): ChatMessage[] {
  return [{ role: "system", content: systemPromptFor(difficultyId, adventureId) }];
}

/** Hard backstop on DM reply length (~140 words) in case the model ignores the word limit. */
export const DM_MAX_TOKENS = 200;

/**
 * Small models drift from long system prompts, so each call re-states the
 * length rule right next to the player's latest line. The reminder is only sent
 * to the model — it is never saved into the session history.
 */
const LENGTH_REMINDER =
  "\n\n[Style reminder: reply in under 70 words, at most 3 short paragraphs, plain text. Describe one beat, then stop and let the player act.]";

export function withLengthReminder(messages: ChatMessage[]): ChatMessage[] {
  const out = [...messages];
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]!.role === "user") {
      out[i] = { ...out[i]!, content: out[i]!.content + LENGTH_REMINDER };
      break;
    }
  }
  return out;
}

/**
 * If a reply was cut off by the token cap, drop the dangling fragment so the
 * text ends on a finished sentence.
 */
export function trimToSentence(text: string): string {
  const t = text.trimEnd();
  const m = /^[\s\S]*[.!?…]["'”’)\]]*/.exec(t);
  if (m && m[0].length >= t.length * 0.4) return m[0];
  return t;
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
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  const openai = getClient();
  const response = await openai.chat.completions.create({
    model,
    messages: messages as ChatCompletionMessageParam[],
    max_tokens: opts.maxTokens ?? DM_MAX_TOKENS,
    ...(opts.temperature != null ? { temperature: opts.temperature } : {}),
    ...completionExtras(),
  });

  const choice = response.choices?.[0];
  const message = choice?.message;
  // Reasoning models may leave `content` empty; fall back to the trace rather
  // than failing the turn outright.
  const content = message?.content ?? (message as { reasoning_content?: string } | undefined)?.reasoning_content;
  if (typeof content === "string" && content.length > 0) {
    return choice?.finish_reason === "length" ? trimToSentence(content) : content;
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
  const reply = await sampleReply(withLengthReminder(next));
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
    messages: withLengthReminder(next) as ChatCompletionMessageParam[],
    stream: true,
    max_tokens: DM_MAX_TOKENS,
    ...completionExtras(),
  });

  let reply = "";
  let reasoning = "";
  let truncated = false;
  for await (const chunk of stream) {
    if (chunk.choices?.[0]?.finish_reason === "length") truncated = true;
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

  // Cut off by the token cap: keep the saved reply on a finished sentence.
  if (truncated) reply = trimToSentence(reply);

  next.push({ role: "assistant", content: reply });
  return { reply, messages: next };
}
