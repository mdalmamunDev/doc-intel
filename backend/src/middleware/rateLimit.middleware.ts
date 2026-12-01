import rateLimit from "express-rate-limit";
import { config } from "../config";

export const apiRateLimiter = rateLimit({
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  max: config.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many requests, slow down." } },
});

// Uploads are heavier (disk + a queue job each) so they get a stricter limit.
export const uploadRateLimiter = rateLimit({
  windowMs: config.RATE_LIMIT_WINDOW_MS,
  max: Math.max(5, Math.floor(config.RATE_LIMIT_MAX / 4)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many uploads, slow down." } },
});
