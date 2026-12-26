import { Request, Response, NextFunction } from "express";
import { AppError, sendError } from "../utils/apiResponse";

export function notFoundHandler(req: Request, res: Response) {
  return sendError(res, `Route not found: ${req.method} ${req.originalUrl}`, 404, "NOT_FOUND");
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof AppError) {
    return sendError(res, err.message, err.statusCode, err.code);
  }

  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: string }).type === "entity.too.large"
  ) {
    return sendError(res, "Request payload is too large (max 8 MB).", 413, "PAYLOAD_TOO_LARGE");
  }

  if (
    typeof err === "object" &&
    err !== null &&
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    return sendError(res, "Invalid JSON in request body.", 400, "INVALID_JSON");
  }

  console.error("Unhandled API error:", err);
  return sendError(res, "An unexpected server error occurred.", 500, "INTERNAL_ERROR");
}
