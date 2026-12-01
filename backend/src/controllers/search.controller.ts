import { Request, Response } from "express";
import { z } from "zod";
import { DocumentStatus, FileType } from "@prisma/client";
import { searchDocuments } from "../services/search.service";

const searchQuerySchema = z.object({
  q: z.string().trim().max(500).optional(),
  mode: z.enum(["keyword", "semantic", "hybrid"]).optional(),
  status: z.nativeEnum(DocumentStatus).optional(),
  fileType: z.nativeEnum(FileType).optional(),
  supplier: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Task 5 — keyword-based filtering and semantic search over processed
 * documents. See search.service.ts for how `mode` is resolved. */
export async function search(req: Request, res: Response): Promise<void> {
  const params = searchQuerySchema.parse(req.query);
  const response = await searchDocuments({
    query: params.q,
    mode: params.mode,
    filters: { status: params.status, fileType: params.fileType, supplierName: params.supplier },
    page: params.page,
    pageSize: params.pageSize,
  });
  res.json(response);
}
