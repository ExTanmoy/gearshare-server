import { connectDB } from "./config/db.js";
import { env, validateEnv } from "./config/env.js";
import { ensureIndexes } from "./config/indexes.js";
import { seedDefaultCategories } from "./services/seed.service.js";
import app from "./app.js";

async function startServer() {
  validateEnv();
  await connectDB();
  await ensureIndexes();
  await seedDefaultCategories();

  app.listen(env.port, () => {
    console.log(`GearShare Marketplace API running on port ${env.port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
