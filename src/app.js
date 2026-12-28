import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { connectDB, getDB } from "./config/db.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import { createRateLimiter, securityHeaders } from "./middleware/security.middleware.js";
import { sendSuccess } from "./utils/response.js";

import authRoutes from "./modules/auth/auth.routes.js";
import customersRoutes from "./modules/customers/customers.routes.js";
import categoriesRoutes from "./modules/categories/categories.routes.js";
import listingsRoutes from "./modules/listings/listings.routes.js";
import ordersRoutes from "./modules/orders/orders.routes.js";
import paymentsRoutes from "./modules/payments/payments.routes.js";
import reviewsRoutes from "./modules/reviews/reviews.routes.js";
import ownerApplicationsRoutes from "./modules/ownerApplications/ownerApplications.routes.js";
import wishlistRoutes from "./modules/wishlist/wishlist.routes.js";
import notificationsRoutes from "./modules/notifications/notifications.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import uploadsRoutes from "./modules/uploads/uploads.routes.js";
import aiAssistantRoutes from "./modules/aiAssistant/aiAssistant.routes.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(securityHeaders);

// Strict allowlist CORS configuration (allows requests with no Origin for health/server-to-server)
const allowedOrigins = new Set(env.clientUrl);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalized = origin.replace(/\/$/, "");
      if (allowedOrigins.has(normalized)) {
        callback(null, true);
        return;
      }
      if (
        env.nodeEnv !== "production" &&
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)
      ) {
        callback(null, true);
        return;
      }
      callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json({ limit: "12mb" }));

// General API rate limiter
const generalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 180,
  message: "Too many requests. Please wait a moment and try again.",
});

// Ensure MongoDB stays connected (prevents MongoTopologyClosedError after transient drops)
app.use("/api", async (_req, _res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(err);
  }
});

// Health check endpoints (before rate limiter so platform probes never get throttled)
app.get("/", (_req, res) => {
  sendSuccess(res, { message: "GearShare Marketplace API is running.", status: "ok" });
});

app.get("/api/health", async (_req, res, next) => {
  try {
    await getDB().command({ ping: 1 });
    sendSuccess(res, {
      status: "ok",
      database: "connected",
      service: "gearshare-marketplace-api",
      environment: env.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

app.use("/api", generalLimiter);

// Modular feature routes
app.use("/api/auth", authRoutes);
app.use("/api/users", customersRoutes);
app.use("/api/categories", categoriesRoutes);
app.use("/api/listings", listingsRoutes);
app.use("/api/orders", ordersRoutes);
app.use("/api/payments", paymentsRoutes);
app.use("/api/reviews", reviewsRoutes);
app.use("/api/owner-applications", ownerApplicationsRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/uploads", uploadsRoutes);
app.use("/api/ai-assistant", aiAssistantRoutes);

// Convenience alias for profile endpoint used by older views
app.use("/api", authRoutes);

// Centralized 404 & error handling
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
