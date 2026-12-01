import { createHash } from "node:crypto";
import { DocumentStatus, FileType, Prisma } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { cacheWrap, cacheKeys, cacheTtl } from "@/services/cache.service";
import { semanticSearch } from "@/services/embedding.service";

export type SearchMode = "keyword" | "semantic" | "hybrid";

export interface SearchFilters {
  status?: DocumentStatus;
  fileType?: FileType;
  supplierName?: string;
}

export interface SearchParams {
  query?: string;
  mode?: SearchMode;
  filters?: SearchFilters;
  page?: number;
  pageSize?: number;
}

export interface SearchResultItem {
  documentId: string;
  originalFilename: string;
  status: DocumentStatus;
  fileType: FileType;
  supplierName: string | null;
  invoiceNumber: string | null;
  total: number | null;
  score: number; // higher = more relevant, normalized across modes
  matchType: "keyword" | "semantic";
  snippet: string | null;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  page: number;
  pageSize: number;
}

const DEFAULT_PAGE_SIZE = 20;

async function rawKeywordMatches(query: string, limit: number): Promise<Array<{ id: string; rank: number }>> {
  return prisma.$queryRawUnsafe<Array<{ id: string; rank: number }>>(
    `SELECT id, ts_rank(to_tsvector('english', coalesce("searchText", '')), plainto_tsquery('english', $1)) AS rank
     FROM "Document"
     WHERE to_tsvector('english', coalesce("searchText", '')) @@ plainto_tsquery('english', $1)
     ORDER BY rank DESC
     LIMIT $2`,
    query,
    limit,
  );
}

function buildWhere(filters?: SearchFilters, ids?: string[]): Prisma.DocumentWhereInput {
  return {
    ...(ids ? { id: { in: ids } } : {}),
    ...(filters?.status ? { status: filters.status } : {}),
    ...(filters?.fileType ? { fileType: filters.fileType } : {}),
    ...(filters?.supplierName
      ? { extraction: { supplierName: { contains: filters.supplierName, mode: "insensitive" } } }
      : {}),
  };
}

async function hydrate(ids: string[]) {
  const docs = await prisma.document.findMany({
    where: { id: { in: ids } },
    include: { extraction: true },
  });
  return new Map(docs.map((d) => [d.id, d]));
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "object" && v !== null && "toNumber" in (v as object) ? (v as { toNumber(): number }).toNumber() : Number(v);
  return Number.isFinite(n) ? n : null;
}

async function keywordSearch(params: SearchParams, limit: number): Promise<SearchResultItem[]> {
  if (!params.query) {
    const docs = await prisma.document.findMany({
      where: buildWhere(params.filters),
      include: { extraction: true },
      orderBy: { uploadedAt: "desc" },
      take: limit,
    });
    return docs.map((d) => toResultItem(d, 1, "keyword", null));
  }

  const matches = await rawKeywordMatches(params.query, limit * 3);
  if (matches.length === 0) return [];
  const filtered = await prisma.document.findMany({
    where: buildWhere(params.filters, matches.map((m) => m.id)),
    include: { extraction: true },
  });
  const rankById = new Map(matches.map((m) => [m.id, Number(m.rank)]));
  return filtered
    .map((d) => toResultItem(d, rankById.get(d.id) ?? 0, "keyword", null))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

async function semanticSearchDocuments(params: SearchParams, limit: number): Promise<SearchResultItem[]> {
  if (!params.query) return [];
  const matches = await semanticSearch(params.query, limit * 3);
  if (matches.length === 0) return [];
  const hydrated = await hydrate(matches.map((m) => m.documentId));
  const filterWhere = buildWhere(params.filters);
  const results: SearchResultItem[] = [];
  for (const match of matches) {
    const doc = hydrated.get(match.documentId);
    if (!doc) continue;
    if (params.filters?.status && doc.status !== params.filters.status) continue;
    if (params.filters?.fileType && doc.fileType !== params.filters.fileType) continue;
    if (
      params.filters?.supplierName &&
      !doc.extraction?.supplierName?.toLowerCase().includes(params.filters.supplierName.toLowerCase())
    ) {
      continue;
    }
    // Cosine distance in [0, 2] -> similarity score in [0, 1], higher is better.
    const score = 1 - match.distance / 2;
    results.push(toResultItem(doc, score, "semantic", match.textSnippet));
  }
  void filterWhere;
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

function toResultItem(
  doc: Prisma.DocumentGetPayload<{ include: { extraction: true } }>,
  score: number,
  matchType: "keyword" | "semantic",
  snippet: string | null,
): SearchResultItem {
  return {
    documentId: doc.id,
    originalFilename: doc.originalFilename,
    status: doc.status,
    fileType: doc.fileType,
    supplierName: doc.extraction?.supplierName ?? null,
    invoiceNumber: doc.extraction?.invoiceNumber ?? null,
    total: toNum(doc.extraction?.total),
    score,
    matchType,
    snippet: snippet ?? doc.searchText?.slice(0, 240) ?? null,
  };
}

/**
 * Task 5 — Database and Search. `keyword` uses Postgres full-text search
 * (tsvector/GIN index, see docs/migration.sql) over the denormalized
 * searchText column; `semantic` uses pgvector cosine-similarity nearest
 * neighbours (see embedding.service.ts); `hybrid` merges both, deduping by
 * document and keeping the better-ranked occurrence. Results are cached per
 * distinct query for a few seconds to absorb duplicate requests (e.g. the
 * frontend re-querying on every keystroke) without hammering Postgres.
 */
export async function searchDocuments(params: SearchParams): Promise<SearchResponse> {
  const page = params.page ?? 1;
  const pageSize = params.pageSize ?? DEFAULT_PAGE_SIZE;
  const mode = params.mode ?? (params.query ? "hybrid" : "keyword");
  const cacheKey = cacheKeys.searchResults(
    createHash("sha1").update(JSON.stringify({ ...params, mode, page, pageSize })).digest("hex"),
  );

  return cacheWrap(cacheKey, cacheTtl.searchResults, async () => {
    let items: SearchResultItem[];

    if (mode === "keyword") {
      items = await keywordSearch(params, pageSize * page);
    } else if (mode === "semantic") {
      items = await semanticSearchDocuments(params, pageSize * page);
    } else {
      const [kw, sem] = await Promise.all([
        keywordSearch(params, pageSize * page),
        semanticSearchDocuments(params, pageSize * page),
      ]);
      const merged = new Map<string, SearchResultItem>();
      for (const item of [...kw, ...sem]) {
        const existing = merged.get(item.documentId);
        if (!existing || item.score > existing.score) merged.set(item.documentId, item);
      }
      items = Array.from(merged.values()).sort((a, b) => b.score - a.score);
    }

    const start = (page - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      total: items.length,
      page,
      pageSize,
    };
  });
}
