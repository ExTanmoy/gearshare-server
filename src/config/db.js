import { MongoClient } from "mongodb";
import { env } from "./env.js";

let client;
let db;

export async function connectDB() {
  if (db) return db;
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is missing in server environment.");
  }

  client = new MongoClient(env.mongodbUri);
  await client.connect();
  db = client.db(env.dbName);
  console.log(`Connected to MongoDB database: ${env.dbName}`);
  return db;
}

export function getDB() {
  if (!db) {
    throw new Error("Database not initialized. Call connectDB() first.");
  }
  return db;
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
  }
}
