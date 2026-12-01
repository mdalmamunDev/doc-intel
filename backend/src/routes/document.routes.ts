import { Router } from "express";
import { uploadMiddleware } from "../middleware/upload.middleware";
import { uploadRateLimiter } from "../middleware/rateLimit.middleware";
import { uploadDocuments, listDocuments, getDocument, reprocessDocument, correctDocument } from "../controllers/document.controller";
import { asyncHandler } from "../utils/asyncHandler";

export const documentRouter = Router();

documentRouter.post("/", uploadRateLimiter, uploadMiddleware.array("files", 20), asyncHandler(uploadDocuments));
documentRouter.get("/", asyncHandler(listDocuments));
documentRouter.get("/:id", asyncHandler(getDocument));
documentRouter.post("/:id/reprocess", asyncHandler(reprocessDocument));
documentRouter.patch("/:id/corrections", asyncHandler(correctDocument));
