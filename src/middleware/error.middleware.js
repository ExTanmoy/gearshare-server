import { sendError } from "../utils/response.js";
import { env } from "../config/env.js";

export class ApiError extends Error {
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
    this.name = "ApiError";
  }
}

export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function notFoundHandler(req, res) {
  sendError(res, `Route not found: ${req.method} ${req.originalUrl}`, 404);
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    sendError(res, err.message, err.statusCode, err.details);
    return;
  }

  if (err?.code === 11000) {
    sendError(res, "Duplicate record conflict.", 409);
    return;
  }

  if (
    err?.name === "MongoTopologyClosedError" ||
    err?.name === "MongoNetworkError" ||
    err?.name === "MongoServerSelectionError"
  ) {
    console.error("[MongoDB Error]", err?.name, err?.message);
    sendError(res, "Database is temporarily unavailable. Please try again.", 503);
    return;
  }

  if (err?.type === "entity.parse.failed") {
    sendError(res, "Invalid JSON request body.", 400);
    return;
  }

  if (err?.type === "entity.too.large") {
    sendError(res, "Request payload is too large.", 413);
    return;
  }

  if (err?.message === "Origin not allowed by CORS") {
    sendError(res, "Origin not allowed by CORS.", 403);
    return;
  }

  console.error("[API Error]", err);
  const isProd = env.nodeEnv === "production";
  const statusCode = err?.statusCode || 500;
  const safeMessage =
    isProd && statusCode >= 500
      ? "Internal server error."
      : err?.message || "Internal server error.";
  sendError(res, safeMessage, statusCode);
}
