import { Router } from "express";
import { prisma } from "../db/prisma";
import { redis } from "../db/redis";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

healthRouter.get("/ready", async (_req, res) => {
  const checks: Record<string, "ok" | "error"> = { database: "ok", redis: "ok" };
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    checks.database = "error";
  }
  try {
    await redis.ping();
  } catch {
    checks.redis = "error";
  }
  const healthy = Object.values(checks).every((v) => v === "ok");
  res.status(healthy ? 200 : 503).json({ status: healthy ? "ready" : "degraded", checks });
});
