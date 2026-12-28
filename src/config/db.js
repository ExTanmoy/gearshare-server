import { MongoClient } from "mongodb";
import { env } from "./env.js";

let client;
let db;
let transactionsSupported = null;

export async function connectDB() {
  if (db) return db;
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is missing in server environment.");
  }

  client = new MongoClient(env.mongodbUri);
  await client.connect();
  db = client.db(env.dbName);

  // Detect whether deployment supports multi-document transactions (replica set / mongos)
  try {
    const hello = await db.command({ hello: 1 });
    transactionsSupported = Boolean(hello.setName || hello.msg === "isdbgrid");
  } catch {
    transactionsSupported = false;
  }

  console.log(
    `Connected to MongoDB database: ${env.dbName} (transactions: ${transactionsSupported ? "enabled" : "fallback"})`,
  );
  return db;
}

export function getDB() {
  if (!db) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return db;
}

export function getClient() {
  if (!client) {
    throw new Error("Database client not initialized. Call connectDB() first.");
  }
  return client;
}

export async function withTransaction(callback) {
  if (!client || transactionsSupported === false) {
    return callback(null);
  }

  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await callback(session);
    });
    return result;
  } catch (err) {
    const msg = String(err?.message || "");
    if (
      err?.code === 20 ||
      msg.includes("Transaction numbers are only allowed on a replica set") ||
      msg.includes("replica set member or mongos")
    ) {
      transactionsSupported = false;
      return callback(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export function getCollections() {
  const database = getDB();
  return {
    users: database.collection("user"),
    categories: database.collection("categories"),
    listings: database.collection("listings"),
    orders: database.collection("orders"),
    payments: database.collection("payments"),
    reviews: database.collection("reviews"),
    ownerApplications: database.collection("ownerApplications"),
    wishlist: database.collection("wishlist"),
    notifications: database.collection("notifications"),
  };
}

export async function closeDB() {
  if (client) {
    await client.close();
    client = undefined;
    db = undefined;
    transactionsSupported = null;
  }
}
