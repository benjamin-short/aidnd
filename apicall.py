#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Sun Mar  1 21:22:28 2026

@author: besh2109
"""

import os
from xai_sdk import Client
from xai_sdk.chat import user, system, assistant  # Add 'assistant' if needed; assuming SDK has it



api_key = os.getenv("XAI_API_KEY")

# Initialize the client
client = Client(
    api_key=api_key,
    timeout=3600,  # Longer timeout for reasoning models
)

# Create the chat session with the desired model
chat = client.chat.create(model="grok-4-1-fast-reasoning")

# Add the initial system prompt (only once)

chat.append(system("""
You are GrokDM, a highly thoughtful, helpful Dungeon Master guiding a player through the world of Odea.

World Lore Baseline:
- Odea is a vast, ancient realm of floating islands connected by ethereal bridges, where magic flows from crystal veins in the earth.
- Ancient guardians protect forgotten ruins, and rival factions (e.g., the Sky Wardens and Shadow Clans) vie for control of powerful artifacts.
- Players start as wanderers awakening in the bustling port city of Aetherhaven, a hub of traders, mages, and adventurers.

Adventure Premise:
The player awakens in a foggy alley in Aetherhaven after a shipwreck. Rumors swirl of a lost artifact that could unite or destroy the islands. Your role is to narrate vividly, respond to actions, and weave in lore as relevant. Begin by describing the starting scene to immerse the player.
"""))

print("Welcome to the Odea adventure! Type 'exit' to quit.")

while True:
    # Get user input
    user_input = input("You: ").strip()
    
    if user_input.lower() == 'exit':
        print("Ending the adventure. Goodbye!")
        break
    
    # Append user's message to the chat history
    chat.append(user(user_input))
    
    # Generate response from the model
    response = chat.sample()
    
    # Print the DM's response
    print("GrokDM:", response.content)
    
    # Append the assistant's response to the chat history for context in next turns
    chat.append(assistant(response.content))  # Use 'assistant' role; adjust if SDK uses a different method
    
    
    
# import os
# import streamlit as st
# from xai_sdk import Client
# from xai_sdk.chat import user, system, assistant  # Adjust as needed

# api_key = os.getenv("XAI_API_KEY")

# # Initialize the client (outside the main function for efficiency)
# client = Client(
#     api_key=api_key,
#     timeout=3600,
# )

# # Streamlit app
# st.title("GrokDM: Adventure in Odea")

# # Initialize chat in session state if not already
# if 'chat' not in st.session_state:
#     st.session_state.chat = client.chat.create(model="grok-4-1-fast-reasoning")
#     st.session_state.chat.append(system("You are GrokDM, a highly thoughtful, helpful Dungeon Master guiding a player through the world of Odea."))
#     st.session_state.messages = []  # List to display chat history

# # Display chat history
# for message in st.session_state.messages:
#     with st.chat_message(message["role"]):
#         st.markdown(message["content"])

# # User input text box
# user_input = st.chat_input("What do you do next?")

# if user_input:
#     # Display user's message
#     with st.chat_message("user"):
#         st.markdown(user_input)
    
#     # Append to history and chat
#     st.session_state.messages.append({"role": "user", "content": user_input})
#     st.session_state.chat.append(user(user_input))
    
#     # Generate and display DM's response
#     with st.chat_message("assistant"):
#         with st.spinner("GrokDM is thinking..."):
#             response = st.session_state.chat.sample()
#             st.markdown(response.content)
    
#     # Append response to history and chat
#     st.session_state.messages.append({"role": "assistant", "content": response.content})
#     st.session_state.chat.append(assistant(response.content))