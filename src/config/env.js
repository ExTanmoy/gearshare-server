import "dotenv/config";

export const env = {
  port: Number(process.env.PORT) || 9000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongodbUri: process.env.MONGODB_URI || "",
  dbName: process.env.DB_NAME || "gearshare",
  clientUrl: (
    process.env.CLIENT_URL ||
    process.env.BETTER_AUTH_URL ||
    "http://localhost:3000"
  )
    .split(",")
    .map((url) => url.trim().replace(/\/$/, ""))
    .filter(Boolean),
  betterAuthUrl: (
    process.env.BETTER_AUTH_URL ||
    process.env.CLIENT_URL?.split(",")[0] ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/$/, ""),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  imgbbApiKey: process.env.IMGBB_API_KEY || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
};

export function validateEnv() {
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is required in server environment.");
  }
  if (!env.stripeSecretKey) {
    throw new Error("STRIPE_SECRET_KEY is required in server environment.");
  }
}
