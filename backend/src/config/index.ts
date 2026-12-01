import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_PATH: z.string().default("./storage/uploads"),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().default(50),

  PORT: z.coerce.number().default(4000),
  API_KEY: z.string().default("change-me-dev-api-key"),
  JWT_SECRET: z.string().default("change-me-super-secret"),
  CORS_ORIGIN: z.string().default("*"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().default(120),

  OCR_SERVICE_URL: z.string().default("http://localhost:8000"),
  OCR_MIN_CONFIDENCE: z.coerce.number().default(55),
  OCR_TIMEOUT_MS: z.coerce.number().default(60_000),

  LLM_PROVIDER: z.enum(["heuristic", "openai", "anthropic"]).default("heuristic"),
  LLM_API_KEY: z.string().optional().default(""),
  LLM_MODEL: z.string().default("gpt-4o-mini"),
  LLM_API_BASE_URL: z.string().default("https://api.openai.com/v1"),
  LLM_TIMEOUT_MS: z.coerce.number().default(30_000),
  LLM_MAX_RETRIES: z.coerce.number().default(2),

  EMBEDDINGS_PROVIDER: z.enum(["local", "openai"]).default("local"),
  EMBEDDINGS_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_DIM: z.coerce.number().default(256),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Invalid environment configuration");
}

export const config = {
  ...parsed.data,
  isProduction: parsed.data.NODE_ENV === "production",
  isTest: parsed.data.NODE_ENV === "test",
  maxUploadSizeBytes: parsed.data.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
};

export const SUPPORTED_MIME_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/tiff": "TIFF",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
  "application/vnd.ms-excel": "XLS",
  "text/csv": "CSV",
};
