import { Request, Response } from "express";
import { createHash } from "node:crypto";
import { z } from "zod";
import { DocumentStatus, FileType } from "@prisma/client";
import { prisma } from "../db/prisma";
import { storage } from "../services/storage.service";
import { detectFileType, assertWithinSizeLimit } from "../utils/fileguard";
import { enqueueDocumentProcessing } from "../queue/queue";
import { validateExtraction, requiresManualReview } from "../services/validation.service";
import { invalidateDocumentCaches, cacheWrap, cacheKeys, cacheTtl } from "../services/cache.service";
import { NotFoundError, ValidationFailedError } from "../utils/errors";
import { logger } from "../utils/logger";

export async function uploadDocuments(req: Request, res: Response): Promise<void> {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    throw new ValidationFailedError("No files were uploaded. Send one or more files as multipart/form-data under `files`.");
  }

  const results = await Promise.all(
    files.map(async (file) => {
      try {
        assertWithinSizeLimit(file.size);
        const fileType = detectFileType(file.buffer, file.mimetype, file.originalname);

        const existingByChecksum = await findByChecksum(file.buffer);
        if (existingByChecksum) {
          return {
            originalFilename: file.originalname,
            documentId: existingByChecksum.id,
            status: existingByChecksum.status,
            duplicateOfExistingUpload: true,
          };
        }

        const stored = await storage.save(file.buffer, file.originalname);
        const document = await prisma.document.create({
          data: {
            originalFilename: file.originalname,
            mimeType: file.mimetype,
            fileType,
            sizeBytes: file.size,
            storagePath: stored.storagePath,
            checksum: stored.checksum,
            status: "QUEUED",
          },
        });

        try {
          await enqueueDocumentProcessing(document.id, "upload");
        } catch (enqueueErr) {
          // The Document row already exists at this point — if we don't mark
          // it FAILED here, it's stuck in QUEUED forever with no job ever
          // created for it. Returning its real ID (with status FAILED, not a
          // generic REJECTED) means the user can recover it via
          // POST /:id/reprocess from the UI instead of it silently vanishing.
          const message = enqueueErr instanceof Error ? enqueueErr.message : String(enqueueErr);
          logger.error({ err: enqueueErr, documentId: document.id }, "failed to enqueue processing job after document creation");
          await prisma.document.update({ where: { id: document.id }, data: { status: "FAILED", errorMessage: message } });
          return { originalFilename: file.originalname, documentId: document.id, status: "FAILED" as const, error: message };
        }

        return { originalFilename: file.originalname, documentId: document.id, status: document.status, duplicateOfExistingUpload: false };
      } catch (err) {
        logger.warn({ err, filename: file.originalname }, "file rejected at upload");
        return {
          originalFilename: file.originalname,
          documentId: null,
          status: "REJECTED" as const,
          error: err instanceof Error ? err.message : "Unknown error",
        };
      }
    }),
  );

  res.status(201).json({ results });
}

async function findByChecksum(buffer: Buffer) {
  const checksum = createHash("sha256").update(buffer).digest("hex");
  return prisma.document.findFirst({ where: { checksum } });
}

const listQuerySchema = z.object({
  status: z.nativeEnum(DocumentStatus).optional(),
  fileType: z.nativeEnum(FileType).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export async function listDocuments(req: Request, res: Response): Promise<void> {
  const params = listQuerySchema.parse(req.query);
  const where = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.fileType ? { fileType: params.fileType } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.document.findMany({
      where,
      orderBy: { uploadedAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
      include: { extraction: { select: { invoiceNumber: true, supplierName: true, total: true, currency: true } } },
    }),
    prisma.document.count({ where }),
  ]);

  res.json({ items, total, page: params.page, pageSize: params.pageSize });
}

export async function getDocument(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const document = await cacheWrap(cacheKeys.documentDetail(id), cacheTtl.documentDetail, async () => {
    const doc = await prisma.document.findUnique({
      where: { id },
      include: {
        extraction: { include: { lineItems: true } },
        validationIssues: { orderBy: { createdAt: "desc" } },
        pages: { orderBy: { pageNumber: "asc" } },
        corrections: { orderBy: { correctedAt: "desc" } },
        crossChecksFrom: true,
        crossChecksTo: true,
        jobs: { orderBy: { createdAt: "desc" }, take: 10 },
      },
    });
    return doc;
  });

  if (!document) throw new NotFoundError("Document", id);
  res.json(document);
}

export async function reprocessDocument(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) throw new NotFoundError("Document", id);

  await prisma.document.update({ where: { id }, data: { status: "QUEUED", errorMessage: null } });
  await invalidateDocumentCaches(id);
  const job = await enqueueDocumentProcessing(id, "manual-reprocess");
  res.status(202).json({ documentId: id, jobId: job.id, status: "QUEUED" });
}

const correctionSchema = z.object({
  field: z.enum([
    "invoiceNumber",
    "invoiceDate",
    "supplierName",
    "customerName",
    "subtotal",
    "tax",
    "total",
    "currency",
  ]),
  newValue: z.union([z.string(), z.number()]).nullable(),
  correctedBy: z.string().optional(),
});

/** Manual corrections (Task 4 / Task 6): a human overrides one extracted
 * field. Writes an audit row, applies the change, and re-runs Task 3
 * validation so the document's review status reflects the corrected data. */
export async function correctDocument(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const input = correctionSchema.parse(req.body);

  const document = await prisma.document.findUnique({ where: { id }, include: { extraction: { include: { lineItems: true } } } });
  if (!document) throw new NotFoundError("Document", id);
  if (!document.extraction) {
    throw new ValidationFailedError("Document has no extraction yet; wait for processing to complete first.");
  }

  const oldValue = (document.extraction as unknown as Record<string, unknown>)[input.field];

  await prisma.$transaction([
    prisma.extraction.update({
      where: { documentId: id },
      data: { [input.field]: input.newValue },
    }),
    prisma.correction.create({
      data: {
        documentId: id,
        extractionId: document.extraction.id,
        field: input.field,
        oldValue: oldValue == null ? null : String(oldValue),
        newValue: input.newValue == null ? "" : String(input.newValue),
        correctedBy: input.correctedBy,
      },
    }),
  ]);

  const refreshed = await prisma.extraction.findUniqueOrThrow({ where: { documentId: id }, include: { lineItems: true } });
  await prisma.validationIssue.deleteMany({ where: { documentId: id } });
  const issues = await validateExtraction(id, {
    invoiceNumber: refreshed.invoiceNumber,
    invoiceDate: refreshed.invoiceDate,
    supplierName: refreshed.supplierName,
    customerName: refreshed.customerName,
    subtotal: refreshed.subtotal ? Number(refreshed.subtotal) : null,
    tax: refreshed.tax ? Number(refreshed.tax) : null,
    total: refreshed.total ? Number(refreshed.total) : null,
    currency: refreshed.currency,
    lineItems: refreshed.lineItems.map((li) => ({
      description: li.description,
      quantity: li.quantity ? Number(li.quantity) : null,
      unitPrice: li.unitPrice ? Number(li.unitPrice) : null,
      lineTotal: li.lineTotal ? Number(li.lineTotal) : null,
      confidence: li.confidence,
    })),
    fieldConfidence: (refreshed.fieldConfidence as Record<string, number>) ?? {},
  });
  if (issues.length > 0) {
    await prisma.validationIssue.createMany({ data: issues.map((i) => ({ ...i, documentId: id })) });
  }
  await prisma.document.update({
    where: { id },
    data: { status: requiresManualReview(issues) ? "NEEDS_REVIEW" : "COMPLETED" },
  });
  await invalidateDocumentCaches(id);

  res.json({ documentId: id, field: input.field, newValue: input.newValue, remainingIssues: issues.length });
}
