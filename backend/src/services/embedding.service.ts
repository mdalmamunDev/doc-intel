import { config } from "../config";
import { prisma } from "../db/prisma";
import { AppError } from "../utils/errors";
import { logger } from "../utils/logger";

/**
 * Deterministic, dependency-free embedding used when EMBEDDINGS_PROVIDER=local
 * (the default): a hashed bag-of-words vector, L2-normalized so cosine
 * similarity behaves sensibly. It won't match OpenAI/BERT-quality semantics,
 * but it is enough to demonstrate real nearest-neighbour semantic search
 * end-to-end with zero external dependencies or API keys, which matters for
 * this system to be runnable/testable offline. Swap EMBEDDINGS_PROVIDER=openai
 * for production-grade semantic search.
 */
function hashToken(token: string): number {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function localHashingEmbedding(text: string, dim: number = config.EMBEDDING_DIM): number[] {
  const vector = new Array(dim).fill(0);
  const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const token of tokens) {
    vector[hashToken(token) % dim] += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

async function openAiEmbedding(text: string): Promise<number[]> {
  const res = await fetch(`${config.LLM_API_BASE_URL}/embeddings`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.LLM_API_KEY}` },
    body: JSON.stringify({ model: config.EMBEDDINGS_MODEL, input: text.slice(0, 8000) }),
  });
  if (!res.ok) {
    throw new AppError(`Embeddings API responded ${res.status}`, 502, "EMBEDDINGS_API_ERROR");
  }
  const json = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return json.data[0].embedding;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  if (config.EMBEDDINGS_PROVIDER === "openai" && config.LLM_API_KEY) {
    try {
      return await openAiEmbedding(text);
    } catch (err) {
      logger.error({ err }, "OpenAI embeddings call failed, falling back to local hashing embedding");
    }
  }
  return localHashingEmbedding(text);
}

function toVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

export async function upsertDocumentEmbedding(documentId: string, text: string): Promise<void> {
  const snippet = text.slice(0, 500);
  const embedding = await generateEmbedding(text);
  await prisma.$executeRawUnsafe(
    `INSERT INTO document_embeddings (document_id, embedding, text_snippet, model)
     VALUES ($1, $2::vector, $3, $4)
     ON CONFLICT (document_id) DO UPDATE SET embedding = $2::vector, text_snippet = $3, model = $4, created_at = now()`,
    documentId,
    toVectorLiteral(embedding),
    snippet,
    config.EMBEDDINGS_PROVIDER === "openai" ? config.EMBEDDINGS_MODEL : "local-hashing-v1",
  );
}

export interface SemanticMatch {
  documentId: string;
  distance: number;
  textSnippet: string;
}

export async function semanticSearch(queryText: string, limit = 10): Promise<SemanticMatch[]> {
  const embedding = await generateEmbedding(queryText);
  const rows = await prisma.$queryRawUnsafe<Array<{ document_id: string; distance: number; text_snippet: string }>>(
    `SELECT document_id, text_snippet, embedding <=> $1::vector AS distance
     FROM document_embeddings
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    toVectorLiteral(embedding),
    limit,
  );
  return rows.map((r) => ({ documentId: r.document_id, distance: Number(r.distance), textSnippet: r.text_snippet }));
}
