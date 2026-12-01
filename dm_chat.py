#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 20:04:28 2026

@author: besh2109
"""

# dm_chat.py: Core logic for managing the DM chat session with xAI SDK
# This module handles initializing the chat with the system prompt and generating responses
# while maintaining conversation history.

from xai_sdk.chat import user, system, assistant

def initialize_chat(client, model_name: str = "grok-4-1-fast-non-reasoning"):
    """
    Initializes a new chat session with the xAI client and sets the system prompt.
    
    :param client: The initialized xAI Client object.
    :param model_name: The model to use for the chat.
    :return: The created chat object with system prompt appended.
    """
    chat = client.chat.create(model=model_name)
    
    # System prompt defining the DM's role and behavior
    system_prompt = """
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
    
    """
    
    chat.append(system(system_prompt))
    return chat

def generate_response(chat, input_text: str):
    """
    Generates a response from the DM based on the input (e.g., augmented user action).
    Appends the input as a user message, samples the response, and appends it as assistant.
    
    :param chat: The ongoing chat session object.
    :param input_text: The text to send (user action + any augmentations like lore or tool results).
    :return: The content of the generated response.
    """
    # Append the augmented user input
    chat.append(user(input_text))
    
    # Generate response
    response = chat.sample()
    
    # Append to history for context
    chat.append(assistant(response.content))
    
    return response.content

# Example usage (for testing; remove in production)
if __name__ == "__main__":
    import os
    from xai_sdk import Client
    
    api_key = os.getenv("XAI_API_KEY")
    client = Client(api_key=api_key, timeout=3600)
    
    chat = initialize_chat(client)
    
    # Test initial scene
    initial_input = "Begin the adventure by describing the starting scene in the Twisted Tea Kettle."
    print("Duke:", generate_response(chat, initial_input))
    
    # Test follow-up
    user_action = "I want to look around the room for anything suspicious."
    print("Duke:", generate_response(chat, user_action))