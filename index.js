import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient } from "mongodb";

const app = express();
const port = process.env.PORT || 8000;

app.use(cors());

// mongodb connection
const client = new MongoClient(process.env.MONGODB_URI);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.dir(err);
  }
}

const connectedClient = await connectToMongoDB();
const database = connectedClient.db(process.env.DB_NAME || "gearshare");
const users = database.collection("user");
const equipment = database.collection("equipment");
const bookings = database.collection("bookings");
const favorites = database.collection("favorites");
const payments = database.collection("payments");

// helper: _id ke id banai
function serializeId(doc) {
  const { _id, ...rest } = doc;
  return { id: String(_id), ...rest };
}

// basic apis
app.get("/", (req, res) => {
  res.send({ message: "Gearshare API is running.", status: "ok" });
});

app.get("/api/health", async (req, res) => {
  await database.command({ ping: 1 });
  res.send({ status: "ok", database: "connected", service: "gearshare-api" });
});

app.listen(port, () => {
  console.log(`Gearshare API is running on port ${port}`);
});

export default app;