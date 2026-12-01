import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { config } from "@/config";
import { logger } from "@/utils/logger";
import { ensureVectorSchema } from "@/db/prisma";
import { apiKeyAuth } from "@/middleware/auth.middleware";
import { apiRateLimiter } from "@/middleware/rateLimit.middleware";
import { errorHandler, notFoundHandler } from "@/middleware/error.middleware";
import { documentRouter } from "@/routes/document.routes";
import { jobRouter } from "@/routes/job.routes";
import { searchRouter } from "@/routes/search.routes";
import { healthRouter } from "@/routes/health.routes";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: config.CORS_ORIGIN, credentials: true }));
  app.use(express.json({ limit: "2mb" }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false } }));

  app.use("/health", healthRouter);
  app.use(apiRateLimiter);
  app.use(apiKeyAuth);

  app.use("/api/documents", documentRouter);
  app.use("/api/jobs", jobRouter);
  app.use("/api/search", searchRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

async function main() {
  await ensureVectorSchema();
  const app = createApp();
  app.listen(config.PORT, () => {
    logger.info(`API listening on :${config.PORT} (${config.NODE_ENV})`);
  });
}

if (require.main === module) {
  main().catch((err) => {
    logger.error({ err }, "API failed to start");
    process.exit(1);
  });
}
