## AI Customer Support Bot

DEMO VIDEO LINK : https://drive.google.com/file/d/1pbN_L9PkQC6wnpr85FZsW1Ctz2_u78mr/view?usp=sharing

Backend: TypeScript + Express + SQLite (better-sqlite3) with FAQ retrieval and LLM responses. Minimal static chat frontend.

### Features
- Session-based chat with contextual memory (SQLite)
- FAQ search via SQLite FTS5 + bm25
- LLM responses grounded in FAQs; escalate when unsure
- REST API + simple web UI
- Conversation summarization and suggested next actions

### Quickstart
1) Install deps and run (demo mode works without an API key):
```bash
cd ai-support-bot
npm install
npm run dev
# Open http://localhost:3000 (or your PORT)
```

2) Import sample FAQs:
- PowerShell (Invoke-RestMethod):
```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:3000/api/faqs/import `
  -Headers @{ "Content-Type" = "application/json" } `
  -Body (Get-Content .\sample-faqs.json -Raw)
```
- Or explicitly use curl.exe in PowerShell:
```powershell
curl.exe -X POST http://localhost:3000/api/faqs/import -H "Content-Type: application/json" -d "@sample-faqs.json"
```

3) Ask a question in the web UI (e.g., "How do I reset my password?")

### API
- POST `/api/sessions` -> `{ id, status }`
- GET `/api/sessions/:id` -> session
- GET `/api/sessions/:id/messages` -> messages
- POST `/api/sessions/:id/messages` `{ content }` -> `{ reply, escalated, usedFaqs }`
- POST `/api/sessions/:id/status` `{ status }`
- POST `/api/faqs/import` `{ faqs: [{ question, answer, tags? }] }`
- GET `/api/faqs/search?q=...` -> results
- GET `/api/sessions/:id/summary` -> `{ summary }`

### Prompting
- System: concise support assistant; use FAQ context; escalate when unsure
- User: raw user queries
- Optional: second system message with "Relevant FAQs" block

### Notes
- Demo mode: If `OPENAI_API_KEY` is not set, the bot answers using FAQs and simulates escalation/summary.
- To enable real LLM, create `.env` with:
  - `OPENAI_API_KEY=...`
  - `OPENAI_MODEL=gpt-4o-mini` (optional)
  - `PORT=3000` (optional)
- SQLite db at `data/app.db` will be created automatically.
- FTS5 is used for retrieval; a LIKE-based fallback is built in.
- If port 3000 is busy, set `PORT` in `.env` (e.g., 3001) and restart.


