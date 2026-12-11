import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
const port = process.env.PORT || 8000;

// middleware
app.use(express.json({ limit: "2mb" }));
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

// Better Auth JWT setup
const betterAuthUrl = (
  process.env.BETTER_AUTH_URL ||
  process.env.CLIENT_URL?.split(",")[0] ||
  "http://localhost:3000"
)
  .trim()
  .replace(/\/$/, "");
const jwks = createRemoteJWKSet(new URL(`${betterAuthUrl}/api/auth/jwks`));

// auth middleware
const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }
  const token = authHeader.split(" ")[1];
  if (!token) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }

  let payload;
  try {
    const result = await jwtVerify(token, jwks, {
      issuer: betterAuthUrl,
      audience: betterAuthUrl,
    });
    payload = result.payload;
  } catch (err) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }

  const userId = typeof payload.id === "string" ? payload.id : payload.sub;
  if (!userId) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }

  // পরিবর্তন ১: টোকেনের userId ভ্যালিড ObjectId কি না তা যাচাই করে _id দিয়ে ইউজার খোঁজা হয়েছে
  if (!ObjectId.isValid(userId)) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }

  const user = await users.findOne({ _id: new ObjectId(userId) });
  if (!user) {
    res.status(401).send({ message: "Unauthorized" });
    return;
  }

  if (user.status === "suspended" || user.banned === true) {
    res.status(403).send({ message: "Account suspended" });
    return;
  }

  // পরিবর্তন ২: user.id এর বদলে String(user._id) ব্যবহার করা হয়েছে
  req.user = {
    id: String(user._id),
    email: String(user.email || ""),
    name: String(user.name || ""),
    role:
      user.role === "admin" || user.role === "owner" ? user.role : "customer",
    image: typeof user.image === "string" ? user.image : "",
  };
  next();
};

const verifyCustomer = (req, res, next) => {
  if (req.user.role !== "customer") {
    res.status(403).send({ message: "Forbidden" });
    return;
  }
  next();
};

const verifyOwner = (req, res, next) => {
  if (req.user.role !== "owner") {
    res.status(403).send({ message: "Forbidden" });
    return;
  }
  next();
};

const verifyAdmin = (req, res, next) => {
  if (req.user.role !== "admin") {
    res.status(403).send({ message: "Forbidden" });
    return;
  }
  next();
};

const verifyOwnerOrAdmin = (req, res, next) => {
  if (req.user.role === "owner" || req.user.role === "admin") {
    next();
    return;
  }
  res.status(403).send({ message: "Forbidden" });
};

// basic apis
app.get("/", (req, res) => {
  res.send({ message: "Gearshare API is running.", status: "ok" });
});

app.get("/api/health", async (req, res) => {
  await database.command({ ping: 1 });
  res.send({ status: "ok", database: "connected", service: "gearshare-api" });
});

// equipment related apis
const allowedCategories = [
  "Construction Equipment",
  "Photography Equipment",
  "Vehicles & Transportation",
  "Agriculture Equipment",
  "Electronics",
  "Event Equipment",
];

app.get("/api/equipment/featured", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 6, 6);
  const items = await equipment
    .find({ status: "approved" })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  res.send({ items: items.map(serializeId) });
});

app.get("/api/equipment", async (req, res) => {
  const items = await equipment
    .find({ status: "approved" })
    .sort({ createdAt: -1 })
    .toArray();
  res.send({ items: items.map(serializeId) });
});
app.listen(port, () => {
  console.log(`Gearshare API is running on port ${port}`);
});

export default app;
