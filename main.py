#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
main.py: Streamlit entry point for the AI DnD app.

Uses a local oMLX OpenAI-compatible server for DM responses.
"""

import os

import streamlit as st

from config import DATA_DIR, MODEL_NAME
from dm_chat import create_client, generate_response, initialize_chat
from modules.character import build_character, load_character
from modules.rag import LoreRetriever
from modules.tools import lookup_monster_stats, roll_dice


def _chunk_text(chunk) -> str:
    """LangChain Document uses page_content; tolerate plain strings."""
    if isinstance(chunk, str):
        return chunk
    return getattr(chunk, "page_content", None) or getattr(chunk, "text", "") or str(chunk)


def main():
    st.title("Everweave but It's Actually Good: The Murder of Marsa Vanily")
    st.caption(f"Local DM via oMLX · model: `{MODEL_NAME}`")

    # Character (session state)
    if "character" not in st.session_state:
        char_file = "hero.json"
        char_path = os.path.join(DATA_DIR, "characters", char_file)
        if os.path.exists(char_path):
            st.session_state.character = load_character(char_file)
        else:
            st.session_state.character = build_character(
                {
                    "name": "Hero",
                    "race": "Human",
                    "class": "Fighter",
                    "stats": {
                        "str": 15,
                        "dex": 14,
                        "con": 13,
                        "int": 10,
                        "wis": 12,
                        "cha": 8,
                    },
                }
            )
    st.sidebar.write(f"Character: {st.session_state.character.name}")

    # RAG retriever
    if "retriever" not in st.session_state:
        st.session_state.retriever = LoreRetriever(DATA_DIR)

    # Chat session (OpenAI-compatible client → oMLX :6969)
    if "chat" not in st.session_state:
        client = create_client()
        st.session_state.chat = initialize_chat(client, MODEL_NAME)
        st.session_state.messages = []

        # Opening scene — use lore if any chunks exist
        premise_bits = st.session_state.retriever.retrieve("story premise")
        if premise_bits:
            premise = " ".join(_chunk_text(c) for c in premise_bits)
            initial_prompt = f"Begin the adventure with this premise: {premise}"
        else:
            initial_prompt = (
                "Begin the adventure by describing the starting scene. "
                "No external lore files were loaded yet—use the world of Odea "
                "and the Twisted Tea Kettle as a default opening."
            )

        with st.spinner("Duke is setting the scene..."):
            opening = generate_response(st.session_state.chat, initial_prompt)
        st.session_state.messages.append({"role": "assistant", "content": opening})

    for message in st.session_state.messages:
        with st.chat_message(message["role"]):
            st.markdown(message["content"])

    user_input = st.chat_input("What do you do next?")

    if user_input:
        with st.chat_message("user"):
            st.markdown(user_input)
        st.session_state.messages.append({"role": "user", "content": user_input})

        char = st.session_state.character
        augmented = user_input

        if "roll" in user_input.lower() or "check" in user_input.lower():
            result = roll_dice(20, modifier=char.stats.get("str", 0))
            augmented += f"\n[Tool Result: Roll = {result}]"
        elif "attack" in user_input.lower():
            try:
                monster_stats = lookup_monster_stats("goblin")
                try:
                    from modules.combat import run_combat

                    outcome = run_combat(char, monster_stats)
                except ImportError:
                    outcome = (
                        f"Combat module not implemented yet. "
                        f"Monster on file: {monster_stats}"
                    )
                augmented += f"\n[Combat Outcome: {outcome}]"
            except FileNotFoundError:
                augmented += "\n[Combat: no goblin stats file found under data/monsters/]"

        relevant_chunks = st.session_state.retriever.retrieve(user_input)
        if relevant_chunks:
            lore = " ".join(_chunk_text(c) for c in relevant_chunks)
            augmented += f"\nRelevant Info: {lore}"

        with st.chat_message("assistant"):
            with st.spinner("Duke is narrating..."):
                response_content = generate_response(st.session_state.chat, augmented)
            st.markdown(response_content)
        st.session_state.messages.append(
            {"role": "assistant", "content": response_content}
        )


if __name__ == "__main__":
    main()
