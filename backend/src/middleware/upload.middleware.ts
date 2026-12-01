import multer from "multer";
import { config } from "../config";

/**
 * Buffers uploads in memory (bounded by MAX_UPLOAD_SIZE_MB) rather than
 * trusting the client's declared mimetype at the multer layer — the
 * authoritative type check happens in fileguard.detectFileType against the
 * actual file bytes once the buffer is in hand (see document.controller.ts).
 */
export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadSizeBytes,
    files: 20,
  },
});
