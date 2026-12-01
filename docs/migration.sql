-- Bootstrap SQL for the parts of the schema Prisma does not manage natively
-- (the pgvector extension and the embedding table + its ANN index).
--
-- This file is:
--   1. Mounted into the Postgres container at /docker-entrypoint-initdb.d so it
--      runs once when the data volume is first created, AND
--   2. Re-applied idempotently by the backend on startup (see src/db/prisma.ts
--      -> ensureVectorSchema()), so `docker compose up` on an existing volume,
--      or a fresh `prisma migrate deploy`, both end up with the same schema.
--
-- Everything below is safe to run multiple times.

CREATE EXTENSION IF NOT EXISTS vector;

-- One embedding per document, used for semantic search (see search.service.ts).
-- The dimension must match EMBEDDING_DIM in .env (default 256 for the local
-- hashing embedding fallback; 1536 if EMBEDDINGS_PROVIDER=openai with
-- text-embedding-3-small).
CREATE TABLE IF NOT EXISTS document_embeddings (
  document_id UUID PRIMARY KEY REFERENCES "Document"(id) ON DELETE CASCADE,
  embedding   vector(256) NOT NULL,
  text_snippet TEXT NOT NULL,
  model       TEXT NOT NULL DEFAULT 'local-hashing-v1',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Approximate nearest-neighbour index for cosine similarity search.
-- ivfflat needs rows in the table to build well; it is still valid (just an
-- unoptimized flat scan) on an empty/small table, which is fine for dev.
CREATE INDEX IF NOT EXISTS document_embeddings_ann_idx
  ON document_embeddings
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

-- Full-text search index to back keyword search over extracted document text.
CREATE INDEX IF NOT EXISTS document_search_text_fts_idx
  ON "Document"
  USING GIN (to_tsvector('english', coalesce("searchText", '')));
