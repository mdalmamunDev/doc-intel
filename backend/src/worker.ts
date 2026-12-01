import { createDocumentWorker } from "@/queue/processor";
import { ensureVectorSchema } from "@/db/prisma";
import { logger } from "@/utils/logger";

async function main() {
  await ensureVectorSchema();
  const worker = createDocumentWorker();
  logger.info("document processing worker started");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    await worker.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "worker failed to start");
  process.exit(1);
});
