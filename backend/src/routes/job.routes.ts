import { Router } from "express";
import { listJobs, getDocumentJobStatus, getQueueCounts } from "../controllers/job.controller";
import { asyncHandler } from "../utils/asyncHandler";

export const jobRouter = Router();

jobRouter.get("/", asyncHandler(listJobs));
jobRouter.get("/queue/counts", asyncHandler(getQueueCounts));
jobRouter.get("/:documentId", asyncHandler(getDocumentJobStatus));
