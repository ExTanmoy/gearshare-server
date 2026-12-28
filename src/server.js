import { closeDB, connectDB } from "./config/db.js";
import { env, validateEnv } from "./config/env.js";
import { ensureIndexes } from "./config/indexes.js";
import { seedDefaultCategories } from "./services/seed.service.js";
import app from "./app.js";

let server;
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received. Closing GearShare API gracefully…`);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await closeDB().catch((err) => console.error("Error closing DB:", err));
  process.exit(0);
}

async function startServer() {
  validateEnv();
  await connectDB();
  await ensureIndexes();
  await seedDefaultCategories();

  server = app.listen(env.port, () => {
    console.log(
      `GearShare Marketplace API running on port ${env.port} (${env.nodeEnv})`,
    );
  });

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
