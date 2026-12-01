import { Request, Response } from "express";
import { z } from "zod";
import { JobStatus } from "@prisma/client";
import { prisma } from "../db/prisma";
import { documentQueue } from "../queue/queue";
import { NotFoundError } from "../utils/errors";

const listJobsQuerySchema = z.object({
  documentId: z.string().uuid().optional(),
  status: z.nativeEnum(JobStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Task 4 — processing status across all documents (or filtered to one),
 * backing the frontend's job monitor. */
export async function listJobs(req: Request, res: Response): Promise<void> {
  const params = listJobsQuerySchema.parse(req.query);
  const where = {
    ...(params.documentId ? { documentId: params.documentId } : {}),
    ...(params.status ? { status: params.status } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.processingJob.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      include: { document: { select: { originalFilename: true, status: true, fileType: true } } },
    }),
    prisma.processingJob.count({ where }),
  ]);

  res.json({ items, total, page: params.page, pageSize: params.pageSize });
}

export async function getDocumentJobStatus(req: Request, res: Response): Promise<void> {
  const { documentId } = req.params;
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    select: { id: true, status: true, errorMessage: true, updatedAt: true },
  });
  if (!document) throw new NotFoundError("Document", documentId);

  const jobs = await prisma.processingJob.findMany({
    where: { documentId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  res.json({ document, jobs });
}

/** Live BullMQ queue depth — useful for an ops dashboard / scaling signal. */
export async function getQueueCounts(_req: Request, res: Response): Promise<void> {
  const counts = await documentQueue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
  res.json(counts);
}
