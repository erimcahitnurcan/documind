# Changelog

## 1.0.0 — 2026-12-08

First complete release: a local, single-user AI document assistant.

### Security
- `proxy.ts` answers only `localhost`, `127.0.0.1`, `[::1]` and hosts in
  `ALLOWED_HOSTS` (blocks DNS rebinding) and rejects cross-site `POST` /
  `DELETE` requests (CSRF).
- Security headers on every response (CSP `frame-ancestors 'none'`,
  `X-Frame-Options`, `Referrer-Policy`, `nosniff`); `X-Powered-By` removed.
- Uploaded PDFs are served with `Content-Security-Policy: sandbox`.
- `SECURITY.md` with private vulnerability reporting.

### Added
- README: architecture diagram, screenshots and a Limitations section.

## Development history

Each phase was merged through its own pull request.

| Phase | Change |
| ----- | ------ |
| 1 | Project setup: Next.js, TypeScript, Tailwind, validated environment |
| 2 | PDF upload (signature check, size limit, full parse) and document library |
| 3 | PDF preview with PDF.js and page counts |
| 4 | AI summaries with Claude and Ollama behind one provider interface |
| 5 | Chat with the PDF and clickable, server-verified page citations |
| 6 | Hybrid semantic search: multilingual embeddings + FTS5, fused with RRF (60/60 on the retrieval test set) |
| — | Vitest test suite and GitHub Actions CI |
| 7 | Docker image (standalone, non-root) and Compose with Ollama |
| 8 | Streaming chat answers with a Stop button |
