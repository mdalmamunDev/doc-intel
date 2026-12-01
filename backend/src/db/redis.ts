import IORedis, { Redis } from "ioredis";
import { config } from "../config";
import { logger } from "../utils/logger";

/**
 * A single shared ioredis connection used both as the BullMQ driver and as
 * the cache backend (see services/cache.service.ts). BullMQ requires
 * `maxRetriesPerRequest: null` on any connection it manages.
 */
export function createRedisConnection(): Redis {
  const connection = new IORedis(config.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });

  connection.on("error", (err) => logger.error({ err }, "redis connection error"));
  return connection;
}

export const redis = createRedisConnection();
