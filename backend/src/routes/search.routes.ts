import { Router } from "express";
import { search } from "../controllers/search.controller";
import { asyncHandler } from "../utils/asyncHandler";

export const searchRouter = Router();

searchRouter.get("/", asyncHandler(search));
