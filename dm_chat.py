#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
dm_chat.py: DM chat session against a local oMLX OpenAI-compatible server.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from openai import OpenAI

from config import API_KEY, BASE_URL, MODEL_NAME, TIMEOUT

SYSTEM_PROMPT = """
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
""".strip()


def create_client(
    api_key: str | None = None,
    base_url: str | None = None,
    timeout: float | None = None,
) -> OpenAI:
    """Build an OpenAI client pointed at the local oMLX server."""
    key = api_key if api_key is not None else API_KEY
    if not key:
        raise RuntimeError(
            "OMLX_API_KEY is not set. Export it or put it in a .env file."
        )
    return OpenAI(
        api_key=key,
        base_url=base_url or BASE_URL,
        timeout=timeout if timeout is not None else TIMEOUT,
    )


@dataclass
class ChatSession:
    """Simple multi-turn chat history for OpenAI-compatible chat.completions."""

    client: OpenAI
    model: str = MODEL_NAME
    messages: list[dict[str, Any]] = field(default_factory=list)

    def append(self, role: str, content: str) -> None:
        self.messages.append({"role": role, "content": content})

    def sample(self) -> str:
        """Call the model with full history; returns assistant text (not stored)."""
        response = self.client.chat.completions.create(
            model=self.model,
            messages=self.messages,
        )
        content = response.choices[0].message.content or ""
        return content


def initialize_chat(
    client: OpenAI | None = None,
    model_name: str | None = None,
) -> ChatSession:
    """
    Start a DM chat session with the system prompt already set.
    """
    session = ChatSession(
        client=client or create_client(),
        model=model_name or MODEL_NAME,
    )
    session.append("system", SYSTEM_PROMPT)
    return session


def generate_response(chat: ChatSession, input_text: str) -> str:
    """
    Append a user turn, sample the DM reply, store it, and return the text.
    """
    chat.append("user", input_text)
    content = chat.sample()
    chat.append("assistant", content)
    return content


if __name__ == "__main__":
    chat = initialize_chat()

    initial_input = (
        "Begin the adventure by describing the starting scene in the Twisted Tea Kettle."
    )
    print("Duke:", generate_response(chat, initial_input))

    user_action = "I want to look around the room for anything suspicious."
    print("Duke:", generate_response(chat, user_action))
