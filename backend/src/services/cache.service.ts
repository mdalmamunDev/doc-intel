import { redis } from "../db/redis";
import { logger } from "../utils/logger";

/**
 * Thin typed wrapper around Redis used for:
 *  - memoizing expensive pipeline steps (OCR output, LLM extraction) by file
 *    checksum, so re-uploading the same document or retrying a failed job
 *    never re-pays for OCR/LLM calls it already has the answer to;
 *  - short-TTL caching of read-heavy API responses (search, document list).
 *
 * Every key is namespaced so TTLs and invalidation stay predictable.
 */
const NAMESPACE = "docintel";

function key(...parts: string[]): string {
  return [NAMESPACE, ...parts].join(":");
}

export async function cacheGet<T>(namespacedKey: string): Promise<T | null> {
  const raw = await redis.get(namespacedKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    logger.warn({ err, namespacedKey }, "failed to parse cached value, treating as miss");
    return null;
  }
}

export async function cacheSet<T>(namespacedKey: string, value: T, ttlSeconds: number): Promise<void> {
  await redis.set(namespacedKey, JSON.stringify(value), "EX", ttlSeconds);
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await redis.del(keys);
}

/** get-or-compute helper: returns the cached value, or computes, caches, and
 * returns it. `compute` only runs on a cache miss. */
export async function cacheWrap<T>(
  namespacedKey: string,
  ttlSeconds: number,
  compute: () => Promise<T>,
): Promise<T> {
  const cached = await cacheGet<T>(namespacedKey);
  if (cached !== null) return cached;
  const value = await compute();
  await cacheSet(namespacedKey, value, ttlSeconds);
  return value;
}

export const cacheKeys = {
  ocrResult: (checksum: string) => key("ocr", checksum),
  extractionResult: (checksum: string) => key("extraction", checksum),
  documentDetail: (documentId: string) => key("document", documentId),
  searchResults: (queryHash: string) => key("search", queryHash),
  jobStatus: (documentId: string) => key("job-status", documentId),
};

export const cacheTtl = {
  ocrResult: 60 * 60 * 24 * 7, // OCR is deterministic per file -> cache for a week
  extractionResult: 60 * 60 * 24 * 7,
  documentDetail: 30,
  searchResults: 15,
  jobStatus: 5,
};

export async function invalidateDocumentCaches(documentId: string): Promise<void> {
  await cacheDel(cacheKeys.documentDetail(documentId), cacheKeys.jobStatus(documentId));
}
