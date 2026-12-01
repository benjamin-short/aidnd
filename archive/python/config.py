#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
config.py: Central configuration for the AI DnD app.

LLM traffic goes to a local oMLX OpenAI-compatible server (default :6969).
"""

import os
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env")
except ImportError:
    pass

# oMLX local OpenAI-compatible server
API_KEY = os.getenv("OMLX_API_KEY")
BASE_URL = os.getenv("OMLX_BASE_URL", "http://127.0.0.1:6969/v1")

# Must match a model id from GET {BASE_URL}/models (currently "Inkling 2 Mini")
MODEL_NAME = os.getenv("OMLX_MODEL", "Inkling 2 Mini")

# Request timeout in seconds (local models can be slow on first load)
TIMEOUT = float(os.getenv("OMLX_TIMEOUT", "600"))

# Data directory path (relative to project root)
DATA_DIR = os.getenv(
    "AIDND_DATA_DIR",
    str(Path(__file__).resolve().parent / "data"),
)
