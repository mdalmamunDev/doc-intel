-- DOCUMENTATION COPY. This is a reference snapshot of the schema bootstrap
-- SQL for the parts Prisma's migration engine does not manage natively (the
-- pgvector extension and the embedding table + its ANN index) — included
-- for the "database schema" deliverable, so the full schema is readable in
-- one place without needing to run anything.
--
-- The SQL Claude actually executes at runtime is inlined in
-- backend/src/db/prisma.ts (ensureVectorSchema(), kept in sync with this
-- file by hand) rather than read from this path, because:
--   1. It must run AFTER `prisma migrate deploy` has created the "Document"
--      table (document_embeddings has a foreign key to it) — running this
--      as a Postgres docker-entrypoint-initdb.d script, as an earlier
--      version of this project did, runs it during Postgres's own
--      first-time initialization, before the "Document" table exists at
--      all, and fails with `relation "Document" does not exist`.
--   2. The backend's Docker build context is `./backend` only, which does
--      not include this repo-root `docs/` directory.
--
-- See backend/Dockerfile and the `start`/`start:worker` npm scripts for the
-- actual startup order: `prisma migrate deploy` (applies
-- backend/prisma/migrations/, creating "Document" and everything else) runs
-- before the Node process (which calls ensureVectorSchema()) starts.
--
-- Everything below is safe to run multiple times.

CREATE EXTENSION IF NOT EXISTS vector;

-- One embedding per document, used for semantic search (see search.service.ts).
-- The dimension must match EMBEDDING_DIM in .env (default 256 for the local
-- hashing embedding fallback; 1536 if EMBEDDINGS_PROVIDER=openai with
-- text-embedding-3-small).
CREATE TABLE IF NOT EXISTS document_embeddings (
  -- TEXT, not UUID: Prisma's "id String @id @default(uuid())" generates a
  -- TEXT column holding a UUID-shaped string, not a native Postgres UUID
  -- column (a type mismatch here makes the foreign key fail to be created).
  document_id TEXT PRIMARY KEY REFERENCES "Document"(id) ON DELETE CASCADE,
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
