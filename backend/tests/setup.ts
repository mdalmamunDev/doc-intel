process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://docintel:docintel@localhost:5432/docintel_test?schema=public";
process.env.REDIS_URL ??= "redis://localhost:6379";
process.env.API_KEY ??= "test-api-key";
process.env.JWT_SECRET ??= "test-secret";
process.env.LLM_PROVIDER ??= "heuristic";
process.env.EMBEDDINGS_PROVIDER ??= "local";
