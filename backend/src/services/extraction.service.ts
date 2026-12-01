import { config } from "@/config";
import { cacheGet, cacheSet, cacheKeys, cacheTtl } from "@/services/cache.service";
import { heuristicExtract } from "@/services/llm/heuristicExtractor";
import { callOpenAiExtraction } from "@/services/llm/openaiClient";
import { callAnthropicExtraction } from "@/services/llm/anthropicClient";
import { invoiceExtractionSchema, InvoiceExtraction } from "@/schemas/invoice.schema";
import { logger } from "@/utils/logger";

export interface ExtractionOutcome {
  data: InvoiceExtraction;
  method: string;
  rawOutput: unknown;
}

async function withRetries<T>(fn: () => Promise<T>, retries: number): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
  }
  throw lastErr;
}

/**
 * The actual extraction logic, with no cache/Redis dependency — kept
 * separate so scripts/evaluate.ts (Task 7) can run extraction accuracy
 * evaluation standalone against a labeled dataset without any
 * infrastructure (Postgres/Redis) running.
 */
export async function computeExtraction(documentText: string): Promise<ExtractionOutcome> {
  if (config.LLM_PROVIDER === "heuristic" || !config.LLM_API_KEY) {
    return { data: heuristicExtract(documentText), method: "heuristic", rawOutput: null };
  }

  try {
    const caller = config.LLM_PROVIDER === "openai" ? callOpenAiExtraction : callAnthropicExtraction;
    const { raw, content } = await withRetries(() => caller(documentText), config.LLM_MAX_RETRIES);
    const parsed = JSON.parse(content);
    const validated = invoiceExtractionSchema.parse(parsed);
    return { data: validated, method: config.LLM_PROVIDER, rawOutput: raw };
  } catch (err) {
    logger.error({ err }, "LLM extraction failed after retries, falling back to heuristic extractor");
    return {
      data: heuristicExtract(documentText),
      method: "heuristic-fallback",
      rawOutput: { fallbackReason: err instanceof Error ? err.message : String(err) },
    };
  }
}

/**
 * Task 2 entry point used by the processing pipeline. Results are memoized
 * by file checksum (an identical document re-uploaded, or a failed job
 * retried, never re-pays for an LLM call). Any LLM failure degrades to the
 * deterministic heuristic extractor rather than failing the whole document
 * — Task 3's validation rules will flag the resulting low-confidence fields
 * for manual review anyway.
 */
export async function extractInvoiceData(documentText: string, checksum: string): Promise<ExtractionOutcome> {
  const cacheKey = cacheKeys.extractionResult(checksum);
  const cached = await cacheGet<ExtractionOutcome>(cacheKey);
  if (cached) {
    logger.debug({ checksum }, "extraction cache hit");
    return cached;
  }

  const outcome = await computeExtraction(documentText);
  await cacheSet(cacheKey, outcome, cacheTtl.extractionResult);
  return outcome;
}
