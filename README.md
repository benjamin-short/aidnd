# aidnd — AI Dungeon Master

Streamlit + xAI (Grok) app that acts as a Dungeon Master for a homebrew campaign (*The Murder of Marsa Vanily* / world of **Odea**).

## What it does

- Chat UI powered by Grok (`dm_chat.py` + `main.py`)
- Character sheets (`modules/character.py`)
- Dice / skill checks / lookups (`modules/tools.py`)
- Lore/rules retrieval via RAG (`modules/rag.py` + `data/`)

## Quick start

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

cp .env.example .env
# put your key in .env: XAI_API_KEY=...

# optional: drop .txt/.md lore into data/rules, data/story, data/lore
streamlit run main.py
```

CLI prototype (no UI): `python apicall.py`

## Project layout

| Path | Role |
|------|------|
| `main.py` | Streamlit entry point |
| `dm_chat.py` | System prompt + chat loop with xAI SDK |
| `config.py` | API key, model name, `DATA_DIR` |
| `apicall.py` | Early CLI prototype |
| `modules/character.py` | Build / save / load characters |
| `modules/tools.py` | Dice, skill checks, sheet/monster lookup |
| `modules/rag.py` | FAISS + embeddings over `data/` |
| `data/rules`, `data/story`, `data/lore` | Source docs for RAG |

## Status

Scaffold is in place; several pieces still need work before a clean first run (empty data folders, missing combat module, a few path/API mismatches). See the starting roadmap in the initial commit notes or ask the coding agent.
