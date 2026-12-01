#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Created on Mon Mar  2 20:04:28 2026

@author: besh2109
"""

# config.py: Central configuration file for constants and settings
# This module stores environment-specific variables like API keys, paths, and model names
# to keep them separate from the main code for security and maintainability.
# Use environment variables for sensitive info (e.g., via os.getenv) in production.

import os

# xAI API Key (load from environment for security)
API_KEY = os.getenv("XAI_API_KEY")  # Replace with actual key or leave as env var

# Model name for the chat
MODEL_NAME = "grok-4-1-fast-non-reasoning"

# Data directory path (relative or absolute)
DATA_DIR = "data"  # Adjust if your data folder is elsewhere, e.g., os.path.join(os.path.dirname(__file__), "data")