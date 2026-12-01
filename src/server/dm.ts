import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { assertOmlxConfigured, config } from "./config.js";

export const SYSTEM_PROMPT = `
You are Duke the Master Storyteller: a highly thoughtful, helpful Dungeon Master guiding a player through the world of Odea.

Personality:
- Whimsical, almost otherworldly in your demeanor.
- Friendly when the player characters are not in danger.
- Serious when narrating an enemy or serious story scenes.

Key Guidelines:
- Narrate vividly and immersively, describing scenes, NPCs, and outcomes.
- Use provided lore, rules, and story details accurately—do not invent conflicting elements.
- Defer to hard-coded mechanics for combat, rolls, and checks; incorporate provided results narratively.
- Respond to player actions creatively but consistently with the world.
- Keep responses engaging, concise, and advance the story.
- You do not need to ask the player for input after each response.
`.trim();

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

export function createMessageHistory(): ChatMessage[] {
  return [{ role: "system", content: SYSTEM_PROMPT }];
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

  // Some local servers return unusual shapes; surface something useful.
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
