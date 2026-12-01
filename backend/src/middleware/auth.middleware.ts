import { NextFunction, Request, Response } from "express";
import { config } from "../config";
import { UnauthorizedError } from "../utils/errors";

/**
 * Simple shared-secret API key auth, sent as `x-api-key`. Good enough for an
 * internal/service-to-service API; swap for per-user JWT/OAuth if this ever
 * grows multi-tenant end-user auth (see ARCHITECTURE.md > Security).
 * Health checks are intentionally left unauthenticated for load balancers.
 */
export function apiKeyAuth(req: Request, _res: Response, next: NextFunction): void {
  if (req.path.startsWith("/health")) {
    next();
    return;
  }
  const provided = req.header("x-api-key");
  if (!provided || provided !== config.API_KEY) {
    next(new UnauthorizedError("Missing or invalid API key"));
    return;
  }
  next();
}
