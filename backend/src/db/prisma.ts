import { PrismaClient } from "@prisma/client";
import { logger } from "../utils/logger";

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma =
  global.__prisma ??
  new PrismaClient({
    log: [{ level: "warn", emit: "event" }, { level: "error", emit: "event" }],
  });

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}

prisma.$on("warn" as never, (e: unknown) => logger.warn(e, "prisma warning"));
prisma.$on("error" as never, (e: unknown) => logger.error(e, "prisma error"));

/**
 * Bootstraps the parts of the schema Prisma's migration engine does not
 * model natively (the pgvector extension and the `document_embeddings`
 * table + its ANN index — see docs/migration.sql, which mirrors this
 * verbatim for documentation). Kept inline (not read from docs/migration.sql
 * at runtime) so it has no dependency on that file being present in the
 * deployed artifact — the backend's Docker build context is `./backend`
 * only, which does not include the repo-root `docs/` directory.
 *
 * MUST run after `prisma migrate deploy` has created the `Document` table
 * (document_embeddings has a foreign key to it) — see the backend's
 * Dockerfile CMD and `npm run start`/`start:worker`, which run the Prisma
 * migration before starting the process that calls this.
 */
const VECTOR_SCHEMA_STATEMENTS = [
  `CREATE EXTENSION IF NOT EXISTS vector`,
  `CREATE TABLE IF NOT EXISTS document_embeddings (
    -- TEXT, not UUID: Prisma's "id String @id @default(uuid())" (used on
    -- every model here) generates a TEXT column holding a UUID-shaped
    -- string, not a native Postgres UUID column — a mismatched type here
    -- makes the foreign key constraint below fail to even be created.
    document_id TEXT PRIMARY KEY REFERENCES "Document"(id) ON DELETE CASCADE,
    embedding   vector(256) NOT NULL,
    text_snippet TEXT NOT NULL,
    model       TEXT NOT NULL DEFAULT 'local-hashing-v1',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS document_embeddings_ann_idx
    ON document_embeddings
    USING ivfflat (embedding vector_cosine_ops)
    WITH (lists = 100)`,
  `CREATE INDEX IF NOT EXISTS document_search_text_fts_idx
    ON "Document"
    USING GIN (to_tsvector('english', coalesce("searchText", '')))`,
];

export async function ensureVectorSchema(): Promise<void> {
  for (const statement of VECTOR_SCHEMA_STATEMENTS) {
    try {
      await prisma.$executeRawUnsafe(statement);
    } catch (err) {
      logger.error({ err, statement: statement.slice(0, 80) }, "failed to apply vector schema statement");
      throw err;
    }
  }
  logger.info("vector schema bootstrap complete");
}
