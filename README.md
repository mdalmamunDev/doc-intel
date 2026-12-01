# Document Intelligence System

An AI-powered system that ingests invoices, receipts, scanned documents, and spreadsheets (PDF, JPG,
PNG, TIFF, XLSX, XLS, CSV), extracts structured financial data, validates it, cross-checks it against
other documents, and makes it searchable through an API and a web UI.

See `docs/ARCHITECTURE.md` for the full design (diagram, database schema, security, scalability
rationale), `docs/EVALUATION.md` for measured extraction accuracy/performance, and
`docs/AI_PROMPTS.md` for the exact LLM prompt and AI-assisted-development disclosure.

## Screenshots

**Overview** — recent documents, their status, and live BullMQ queue depth:

![Overview page](md/s1.png)

**Document detail** — extracted fields with inline correction, line items, and Task 3 validation
issues (here, a deliberately inconsistent sample invoice correctly flagged as `NEEDS_REVIEW` with a
`TOTAL_MISMATCH` error and a low-confidence warning):

![Document detail page](md/s2.png)

## Stack

- **Backend API + worker**: Node.js, TypeScript, Express, Prisma, BullMQ (Redis-backed queue)
- **OCR microservice**: Python, FastAPI, Tesseract, OpenCV, PyMuPDF
- **Database**: PostgreSQL + pgvector
- **Cache / queue**: Redis
- **Frontend**: Next.js (App Router), TypeScript, Tailwind CSS
- **AI extraction**: pluggable — a built-in deterministic heuristic extractor (default, no API key
  needed) or a real LLM (OpenAI-compatible or Anthropic)

## Project layout

```
backend/        REST API + background worker (Tasks 2–5)
python-ocr/      OCR microservice (Task 1: scanned PDFs / images)
frontend/        Next.js web UI (Task 6)
docs/            Architecture, schema, evaluation report, AI prompt disclosure
eval/            Labeled sample dataset + evaluation results (Task 7)
docker-compose.yml   Spins up everything together
```

## Quick start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:4000 (send `x-api-key: <API_KEY from .env>`)
- OCR microservice: http://localhost:8000
- Postgres: localhost:5442 (user/pass `docintel`/`docintel`) — host port 5442, not the default 5432, since local dev machines commonly already have something bound to it; edit the port mapping in `docker-compose.yml` if 5442 also collides
- Redis: localhost:6399 (same reasoning — 6379 is the single most commonly already-bound dev port)

The backend and worker apply `docs/migration.sql` (pgvector extension + embedding table) idempotently
on startup, in addition to Prisma's own schema (applied via `prisma migrate deploy` — see below).

## Running without Docker (local development)

Prerequisites: Node.js 20+, Python 3.11+ with `tesseract-ocr` installed, PostgreSQL 15+ with the
`pgvector` extension available, Redis 7+.

```bash
# 1. Database + Redis (or run these two via `docker compose up postgres redis`)

# 2. Backend
cd backend
cp ../.env.example .env   # edit DATABASE_URL/REDIS_URL for your local setup
npm install
npm run prisma:migrate     # creates tables
npm run build && npm start # or `npm run dev` for hot reload
# In a second terminal, the worker:
npm run dev:worker

# 3. OCR microservice
cd python-ocr
python -m venv .venv && . .venv/Scripts/activate   # or source .venv/bin/activate on macOS/Linux
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# 4. Frontend
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

## Configuration

All configuration is environment-variable driven — see `.env.example` (root, shared by the backend)
and `frontend/.env.local.example`. Notably:

- `LLM_PROVIDER=heuristic|openai|anthropic` — see `docs/AI_PROMPTS.md` for why `heuristic` (a
  deterministic, dependency-free extractor) is the default, and what changes with a real LLM.
- `EMBEDDINGS_PROVIDER=local|openai` — same idea for semantic search.
- The frontend never receives the backend's API key directly: it calls its own `/api/proxy/*` route,
  which attaches `API_KEY` server-side. See `docs/ARCHITECTURE.md` > Security.

## Testing

```bash
# Backend: 34 tests — validation rules, the heuristic extractor, spreadsheet parsing,
# file-type sniffing, and the HTTP API (auth, upload, corrections, reprocessing)
cd backend && npm test

# OCR microservice: preprocessing, OCR, and API error handling
cd python-ocr && pip install -r requirements.txt && python -m pytest
```

## Evaluation (Task 7)

```bash
cd backend
npm run eval
```

Runs the real extraction pipeline against `eval/dataset/` (sample invoices + `ground_truth.json`) and
writes measured field-level accuracy, processing time, and success/failure rate to
`eval/results/REPORT.md`. The numbers currently committed in `docs/EVALUATION.md` come from an actual
run of this command against the sample dataset in this repo — see that file for the full report and
how to add your own documents.

## API overview

All routes below require header `x-api-key: <API_KEY>` except `/health*`.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/documents` | Upload one or more files (`multipart/form-data`, field `files`) |
| GET | `/api/documents` | List documents (filter by `status`, `fileType`; paginated) |
| GET | `/api/documents/:id` | Full document detail: extraction, line items, validation issues, pages, cross-checks, corrections |
| POST | `/api/documents/:id/reprocess` | Re-queue a failed or flagged document |
| PATCH | `/api/documents/:id/corrections` | Manually correct one extracted field |
| GET | `/api/jobs` | List processing jobs (filter by `documentId`, `status`) |
| GET | `/api/jobs/:documentId` | Document status + recent job attempts |
| GET | `/api/jobs/queue/counts` | Live BullMQ queue depth |
| GET | `/api/search` | `?q=&mode=keyword\|semantic\|hybrid&status=&fileType=&supplier=` |

## AI-assisted development

This project was built with substantial assistance from Claude (Anthropic). See
`docs/AI_PROMPTS.md` for the full disclosure and the exact runtime extraction prompt.
