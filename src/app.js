import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { getDB } from "./config/db.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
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

app.use(
  cors({
    origin: env.clientUrl.length ? env.clientUrl : true,
    credentials: true,
  }),
);
app.use(express.json({ limit: "12mb" }));

// Health check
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
    });
  } catch (err) {
    next(err);
  }
});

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
