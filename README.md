# aidnd — AI Dungeon Master (TypeScript)

Web app that acts as a Dungeon Master for a homebrew campaign (*The Murder of Marsa Vanily* / world of **Odea**).

- **UI:** Vite + React (chat + character sheet)
- **API:** Hono on Node (game logic, sessions, lore)
- **LLM:** local [oMLX](https://omlx.ai) OpenAI-compatible server (`http://127.0.0.1:6969/v1`) via `OMLX_API_KEY`

The Python Streamlit prototype lives under `archive/python/` for reference.

## Prerequisites

1. Node 20+
2. oMLX running with a model on port **6969**
3. `OMLX_API_KEY` in your environment (or `.env`)

```bash
curl -s -H "Authorization: Bearer $OMLX_API_KEY" http://127.0.0.1:6969/v1/models
```

## Quick start

```bash
npm install
cp .env.example .env   # optional if OMLX_API_KEY is already exported

npm run dev
```

- Web UI: http://127.0.0.1:5173  
- API: http://127.0.0.1:8787  

Production-ish:

```bash
npm run build
NODE_ENV=production npm start
```

## Layout

```
src/server/     Hono API, DM chat, characters, dice, lore
src/web/        React chat UI
data/           characters, monsters, rules/story/lore docs
archive/python/ former Python scaffold
```

### API (summary)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Model / key status |
| GET | `/api/character` | Default hero sheet |
| POST | `/api/session/start` | New adventure + opening scene |
| POST | `/api/session/:id/message` | Player turn |
| POST | `/api/roll` | Dice |

## Config

| Variable | Default | Meaning |
|----------|---------|---------|
| `OMLX_API_KEY` | (required) | Bearer key for oMLX |
| `OMLX_BASE_URL` | `http://127.0.0.1:6969/v1` | OpenAI-compatible base URL |
| `OMLX_MODEL` | `Inkling 2 Mini` | Model id from `/v1/models` |
| `OMLX_TIMEOUT_MS` | `600000` | Request timeout |
| `PORT` | `8787` | API port |

## Notes

- API key stays on the **server**; the browser only talks to `/api/*`.
- Lore retrieval is simple keyword search over `data/{rules,story,lore}` (no FAISS yet).
- oMLX may only handle one heavy request at a time — avoid parallel chat calls.
