# DocuMind – AI Document Assistant

Upload PDFs, preview them, get summaries, and chat with your documents —
with page-level source citations. Works with the Claude API or fully local
models via Ollama.

> Status: 🚧 Phase 4 — AI summaries

## Features

- [x] Upload PDFs (validated by signature, size limit and a full PDF.js parse)
- [x] Document library: list and delete uploaded PDFs, with page counts
- [x] Document preview: page-by-page rendering with PDF.js
- [x] AI summaries with page references (Claude or local Ollama), cached per document
- [ ] Chat with your PDF
- [ ] RAG with page-level source citations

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

### AI Providers
Choose the provider with `AI_PROVIDER`:

- **`ollama` (default):** free and local. Install [Ollama](https://ollama.com),
  then `ollama pull llama3.1`. `OLLAMA_NUM_CTX` sets the context window
  (default 8192 tokens); Ollama's own default is smaller and silently cuts off
  long prompts. On a laptop without a strong GPU, summaries of long documents
  can take several minutes and may hit the 5-minute timeout.
- **`claude`:** set `ANTHROPIC_API_KEY` (from the
  [Claude Console](https://console.anthropic.com)) and optionally
  `ANTHROPIC_MODEL` (default `claude-opus-5-5`). API usage is billed.

Documents too long for one request are split into parts: each part is
summarized, then the notes are combined. Very long documents are rejected
up front instead of being silently truncated.

Uploaded files and the SQLite database are stored in `./data/` (git-ignored).
Paths and the upload size limit are configurable via `DATABASE_PATH`,
`UPLOAD_DIR` and `MAX_UPLOAD_MB`.

## API

| Method   | Endpoint                      | Description                                         |
| -------- | ----------------------------- | --------------------------------------------------- |
| `GET`    | `/api/health`                 | Health check (non-secret config only)               |
| `GET`    | `/api/documents`              | List documents, newest first (max. 100)             |
| `POST`   | `/api/documents`              | Upload a PDF as `multipart/form-data`, field `file` |
| `GET`    | `/api/documents/{id}`         | Metadata of one document (name, size, page count)   |
| `GET`    | `/api/documents/{id}/file`    | The PDF file itself (`inline`, `nosniff`)           |
| `DELETE` | `/api/documents/{id}`         | Delete a document and its file                      |
| `GET`    | `/api/documents/{id}/summary` | Cached AI summary, or `null`                        |
| `POST`   | `/api/documents/{id}/summary` | Generate (or regenerate) the AI summary             |

Example upload:
```bash
curl -F "file=@my-document.pdf" http://localhost:3000/api/documents
```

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
├── app/
│   ├── api/          # Backend route handlers (health, documents)
│   ├── documents/    # Document page: summary + preview (/documents/{id})
│   └── page.tsx      # Document library page
├── components/       # UI components
└── lib/
    ├── db/           # SQLite connection and schema migrations
    ├── documents.ts  # Document queries (parameterized SQL)
    ├── storage.ts    # File storage with path containment checks
    ├── upload.ts     # PDF signature check, file name sanitizing
    ├── pdf.ts        # PDF parsing with PDF.js (page count, page text)
    ├── document-text.ts # Stored page text, extracted on demand for old uploads
    ├── ai/           # AIProvider interface: Claude (SDK) and Ollama (HTTP)
    ├── summarize.ts  # Prompts and long-document splitting for summaries
    ├── summaries.ts  # Summary cache queries
    └── env.ts        # Validated environment config
```

## Security
- API keys are read from environment variables only — never hardcoded.
- Server-only modules use the `server-only` package to prevent leaking secrets to the browser.
- Environment is validated at runtime with Zod; errors never print secret values.
- Uploads are accepted only if the file starts with the PDF signature (`%PDF-`)
  and PDF.js can actually parse it; the extension and browser MIME type are
  not trusted. Corrupt or encrypted files are rejected before being stored.
- Files are stored under server-generated UUID names. Client file names are
  only displayed, never used as paths, and resolved paths are checked to stay
  inside the upload directory.
- All SQL queries are parameterized. API responses expose an explicit field
  allowlist (no internal file paths).
- Upload size is limited (`MAX_UPLOAD_MB`) and list results are capped.
- PDF files are served with `Content-Type: application/pdf`,
  `X-Content-Type-Options: nosniff`, an RFC 6266-encoded file name and
  `Cache-Control: private`.
- The preview renders pages to a canvas only (no annotation layer), so links
  and form actions inside a PDF cannot be triggered from DocuMind.
- **AI / prompt injection:** PDF text is untrusted — a document can contain
  instructions aimed at the model. The prompt marks the text as data, but the
  real protection is in code: the model has no tools and no access to other
  data, and its answer is displayed as plain text only (no HTML or Markdown,
  so no links or remote images that could leak data). AI provider errors are
  logged on the server; users only see safe, generic messages.
- Only one summary per document can run at a time, and the number of AI calls
  per summary is capped, to bound time and API cost.

> ⚠️ **No authentication yet.** DocuMind currently runs as a local, single-user
> app. Do not expose it to the internet: anyone who can reach it can upload,
> list and delete documents. Authentication and per-user ownership checks are
> required before any public deployment.

## License

[MIT](LICENSE)