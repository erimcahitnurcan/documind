# DocuMind – AI Document Assistant

Upload PDFs, preview them, get summaries, and chat with your documents —
with page-level source citations. Works with the Claude API or fully local
models via Ollama.

> Status: 🚧 Phase 1 — project setup

## Tech Stack

- **Framework:** Next.js (App Router) + TypeScript
- **Styling:** Tailwind CSS
- **Backend:** Next.js Route Handlers
- **Database:** SQLite
- **PDF:** PDF.js
- **AI:** Provider abstraction — Claude API or local Ollama
- **Planned:** RAG with embeddings, vector retrieval, page-level citations

## Getting Started

### Prerequisites
- Node.js 20+ (22/24 LTS recommended)
- Optional: [Ollama](https://ollama.com) for local models

### Setup
```bash
git clone <your-repo-url>
cd documind
npm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
npm run dev
```

Open http://localhost:3000. Health check: http://localhost:3000/api/health

### Environment Variables
See [`.env.example`](.env.example). Secrets live only in `.env.local`,
which is git-ignored. `ANTHROPIC_API_KEY` is required only when
`AI_PROVIDER=claude`.

## Scripts

| Command             | Description                      |
| ------------------- | -------------------------------- |
| `npm run dev`       | Start the dev server             |
| `npm run build`     | Production build                 |
| `npm run start`     | Run the production build         |
| `npm run lint`      | Lint with ESLint                 |
| `npm run typecheck` | Generate route types + run `tsc` |

## Project Structure

```
src/
├── app/          # Pages and API routes (App Router)
│   └── api/      # Backend route handlers
├── components/   # UI components
└── lib/          # Business logic: env, ai, db, pdf
```

## Security
- API keys are read from environment variables only — never hardcoded.
- Server-only modules use the `server-only` package to prevent leaking secrets to the browser.
- Environment is validated at runtime with Zod; errors never print secret values.