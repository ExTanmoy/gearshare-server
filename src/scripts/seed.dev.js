/**
 * Development-only seed script for GearShare Marketplace.
 *
 * Ensures default categories exist and creates/promotes three dev test accounts
 * through BetterAuth (so password hashing matches runtime auth exactly):
 *   - Admin:          SEED_ADMIN_EMAIL    (default: admin@gearshare.dev)
 *   - Customer:       SEED_CUSTOMER_EMAIL (default: customer@gearshare.dev)
 *   - Approved Owner: SEED_OWNER_EMAIL    (default: owner@gearshare.dev)
 *
 * Usage:
 *   1. Start gearshare-client (`npm run dev` on BETTER_AUTH_URL, default http://localhost:3000)
 *   2. Run `npm run seed` in gearshare-server
 */
import { closeDB, connectDB, getCollections } from "../config/db.js";
import { env } from "../config/env.js";
import { ensureIndexes } from "../config/indexes.js";
import { seedDefaultCategories } from "../services/seed.service.js";

const DEV_ACCOUNTS = [
  {
    name: "GearShare Admin",
    email: process.env.SEED_ADMIN_EMAIL || "admin@gearshare.dev",
    password: process.env.SEED_ADMIN_PASSWORD || "Admin@1234",
    role: "admin",
    ownerStatus: "none",
    phone: "+8801700000001",
    address: "Banani, Dhaka",
  },
  {
    name: "Demo Customer",
    email: process.env.SEED_CUSTOMER_EMAIL || "customer@gearshare.dev",
    password: process.env.SEED_CUSTOMER_PASSWORD || "Customer@1234",
    role: "customer",
    ownerStatus: "none",
    phone: "+8801700000002",
    address: "Dhanmondi, Dhaka",
  },
  {
    name: "Demo Verified Owner",
    email: process.env.SEED_OWNER_EMAIL || "owner@gearshare.dev",
    password: process.env.SEED_OWNER_PASSWORD || "Owner@1234",
    role: "owner",
    ownerStatus: "approved",
    businessName: "Dhaka Gear Studio",
    businessDescription: "Verified seller of cameras, audio gear, and studio equipment.",
    phone: "+8801700000003",
    address: "Gulshan, Dhaka",
  },
];

async function ensureBetterAuthAccount(account) {
  const signupUrl = `${env.betterAuthUrl}/api/auth/sign-up/email`;
  const signupRole = account.role === "owner" ? "owner" : "customer";

  try {
    const res = await fetch(signupUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: env.betterAuthUrl,
      },
      body: JSON.stringify({
        name: account.name,
        email: account.email,
        password: account.password,
        role: signupRole,
      }),
    });

    if (res.ok) {
      console.log(`Created BetterAuth account: ${account.email}`);
    } else {
      const data = await res.json().catch(() => ({}));
      const msg = String(data?.message || res.statusText);
      if (res.status === 422 || /already exists/i.test(msg)) {
        console.log(`Account already exists: ${account.email} (updating role/profile)`);
      } else {
        console.warn(`Could not sign up ${account.email} via BetterAuth (${res.status}): ${msg}`);
      }
    }
  } catch (err) {
    console.warn(
      `Could not reach BetterAuth at ${signupUrl} (${err?.message}). Start gearshare-client first to register password hashes, or re-run after starting it.`,
    );
  }
}

async function runSeed() {
  if (env.nodeEnv === "production" && process.env.ALLOW_DEV_SEED !== "true") {
    throw new Error(
      "Refusing to run development seed script in production. Set ALLOW_DEV_SEED=true only if intentional.",
    );
  }

  await connectDB();
  await ensureIndexes();
  await seedDefaultCategories();

  const { users } = getCollections();
  const now = new Date();

  for (const account of DEV_ACCOUNTS) {
    await ensureBetterAuthAccount(account);

    const existing = await users.findOne({ email: account.email });
    if (!existing) {
      console.warn(
        `Skipping DB promotion for ${account.email} (user document not created yet).`,
      );
      continue;
    }

    await users.updateOne(
      { _id: existing._id },
      {
        $set: {
          name: account.name,
          role: account.role,
          ownerStatus: account.ownerStatus,
          phone: account.phone,
          address: account.address,
          ...(account.businessName ? { businessName: account.businessName } : {}),
          ...(account.businessDescription
            ? { businessDescription: account.businessDescription }
            : {}),
          isBanned: false,
          banned: false,
          status: "active",
          updatedAt: now,
        },
      },
    );
    console.log(
      `Ensured ${account.role} (${account.ownerStatus}) profile for ${account.email}`,
    );
  }

  console.log("\nDevelopment seed complete.");
}

runSeed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDB();
  });
