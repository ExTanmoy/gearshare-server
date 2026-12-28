import { MongoClient } from "mongodb";
import { env } from "./env.js";

let client;
let db;
let connectPromise = null;
let transactionsSupported = null;
let closing = false;

const MONGO_CLIENT_OPTIONS = {
  maxPoolSize: 10,
  minPoolSize: 1,
  serverSelectionTimeoutMS: 10_000,
  connectTimeoutMS: 10_000,
  socketTimeoutMS: 45_000,
  retryWrites: true,
  retryReads: true,
};

function isTopologyClosed(mongoClient) {
  if (!mongoClient) return true;
  const topology = mongoClient.topology;
  if (!topology) return false;
  return Boolean(topology.isClosed?.() || topology.isDestroyed?.());
}

export async function connectDB() {
  if (db && client && !isTopologyClosed(client)) {
    return db;
  }

  if (connectPromise) {
    return connectPromise;
  }

  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is missing in server environment.");
  }

  closing = false;

  connectPromise = (async () => {
    try {
      const nextClient = new MongoClient(env.mongodbUri, MONGO_CLIENT_OPTIONS);
      nextClient.on("close", () => {
        if (!closing && client === nextClient) {
          db = undefined;
          transactionsSupported = null;
        }
      });

      await nextClient.connect();
      const nextDb = nextClient.db(env.dbName);

      // Detect whether deployment supports multi-document transactions (replica set / mongos)
      try {
        const hello = await nextDb.command({ hello: 1 });
        transactionsSupported = Boolean(hello.setName || hello.msg === "isdbgrid");
      } catch {
        transactionsSupported = false;
      }

      client = nextClient;
      db = nextDb;

      console.log(
        `Connected to MongoDB database: ${env.dbName} (transactions: ${transactionsSupported ? "enabled" : "fallback"})`,
      );
      return db;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

export function getDB() {
  if (!db || !client || isTopologyClosed(client)) {
    throw new Error("Database not connected. Call connectDB() first.");
  }
  return db;
}

export function getClient() {
  if (!client || isTopologyClosed(client)) {
    throw new Error("Database client not connected. Call connectDB() first.");
  }
  return client;
}

export async function withTransaction(callback) {
  if (!client || isTopologyClosed(client) || transactionsSupported === false) {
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
  closing = true;
  if (client) {
    const toClose = client;
    client = undefined;
    db = undefined;
    transactionsSupported = null;
    await toClose.close();
  }
}
