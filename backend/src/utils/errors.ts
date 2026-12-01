export class AppError extends Error {
  constructor(
    message: string,
    public statusCode: number = 500,
    public code: string = "INTERNAL_ERROR",
    public details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    Error.captureStackTrace?.(this, AppError);
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string, id?: string) {
    super(`${resource}${id ? ` (${id})` : ""} not found`, 404, "NOT_FOUND");
  }
}

export class ValidationFailedError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 422, "VALIDATION_FAILED", details);
  }
}

export class UnsupportedFileTypeError extends AppError {
  constructor(mimeType: string) {
    super(`Unsupported file type: ${mimeType}`, 415, "UNSUPPORTED_FILE_TYPE");
  }
}

export class FileTooLargeError extends AppError {
  constructor(maxMb: number) {
    super(`File exceeds the maximum allowed size of ${maxMb}MB`, 413, "FILE_TOO_LARGE");
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized") {
    super(message, 401, "UNAUTHORIZED");
  }
}
