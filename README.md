# aidnd — AI Dungeon Master (TypeScript)

Web app for a homebrew campaign (*The Murder of Marsa Vanily* / world of **Odea**).

- **UI:** Vite + React (lobby, character creator, game screen)
- **API:** Hono on Node (sessions, saves, dice, combat, auth)
- **LLM:** local [oMLX](https://omlx.ai) OpenAI-compatible server (`http://127.0.0.1:6969/v1`)

## Difficulty / DM

| DM | Label | Tone |
|----|-------|------|
| **Duke** | Friendly | Warm, whimsical, forgiving |
| **Winx** | Neutral | Balanced, wry, fair |
| **Argenar** | Hostile | Cold, punishing, unsentimental |

Chosen at the start of an adventure; the system prompt changes per DM.

## Multiplayer

Local accounts (register/login) on this machine:

- Saves are owned by a user or left shared (unowned).
- Logged-in users see their saves + unowned ones.
- No cloud sync; accounts live in `data/users/`.

## Quick start

```bash
npm install
npm run dev
```

- UI: http://127.0.0.1:5173
- API: http://127.0.0.1:8787

## Layout

```
src/server/     Hono API: dm, sessions, combat, persistence, auth, difficulty
src/web/        React UI (lobby + game)
data/
  characters/   hero.json + created sheets
  monsters/     goblin.json
  saves/        named session saves (gitignored)
  story/        premise + dossier + clues
  rules/        dice rules
  lore/         extra lore
archive/python/ former Python prototype
```

## Notes

- API key stays on the server; browser only talks to `/api/*`.
- Saves are written on every turn.
- Combat is turn-based (goblin) with HP tracked on the sheet.
- oMLX may handle only one heavy request at a time — avoid parallel chat calls.
