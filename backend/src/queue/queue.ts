import { Queue, QueueEvents } from "bullmq";
import { createRedisConnection } from "@/db/redis";

export const DOCUMENT_QUEUE_NAME = "document-processing";

export interface DocumentJobData {
  documentId: string;
  reason: "upload" | "manual-reprocess" | "retry";
}

export const documentQueue = new Queue<DocumentJobData>(DOCUMENT_QUEUE_NAME, {
  connection: createRedisConnection(),
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 60 * 60 * 24, count: 1000 },
    removeOnFail: { age: 60 * 60 * 24 * 7 },
  },
});

export const documentQueueEvents = new QueueEvents(DOCUMENT_QUEUE_NAME, {
  connection: createRedisConnection(),
});

export async function enqueueDocumentProcessing(
  documentId: string,
  reason: DocumentJobData["reason"] = "upload",
) {
  return documentQueue.add(
    "process",
    { documentId, reason },
    { jobId: `${documentId}:${Date.now()}` },
  );
}
