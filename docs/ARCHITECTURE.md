# Architecture

## System diagram

```mermaid
flowchart LR
    subgraph Client
        FE[Next.js frontend]
    end

    subgraph API_Tier["Backend (Node.js / TypeScript / Express)"]
        API[REST API]
        WORKER[BullMQ worker]
    end

    subgraph Data
        PG[(PostgreSQL + pgvector)]
        REDIS[(Redis)]
        FS[(File storage\nlocal disk / S3)]
    end

    OCR[Python OCR service\nFastAPI + Tesseract + PyMuPDF]
    LLM[LLM API\nOpenAI-compatible / Anthropic\nor built-in heuristic extractor]

    FE -->|"/api/proxy/* (BFF, attaches API key server-side)"| API
    API -->|enqueue job| REDIS
    REDIS -->|BullMQ| WORKER
    API --> PG
    API --> FS
    WORKER --> PG
    WORKER --> FS
    WORKER -->|scanned PDFs / images| OCR
    WORKER -->|invoice field extraction| LLM
    WORKER -->|cache OCR & LLM results, cache reads| REDIS
    API -->|cached reads| REDIS
```

## Why these pieces

| Concern | Choice | Why |
|---|---|---|
| API runtime | Node.js + Express + TypeScript | Lightweight, same language as the frontend, first-class libraries for PDF/spreadsheet parsing and streaming uploads. |
| Background processing | BullMQ (Redis-backed) | Durable, retryable, concurrency-controlled job queue; Redis is already needed for caching, so no extra infrastructure. |
| OCR | A separate Python/FastAPI service (Tesseract + OpenCV + PyMuPDF) | Python has the strongest OCR/image-processing ecosystem; isolating it as its own service means the Node process never blocks on CPU-heavy OCR, and it can be scaled independently (more OCR replicas without touching the API). |
| Database | PostgreSQL + pgvector | One database for both relational data (documents, extractions, validation issues, jobs) and vector similarity search (`document_embeddings`), avoiding a separate vector DB for this project's scale. Prisma gives a typed schema + migrations for everything except the `vector` column, which is bootstrapped via `docs/migration.sql` (see `src/db/prisma.ts#ensureVectorSchema`). |
| Caching | Redis | (1) Memoizes OCR and LLM extraction results by file checksum — reprocessing or retrying never re-pays for OCR/LLM calls on the same bytes. (2) Short-TTL cache for document detail and search responses to absorb read-heavy/polling traffic (the jobs page polls every few seconds). See `src/services/cache.service.ts`. |
| LLM extraction | Pluggable: `heuristic` (default) / `openai` / `anthropic` | The heuristic (regex/rule-based) extractor requires no API key and is fully deterministic, so the system, its tests, and the evaluation script all run end-to-end with zero external dependencies. Setting `LLM_PROVIDER=openai` or `anthropic` swaps in a real LLM call for materially better accuracy on messy, real-world layouts — any LLM failure gracefully degrades back to the heuristic extractor rather than failing the document. See `src/services/extraction.service.ts`. |
| Semantic search embeddings | Pluggable: local hashing embedding (default) / OpenAI | Same reasoning as above — a deterministic local embedding keeps semantic search demonstrably working without an API key; `EMBEDDINGS_PROVIDER=openai` upgrades to real embedding quality. |
| Frontend | Next.js (App Router) | Server Components for read-heavy pages (fast, no client-side waterfall), Client Components where interactivity is needed (upload, job polling, inline corrections). |

## Security

- **File validation is byte-level, not trust-based.** `src/utils/fileguard.ts` sniffs magic bytes to determine the real file type — a renamed executable served with a spoofed `Content-Type: image/png` is rejected even though the client claims it's an image.
- **Path traversal protection.** Uploaded filenames are sanitized (`sanitizeFilename`) and files are stored under a generated UUID directory, never under a path derived solely from user input.
- **API key auth** (`x-api-key`) on every `/api/*` route; health checks are intentionally left open for load balancers.
- **The browser never holds a backend credential.** The frontend calls its own `/api/proxy/*` route (a BFF), which attaches the real `API_KEY` server-side (`API_BASE_URL`/`API_KEY` are plain, non-`NEXT_PUBLIC_` env vars). See `frontend/app/api/proxy/[...path]/route.ts`.
- **Rate limiting** on all API routes, with a stricter limit on uploads specifically (heavier: disk I/O + a queued job each).
- **`helmet`** for standard HTTP security headers, strict CORS origin allowlist.
- **Input validation** with `zod` on every request body/query before it touches business logic.
- **Least-privilege file permissions** on stored uploads (`0o600`).
- Not implemented but noted as the natural next step for a multi-tenant deployment: per-user auth (JWT/OAuth) instead of a single shared API key, and envelope encryption of files at rest.

## Processing pipeline (Tasks 1–3)

`src/pipeline/documentPipeline.ts` is the single orchestrator, run by the BullMQ worker for both first-time uploads and manual reprocessing:

1. **Extract raw content** (Task 1) — dispatches on file type:
   - PDF: extract the embedded text layer per page (`pdf.service.ts`); if the average text per page is too low (a scanned PDF with no real text layer), fall back to rasterizing each page and OCR'ing it via the Python service.
   - JPG/PNG/TIFF: OCR directly (multi-frame TIFFs are OCR'd frame-by-frame).
   - XLSX/XLS/CSV: parsed uniformly via SheetJS (`sheet.service.ts`), every sheet, every row, stored as `SpreadsheetRow` rows.
   - Corrupted/unreadable files surface a clear error and the document is marked `FAILED` (never crash the worker process).
2. **AI extraction** (Task 2) — the combined page text is sent to the configured extractor (`extraction.service.ts`), returning the canonical invoice schema with `null` for anything not confidently found, plus a per-field confidence map.
3. **Validation** (Task 3) — business rules in `validation.service.ts`: missing required fields, invalid numeric values, `subtotal + tax == total` and `line items sum == subtotal` consistency checks (within a cent of tolerance), per-line `quantity × unitPrice == lineTotal`, low-confidence fields, and duplicate invoice numbers against everything else in the database. Any `ERROR`-severity issue routes the document to `NEEDS_REVIEW` instead of `COMPLETED`.
4. **Cross verification** (scenario requirement: "pdf-pdf cross verification, pdf-excel cross verification") — `crossVerification.service.ts` looks for other documents (PDFs or spreadsheet rows, matched via an indexed `invoiceNumberHint` column) claiming the same invoice number and compares subtotal/tax/total, recording a `CrossVerification` row and a `WARNING` validation issue on any mismatch.
5. **Search indexing** — the full extracted text is both stored for Postgres full-text search and embedded for semantic search (`embedding.service.ts`).

Every step is idempotent (upserts/deletes-then-recreates), so reprocessing a document never leaves duplicate rows.

## Database schema

See `backend/prisma/schema.prisma` for the authoritative schema and `docs/migration.sql` for the pgvector bootstrap. Summary:

- `Document` — one row per uploaded file: type, storage path, checksum (duplicate-upload detection), status, denormalized `searchText` for full-text search.
- `Page` — per-page raw text + OCR confidence + extraction method, for PDFs/images.
- `SpreadsheetRow` — per-row parsed data (JSON) for XLSX/XLS/CSV, with an indexed `invoiceNumberHint` for fast cross-verification lookups.
- `Extraction` (1:1 with Document) + `LineItem` (1:many) — Task 2's structured output.
- `ValidationIssue` — Task 3's findings, severity-tagged.
- `CrossVerification` — pairwise cross-document consistency checks.
- `Correction` — audit trail of manual field edits from the review UI.
- `ProcessingJob` — persisted mirror of BullMQ job attempts/outcomes, for the jobs dashboard and history.
- `document_embeddings` (raw SQL table, not a Prisma model) — one pgvector embedding per document for semantic search.

## Scalability & reliability notes

- The API and the worker are **separate processes** (`dist/index.js` vs `dist/worker.js`), scaled independently — add more worker replicas to absorb an OCR/LLM-heavy backlog without touching API capacity.
- BullMQ jobs use exponential backoff and 3 attempts by default; failed jobs are retained and visible via `GET /api/jobs` for manual reprocessing (Task 4).
- OCR and LLM results are memoized by file checksum, so retries and duplicate uploads are cheap.
- The OCR microservice caps PDF page count (1200) and downscales oversized images to bound worst-case latency on the "~1000 page PDF" scenario in the brief.
- Keyword search uses a GIN index over `to_tsvector`; semantic search uses an `ivfflat` pgvector index — both scale to large corpora better than a naive `LIKE`/linear scan.
