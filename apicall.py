#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
apicall.py: CLI prototype for the Odea DM via local oMLX.

Prefer `python dm_chat.py` for a quick two-turn smoke test, or
`streamlit run main.py` for the full UI.
"""

from dm_chat import generate_response, initialize_chat

SYSTEM_LORE = """
World Lore Baseline:
- Odea is a vast, ancient realm of floating islands connected by ethereal bridges, where magic flows from crystal veins in the earth.
- Ancient guardians protect forgotten ruins, and rival factions (e.g., the Sky Wardens and Shadow Clans) vie for control of powerful artifacts.
- Players start as wanderers awakening in the bustling port city of Aetherhaven, a hub of traders, mages, and adventurers.

Adventure Premise:
The player awakens in a foggy alley in Aetherhaven after a shipwreck. Rumors swirl of a lost artifact that could unite or destroy the islands. Your role is to narrate vividly, respond to actions, and weave in lore as relevant. Begin by describing the starting scene to immerse the player.
""".strip()


def main() -> None:
    chat = initialize_chat()
    # Extra world context on top of the shared Duke system prompt
    chat.append("system", SYSTEM_LORE)

    print("Welcome to the Odea adventure (oMLX local)! Type 'exit' to quit.")
    print("Duke:", generate_response(chat, "Begin the adventure now."))

    while True:
        user_input = input("You: ").strip()
        if not user_input:
            continue
        if user_input.lower() in {"exit", "quit", "q"}:
            print("Ending the adventure. Goodbye!")
            break
        print("Duke:", generate_response(chat, user_input))


if __name__ == "__main__":
    main()
