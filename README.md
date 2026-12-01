# aidnd — AI Dungeon Master

Streamlit app that acts as a Dungeon Master for a homebrew campaign (*The Murder of Marsa Vanily* / world of **Odea**).

LLM calls go to a **local [oMLX](https://omlx.ai) OpenAI-compatible server** (default `http://127.0.0.1:6969/v1`) using `OMLX_API_KEY`.

## What it does

- Chat UI powered by local oMLX (`dm_chat.py` + `main.py`)
- Character sheets (`modules/character.py`)
- Dice / skill checks / lookups (`modules/tools.py`)
- Lore/rules retrieval via RAG (`modules/rag.py` + `data/`)

## Prerequisites

1. oMLX running and serving a model on port **6969**
2. `OMLX_API_KEY` set in your shell (or in a local `.env`)

Check the server:

```bash
curl -s -H "Authorization: Bearer $OMLX_API_KEY" http://127.0.0.1:6969/v1/models
```

## Quick start

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# OMLX_API_KEY is often already in your shell; .env is optional override

# optional: drop .txt/.md lore into data/rules, data/story, data/lore
streamlit run main.py
```

CLI smoke tests:

```bash
python dm_chat.py    # two fixed turns
python apicall.py    # interactive REPL
```

## Config (`config.py` / env)

| Variable | Default | Meaning |
|----------|---------|---------|
| `OMLX_API_KEY` | (required) | Bearer key for oMLX |
| `OMLX_BASE_URL` | `http://127.0.0.1:6969/v1` | OpenAI-compatible base URL |
| `OMLX_MODEL` | `Inkling 2 Mini` | Model id from `/v1/models` |
| `OMLX_TIMEOUT` | `600` | Request timeout (seconds) |

## Project layout

| Path | Role |
|------|------|
| `main.py` | Streamlit entry point |
| `dm_chat.py` | System prompt + OpenAI-compatible chat session |
| `config.py` | oMLX URL/key/model, `DATA_DIR` |
| `apicall.py` | Interactive CLI prototype |
| `modules/character.py` | Build / save / load characters |
| `modules/tools.py` | Dice, skill checks, sheet/monster lookup |
| `modules/rag.py` | FAISS + embeddings over `data/` |
| `data/rules`, `data/story`, `data/lore` | Source docs for RAG |

## Status

LLM routing is on local oMLX. Still TODO for a polished run: sample lore files, combat module, richer character UI.
