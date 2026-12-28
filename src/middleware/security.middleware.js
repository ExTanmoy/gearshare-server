import { ApiError } from "./error.middleware.js";

/**
 * Lightweight zero-dependency sliding-window in-memory rate limiter.
 * Safe for single-instance Node deployments and prevents abuse on sensitive routes.
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 60,
  message = "Too many requests. Please slow down and try again.",
  keyGenerator,
} = {}) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now - entry.start >= windowMs) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 60_000));
  if (typeof cleanup.unref === "function") cleanup.unref();

  return (req, res, next) => {
    const key =
      typeof keyGenerator === "function"
        ? keyGenerator(req)
        : req.user?.id ||
          req.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ||
          req.ip ||
          req.socket?.remoteAddress ||
          "unknown";

    const now = Date.now();
    const existing = hits.get(key);

    if (!existing || now - existing.start >= windowMs) {
      hits.set(key, { count: 1, start: now });
      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, max - existing.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (existing.count > max) {
      const retryAfterSec = Math.ceil((windowMs - (now - existing.start)) / 1000);
      res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
      next(new ApiError(429, message));
      return;
    }

    next();
  };
}

export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}
