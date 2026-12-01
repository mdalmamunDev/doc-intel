import { Job, Worker } from "bullmq";
import { createRedisConnection } from "@/db/redis";
import { DOCUMENT_QUEUE_NAME, DocumentJobData } from "@/queue/queue";
import { runDocumentPipeline } from "@/pipeline/documentPipeline";
import { prisma } from "@/db/prisma";
import { logger } from "@/utils/logger";

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 4);

async function recordJobStart(job: Job<DocumentJobData>) {
  await prisma.processingJob.create({
    data: {
      documentId: job.data.documentId,
      bullJobId: job.id,
      type: job.data.reason === "upload" ? "PROCESS_DOCUMENT" : "REPROCESS_DOCUMENT",
      status: "ACTIVE",
      attempts: job.attemptsMade + 1,
      startedAt: new Date(),
    },
  });
}

async function recordJobOutcome(job: Job<DocumentJobData>, status: "COMPLETED" | "FAILED", error?: string) {
  await prisma.processingJob.updateMany({
    where: { bullJobId: job.id, documentId: job.data.documentId },
    data: { status, error: error ?? null, finishedAt: new Date(), attempts: job.attemptsMade + 1 },
  });
}

export function createDocumentWorker(): Worker<DocumentJobData> {
  const worker = new Worker<DocumentJobData>(
    DOCUMENT_QUEUE_NAME,
    async (job) => {
      logger.info({ jobId: job.id, documentId: job.data.documentId, reason: job.data.reason }, "processing job started");
      await recordJobStart(job);
      await runDocumentPipeline(job.data.documentId);
    },
    { connection: createRedisConnection(), concurrency: CONCURRENCY },
  );

  worker.on("completed", async (job) => {
    await recordJobOutcome(job, "COMPLETED");
    logger.info({ jobId: job.id, documentId: job.data.documentId }, "processing job completed");
  });

  worker.on("failed", async (job, err) => {
    if (!job) return;
    await recordJobOutcome(job, "FAILED", err.message);
    logger.error({ jobId: job.id, documentId: job.data.documentId, err }, "processing job failed");
  });

  return worker;
}
