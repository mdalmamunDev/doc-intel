import { PrismaClient } from "@prisma/client";
import fs from "node:fs";
import path from "node:path";
import { logger } from "@/utils/logger";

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
 * Applies docs/migration.sql idempotently. This covers the parts of the
 * schema Prisma's own migration engine does not model well (the `vector`
 * column type and its ANN index), so a fresh `docker compose up` or a plain
 * `prisma migrate deploy` both converge on the same database shape.
 */
export async function ensureVectorSchema(): Promise<void> {
  const sqlPath = path.resolve(__dirname, "../../../docs/migration.sql");
  if (!fs.existsSync(sqlPath)) {
    logger.warn({ sqlPath }, "migration.sql not found, skipping vector schema bootstrap");
    return;
  }
  const sql = fs.readFileSync(sqlPath, "utf-8");
  const statements = sql
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith("--"));

  for (const statement of statements) {
    try {
      await prisma.$executeRawUnsafe(statement);
    } catch (err) {
      logger.error({ err, statement: statement.slice(0, 80) }, "failed to apply vector schema statement");
      throw err;
    }
  }
  logger.info("vector schema bootstrap complete");
}
