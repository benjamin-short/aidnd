#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 20:04:27 2026

@author: besh2109
"""

# main.py: Entry point for the AI DnD app
# This script initializes the app, loads necessary components, and runs the Streamlit interface.
# It orchestrates the chat, RAG, tools, and character management.

import os
import streamlit as st
from xai_sdk import Client
from xai_sdk.chat import user, system, assistant

# Import custom modules (assuming they exist as per project structure)
from config import API_KEY, MODEL_NAME, DATA_DIR  # Constants like API key, model, paths
from dm_chat import initialize_chat, generate_response  # Chat logic
from modules.rag import LoreRetriever  # For feeding files (rules, story, lore)
from modules.tools import roll_dice, skill_check, lookup_character_sheet, lookup_monster_stats
from modules.character import Character, build_character, load_character

# Set up xAI client
client = Client(api_key=API_KEY, timeout=3600)

def main():
    # Initialize Streamlit app
    st.title("Everweave but It's Actually Good: The Murder of Marsa Vanily")

    # Load or create character (session state for persistence)
    if 'character' not in st.session_state:
        # Example: Load from file or build new
        char_path = os.path.join(DATA_DIR, 'characters', 'hero.json')
        if os.path.exists(char_path):
            st.session_state.character = load_character(char_path)
        else:
            # Build a default character
            st.session_state.character = build_character({
                'name': 'Hero',
                'race': 'Human',
                'class': 'Fighter',
                'stats': {'str': 15, 'dex': 14, 'con': 13, 'int': 10, 'wis': 12, 'cha': 8}
            })
        st.sidebar.write(f"Character: {st.session_state.character.name}")

    # Initialize RAG retriever
    if 'retriever' not in st.session_state:
        st.session_state.retriever = LoreRetriever(DATA_DIR)  # Indexes rules, story, lore

    # Initialize chat session
    if 'chat' not in st.session_state:
        st.session_state.chat = initialize_chat(client, MODEL_NAME)
        st.session_state.messages = []

        # Set initial scene with lore
        premise = st.session_state.retriever.retrieve("story premise")  # Example query
        initial_prompt = f"Begin the adventure with this premise: {premise[0].text}"
        st.session_state.chat.append(user(initial_prompt))
        initial_response = st.session_state.chat.sample()
        st.session_state.messages.append({"role": "assistant", "content": initial_response.content})
        st.session_state.chat.append(assistant(initial_response.content))

    # Display chat history
    for message in st.session_state.messages:
        with st.chat_message(message["role"]):
            st.markdown(message["content"])

    # User input
    user_input = st.chat_input("What do you do next?")

    if user_input:
        # Display user message
        with st.chat_message("user"):
            st.markdown(user_input)
        st.session_state.messages.append({"role": "user", "content": user_input})

        # Process input: Check for tools or mechanics
        char = st.session_state.character
        if "roll" in user_input.lower() or "check" in user_input.lower():
            # Example: Trigger dice or skill check
            result = roll_dice(20, modifier=char.stats.get('str', 0))  # Simplified
            user_input += f"\n[Tool Result: Roll = {result}]"
        elif "attack" in user_input.lower():
            # Example: Lookup monster and run combat (from combat.py)
            monster_stats = lookup_monster_stats("goblin")
            # Assume combat function returns outcome
            from modules.combat import run_combat
            outcome = run_combat(char, monster_stats)  # Returns string summary
            user_input += f"\n[Combat Outcome: {outcome}]"
        # Add more parsers for other tools/lookups

        # Retrieve relevant lore/rules
        relevant_chunks = st.session_state.retriever.retrieve(user_input)
        augmented_input = f"{user_input}\nRelevant Info: {' '.join([c.text for c in relevant_chunks])}"

        # Generate DM response
        response_content = generate_response(st.session_state.chat, augmented_input)
        with st.chat_message("assistant"):
            st.markdown(response_content)
        st.session_state.messages.append({"role": "assistant", "content": response_content})

if __name__ == "__main__":
    main()