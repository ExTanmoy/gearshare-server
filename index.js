import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";
import Stripe from "stripe";

const app = express();
const port = process.env.PORT || 8000;

// Stripe instance
const stripeSecretKey = process.env.STRIPE_SECRET_KEY;

if (!stripeSecretKey) {
  throw new Error("STRIPE_SECRET_KEY is missing in server environment.");
}

const stripe = new Stripe(stripeSecretKey);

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
  const page = Number(req.query.page) || 1;
  const limit = Math.min(Number(req.query.limit) || 9, 30);

  const query = { status: "approved" };

  if (req.query.search) {
    const regex = { $regex: req.query.search, $options: "i" };
    query.$or = [{ name: regex }, { location: regex }, { category: regex }];
  }
  if (req.query.category && req.query.category !== "all") {
    query.category = req.query.category;
  }
  if (req.query.rentalType && req.query.rentalType !== "all") {
    query.rentalType = req.query.rentalType;
  }
  if (req.query.minPrice || req.query.maxPrice) {
    query.price = {};
    if (req.query.minPrice) query.price.$gte = Number(req.query.minPrice);
    if (req.query.maxPrice) query.price.$lte = Number(req.query.maxPrice);
  }

  let sortRule = { createdAt: -1 };
  if (req.query.sort === "price-asc") sortRule = { price: 1 };
  else if (req.query.sort === "price-desc") sortRule = { price: -1 };

  const items = await equipment.find(query).sort(sortRule).toArray();

  // reserved quantity ber kori
  const equipmentIds = items.map((item) => String(item._id));
  const activeBookings = await bookings
    .aggregate([
      {
        $match: {
          equipmentId: { $in: equipmentIds },
          bookingStatus: { $in: ["pending", "confirmed", "active"] },
          startDate: { $lte: new Date() },
          endDate: { $gte: new Date() },
        },
      },
      { $group: { _id: "$equipmentId", reserved: { $sum: "$quantity" } } },
    ])
    .toArray();

  const reservedMap = {};
  for (const b of activeBookings) {
    reservedMap[String(b._id)] = Number(b.reserved);
  }

  let mappedItems = items.map((item) => {
    const availableQuantity = Math.max(
      0,
      Number(item.quantity || 0) - (reservedMap[String(item._id)] || 0),
    );
    return {
      ...serializeId(item),
      availableQuantity,
      isAvailable: availableQuantity > 0,
    };
  });

  if (req.query.available === "true") {
    mappedItems = mappedItems.filter((i) => i.isAvailable);
  }

  const total = mappedItems.length;
  const pagedItems = mappedItems.slice((page - 1) * limit, page * limit);

  res.send({
    items: pagedItems,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

app.get("/api/equipment/:id", verifyToken, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    res.status(400).send({ message: "Invalid equipment id." });
    return;
  }

  const item = await equipment.findOne({ _id: new ObjectId(req.params.id) });
  if (!item) {
    res.status(404).send({ message: "Equipment not found." });
    return;
  }

  if (
    item.status !== "approved" &&
    item.ownerId !== req.user.id &&
    req.user.role !== "admin"
  ) {
    res.status(404).send({ message: "Equipment not found." });
    return;
  }

  // পরিবর্তন ৩: owner এর তথ্য আনতে id এর বদলে ভ্যালিড ObjectId দিয়ে _id কুয়েরি করা হয়েছে
  const owner = ObjectId.isValid(item.ownerId)
    ? await users.findOne(
        { _id: new ObjectId(item.ownerId) },
        { projection: { name: 1, email: 1, image: 1 } },
      )
    : null;

  res.send({
    item: {
      ...serializeId(item),
      owner: owner
        ? { name: owner.name, email: owner.email, image: owner.image }
        : item.owner,
    },
  });
});

app.post("/api/equipment", verifyToken, verifyOwner, async (req, res) => {
  const {
    name,
    description,
    category,
    location,
    price,
    rentalType,
    quantity,
    condition,
    brand,
    model,
    image,
    terms,
  } = req.body;

  if (!name || !description || !category || !location || !image) {
    res
      .status(400)
      .send({ message: "Please complete all required equipment fields." });
    return;
  }
  if (!allowedCategories.includes(category)) {
    res.status(400).send({ message: "Choose a valid equipment category." });
    return;
  }
  if (!/^https?:\/\//i.test(image)) {
    res
      .status(400)
      .send({ message: "Equipment image must be a valid http(s) URL." });
    return;
  }
  if (!Number.isFinite(Number(price)) || Number(price) <= 0) {
    res.status(400).send({ message: "Enter a valid rental price." });
    return;
  }
  if (!Number.isInteger(Number(quantity)) || Number(quantity) < 1) {
    res.status(400).send({ message: "Enter a valid available quantity." });
    return;
  }
  if (!["daily", "weekly", "monthly"].includes(rentalType)) {
    res
      .status(400)
      .send({ message: "Rental type must be daily, weekly or monthly." });
    return;
  }

  const now = new Date();
  const newEquipment = {
    name,
    description,
    category,
    location,
    price: Number(price),
    rentalType,
    quantity: Number(quantity),
    condition: condition || "",
    brand: brand || "",
    model: model || "",
    image,
    terms: terms || "",
    ownerId: req.user.id,
    owner: {
      name: req.user.name,
      email: req.user.email,
      image: req.user.image || "",
    },
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  const result = await equipment.insertOne(newEquipment);
  res.send({
    message: "Equipment submitted for review.",
    item: { id: String(result.insertedId), ...newEquipment },
  });
});

app.patch(
  "/api/equipment/:id",
  verifyToken,
  verifyOwnerOrAdmin,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid equipment id." });
      return;
    }

    const existing = await equipment.findOne({
      _id: new ObjectId(req.params.id),
    });
    if (!existing) {
      res.status(404).send({ message: "Equipment not found." });
      return;
    }

    if (req.user.role === "owner" && existing.ownerId !== req.user.id) {
      res
        .status(403)
        .send({ message: "You can only update your own equipment." });
      return;
    }

    const updates = { ...req.body, updatedAt: new Date() };

    await equipment.updateOne({ _id: existing._id }, { $set: updates });

    res.send({
      message: "Equipment updated successfully.",
      item: { ...serializeId(existing), ...updates },
    });
  },
);

app.delete(
  "/api/equipment/:id",
  verifyToken,
  verifyOwnerOrAdmin,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid equipment id." });
      return;
    }

    const existing = await equipment.findOne({
      _id: new ObjectId(req.params.id),
    });
    if (!existing) {
      res.status(404).send({ message: "Equipment not found." });
      return;
    }

    if (req.user.role === "owner" && existing.ownerId !== req.user.id) {
      res
        .status(403)
        .send({ message: "You can only delete your own equipment." });
      return;
    }

    const activeBookings = await bookings.countDocuments({
      equipmentId: req.params.id,
      bookingStatus: { $in: ["pending", "confirmed", "active"] },
    });

    if (activeBookings > 0) {
      res.status(409).send({
        message:
          "This equipment has active rental requests and cannot be deleted yet.",
      });
      return;
    }

    await equipment.deleteOne({ _id: existing._id });
    await favorites.deleteMany({ equipmentId: req.params.id });

    res.send({ message: "Equipment deleted successfully." });
  },
);

// customer apis (favorites + rentals)
app.get(
  "/api/customer/favorites",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    const customerFavorites = await favorites
      .find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    const items = [];
    for (const favorite of customerFavorites) {
      if (!ObjectId.isValid(favorite.equipmentId)) continue;
      const item = await equipment.findOne({
        _id: new ObjectId(favorite.equipmentId),
      });
      if (item) {
        items.push({
          id: String(favorite._id),
          createdAt: favorite.createdAt,
          equipment: serializeId(item),
        });
      }
    }

    res.send({ items });
  },
);

app.post(
  "/api/customer/favorites/:equipmentId",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.equipmentId)) {
      res.status(400).send({ message: "Invalid equipment id." });
      return;
    }

    const item = await equipment.findOne({
      _id: new ObjectId(req.params.equipmentId),
      status: "approved",
    });
    if (!item) {
      res.status(404).send({ message: "Approved equipment not found." });
      return;
    }

    await favorites.updateOne(
      { userId: req.user.id, equipmentId: req.params.equipmentId },
      {
        $setOnInsert: {
          userId: req.user.id,
          equipmentId: req.params.equipmentId,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );

    res.send({ message: "Added to your favorites." });
  },
);

app.delete(
  "/api/customer/favorites/:equipmentId",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    await favorites.deleteOne({
      userId: req.user.id,
      equipmentId: req.params.equipmentId,
    });
    res.send({ message: "Removed from favorites." });
  },
);

app.get(
  "/api/customer/rentals",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    const customerBookings = await bookings
      .find({ customerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();
    res.send({ bookings: customerBookings.map(serializeId) });
  },
);

app.get(
  "/api/customer/rentals/:id",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid booking id." });
      return;
    }

    const booking = await bookings.findOne({
      _id: new ObjectId(req.params.id),
      customerId: req.user.id,
    });
    if (!booking) {
      res.status(404).send({ message: "Rental request not found." });
      return;
    }

    res.send({ booking: serializeId(booking) });
  },
);

app.post(
  "/api/customer/rentals",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    const {
      equipmentId,
      startDate,
      endDate,
      quantity,
      contactNumber,
      deliveryAddress,
      notes,
    } = req.body;

    if (!ObjectId.isValid(equipmentId)) {
      res.status(400).send({ message: "Choose a valid equipment item." });
      return;
    }
    if (!startDate || !endDate || !contactNumber || !deliveryAddress) {
      res
        .status(400)
        .send({ message: "Please complete all required rental fields." });
      return;
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    const qty = Number(quantity);

    if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
      res.status(400).send({ message: "Choose a valid rental date range." });
      return;
    }
    if (!Number.isInteger(qty) || qty < 1) {
      res
        .status(400)
        .send({ message: "Required quantity must be at least one." });
      return;
    }

    const item = await equipment.findOne({
      _id: new ObjectId(equipmentId),
      status: "approved",
    });
    if (!item) {
      res
        .status(404)
        .send({ message: "This equipment is not available for booking." });
      return;
    }

    const overlapping = await bookings
      .aggregate([
        {
          $match: {
            equipmentId,
            bookingStatus: { $in: ["pending", "confirmed", "active"] },
            startDate: { $lte: end },
            endDate: { $gte: start },
          },
        },
        { $group: { _id: null, reserved: { $sum: "$quantity" } } },
      ])
      .toArray();

    const reserved = Number(overlapping[0]?.reserved || 0);
    const available = Math.max(0, Number(item.quantity || 0) - reserved);
    if (qty > available) {
      res.status(409).send({
        message: `Only ${available} unit(s) are available for those dates.`,
      });
      return;
    }

    const days = Math.max(
      1,
      Math.floor((end.getTime() - start.getTime()) / 86400000) + 1,
    );
    const rentalPeriods =
      item.rentalType === "weekly"
        ? Math.ceil(days / 7)
        : item.rentalType === "monthly"
          ? Math.ceil(days / 30)
          : days;
    const totalAmount = Number(item.price) * rentalPeriods * qty;

    const now = new Date();
    const booking = {
      customerId: req.user.id,
      customer: {
        name: req.user.name,
        email: req.user.email,
        image: req.user.image || "",
      },
      ownerId: item.ownerId,
      owner: item.owner,
      equipmentId,
      equipmentName: item.name,
      equipmentImage: item.image,
      category: item.category,
      rentalType: item.rentalType,
      startDate: start,
      endDate: end,
      quantity: qty,
      contactNumber,
      deliveryAddress,
      notes: notes || "",
      days,
      rentalPeriods,
      totalAmount,
      paymentStatus: "not_configured",
      bookingStatus: "pending",
      createdAt: now,
      updatedAt: now,
    };

    const inserted = await bookings.insertOne(booking);

    await payments.insertOne({
      bookingId: String(inserted.insertedId),
      customerId: req.user.id,
      ownerId: item.ownerId,
      amount: totalAmount,
      currency: "BDT",
      gateway: "placeholder",
      status: "not_configured",
      transactionId: null,
      createdAt: now,
    });

    res.send({
      message: "Rental request saved. Online payment is not enabled yet.",
      booking: { id: String(inserted.insertedId), ...booking },
      payment: {
        status: "not_configured",
        message:
          "Payment gateway placeholder — Stripe can be integrated here later.",
      },
    });
  },
);

app.patch(
  "/api/customer/rentals/:id/cancel",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid booking id." });
      return;
    }

    const result = await bookings.updateOne(
      {
        _id: new ObjectId(req.params.id),
        customerId: req.user.id,
        bookingStatus: "pending",
      },
      { $set: { bookingStatus: "cancelled", updatedAt: new Date() } },
    );

    if (result.matchedCount === 0) {
      res.status(404).send({ message: "Pending rental request not found." });
      return;
    }

    res.send({ message: "Rental request cancelled." });
  },
);

// owner apis
app.get("/api/owner/equipment", verifyToken, verifyOwner, async (req, res) => {
  const items = await equipment
    .find({ ownerId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();
  res.send({ items: items.map(serializeId) });
});

app.get("/api/owner/rentals", verifyToken, verifyOwner, async (req, res) => {
  const ownerBookings = await bookings
    .find({ ownerId: req.user.id })
    .sort({ createdAt: -1 })
    .toArray();
  res.send({ bookings: ownerBookings.map(serializeId) });
});

app.patch(
  "/api/owner/rentals/:id/status",
  verifyToken,
  verifyOwner,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid booking id." });
      return;
    }

    const { status } = req.body;
    if (!["confirmed", "rejected", "active", "completed"].includes(status)) {
      res.status(400).send({ message: "Invalid rental status." });
      return;
    }

    const result = await bookings.updateOne(
      { _id: new ObjectId(req.params.id), ownerId: req.user.id },
      { $set: { bookingStatus: status, updatedAt: new Date() } },
    );

    if (result.matchedCount === 0) {
      res.status(404).send({ message: "Rental request not found." });
      return;
    }

    res.send({ message: `Rental request ${status}.` });
  },
);

// admin apis
app.get("/api/admin/users", verifyToken, verifyAdmin, async (req, res) => {
  // পরিবর্তন ৪: প্রজেকশনে id এর বদলে _id রাখা হয়েছে এবং রেসপন্সে String(user._id) ম্যাপ করা হয়েছে
  const allUsers = await users
    .find(
      {},
      {
        projection: {
          _id: 1,
          name: 1,
          email: 1,
          image: 1,
          role: 1,
          createdAt: 1,
          status: 1,
        },
      },
    )
    .sort({ createdAt: -1 })
    .toArray();

  res.send({
    users: allUsers.map((user) => ({
      id: String(user._id),
      name: user.name,
      email: user.email,
      image: user.image || "",
      role: user.role || "customer",
      createdAt: user.createdAt,
      status: user.status || "active",
    })),
  });
});

app.patch(
  "/api/admin/users/:id/role",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    // পরিবর্তন ৫: req.params.id ভ্যালিড ObjectId কি না চেক করে _id দিয়ে আপডেট করা হয়েছে
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid user id." });
      return;
    }

    const { role } = req.body;

    if (!["customer", "owner", "admin"].includes(role)) {
      res.status(400).send({ message: "Choose a valid role." });
      return;
    }
    if (req.params.id === req.user.id && role !== "admin") {
      res
        .status(400)
        .send({ message: "You cannot remove your own admin access." });
      return;
    }

    const result = await users.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { role, updatedAt: new Date() } },
    );
    if (result.matchedCount === 0) {
      res.status(404).send({ message: "User not found." });
      return;
    }

    res.send({ message: `User role updated to ${role}.` });
  },
);

app.patch(
  "/api/admin/users/:id/status",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    // পরিবর্তন ৬: req.params.id ভ্যালিড ObjectId কি না চেক করে _id দিয়ে আপডেট করা হয়েছে
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid user id." });
      return;
    }

    const { status } = req.body;

    if (!["active", "suspended"].includes(status)) {
      res.status(400).send({ message: "Invalid user status." });
      return;
    }
    if (req.params.id === req.user.id && status === "suspended") {
      res.status(400).send({ message: "You cannot suspend your own account." });
      return;
    }

    const result = await users.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status, updatedAt: new Date() } },
    );
    if (result.matchedCount === 0) {
      res.status(404).send({ message: "User not found." });
      return;
    }

    res.send({
      message:
        status === "active"
          ? "User account restored."
          : "User account suspended.",
    });
  },
);

app.get("/api/admin/equipment", verifyToken, verifyAdmin, async (req, res) => {
  const items = await equipment.find({}).sort({ createdAt: -1 }).toArray();
  res.send({ items: items.map(serializeId) });
});

app.patch(
  "/api/admin/equipment/:id/status",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid equipment id." });
      return;
    }

    const { status } = req.body;
    if (!["pending", "approved", "rejected"].includes(status)) {
      res.status(400).send({ message: "Invalid equipment status." });
      return;
    }

    const result = await equipment.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { status, updatedAt: new Date() } },
    );
    if (result.matchedCount === 0) {
      res.status(404).send({ message: "Equipment not found." });
      return;
    }

    res.send({ message: `Equipment ${status}.` });
  },
);

app.get("/api/admin/rentals", verifyToken, verifyAdmin, async (req, res) => {
  const allBookings = await bookings.find({}).sort({ createdAt: -1 }).toArray();
  res.send({ bookings: allBookings.map(serializeId) });
});

app.patch(
  "/api/admin/rentals/:id/status",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    if (!ObjectId.isValid(req.params.id)) {
      res.status(400).send({ message: "Invalid booking id." });
      return;
    }

    const { status } = req.body;
    if (
      ![
        "pending",
        "confirmed",
        "active",
        "completed",
        "cancelled",
        "rejected",
      ].includes(status)
    ) {
      res.status(400).send({ message: "Invalid booking status." });
      return;
    }

    const result = await bookings.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { bookingStatus: status, updatedAt: new Date() } },
    );
    if (result.matchedCount === 0) {
      res.status(404).send({ message: "Rental booking not found." });
      return;
    }

    res.send({ message: `Rental status updated to ${status}.` });
  },
);

// analytics apis
app.get("/api/analytics/owner", verifyToken, verifyOwner, async (req, res) => {
  const ownerId = req.user.id;
  const currentYear = new Date().getFullYear();
  const yearStart = new Date(currentYear, 0, 1);

  const equipmentCount = await equipment.countDocuments({ ownerId });
  const completedRentals = await bookings.countDocuments({
    ownerId,
    bookingStatus: "completed",
  });

  const earningResult = await payments
    .aggregate([
      { $match: { ownerId, status: "paid" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ])
    .toArray();

  const monthly = await payments
    .aggregate([
      { $match: { ownerId, status: "paid", createdAt: { $gte: yearStart } } },
      {
        $group: {
          _id: { month: { $month: "$createdAt" } },
          earnings: { $sum: "$amount" },
        },
      },
      { $sort: { "_id.month": 1 } },
    ])
    .toArray();

  const monthMap = {};
  for (const m of monthly) monthMap[Number(m._id.month)] = Number(m.earnings);

  const monthlyEarnings = [];
  for (let i = 0; i < 12; i++) {
    monthlyEarnings.push({
      month: new Date(currentYear, i, 1).toLocaleString("en", {
        month: "short",
      }),
      earnings: monthMap[i + 1] || 0,
    });
  }

  res.send({
    analytics: {
      equipmentCount,
      completedRentals,
      totalEarnings: Number(earningResult[0]?.total || 0),
      monthlyEarnings,
    },
  });
});

app.get("/api/analytics/admin", verifyToken, verifyAdmin, async (req, res) => {
  const currentYear = new Date().getFullYear();
  const yearStart = new Date(currentYear, 0, 1);

  const totalUsers = await users.countDocuments({});
  const totalEquipment = await equipment.countDocuments({});
  const totalBookings = await bookings.countDocuments({});
  const pendingApprovals = await equipment.countDocuments({
    status: "pending",
  });
  const completedRentals = await bookings.countDocuments({
    bookingStatus: "completed",
  });

  const revenue = await payments
    .aggregate([
      { $match: { status: "paid" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ])
    .toArray();

  const monthly = await bookings
    .aggregate([
      { $match: { createdAt: { $gte: yearStart } } },
      {
        $group: {
          _id: { month: { $month: "$createdAt" } },
          bookings: { $sum: 1 },
        },
      },
      { $sort: { "_id.month": 1 } },
    ])
    .toArray();

  const monthMap = {};
  for (const m of monthly) monthMap[Number(m._id.month)] = Number(m.bookings);

  const monthlyBookings = [];
  for (let i = 0; i < 12; i++) {
    monthlyBookings.push({
      month: new Date(currentYear, i, 1).toLocaleString("en", {
        month: "short",
      }),
      bookings: monthMap[i + 1] || 0,
    });
  }

  res.send({
    analytics: {
      totalUsers,
      totalEquipment,
      totalBookings,
      pendingApprovals,
      completedRentals,
      totalRevenue: Number(revenue[0]?.total || 0),
      monthlyBookings,
    },
  });
});

// profile apis
app.get("/api/profile", verifyToken, async (req, res) => {
  // পরিবর্তন ৭: req.user.id ভ্যালিড ObjectId কি না দেখে _id দিয়ে প্রোফাইল আনা হয়েছে
  if (!ObjectId.isValid(req.user.id)) {
    res.status(400).send({ message: "Invalid user id." });
    return;
  }

  const user = await users.findOne(
    { _id: new ObjectId(req.user.id) },
    {
      projection: {
        _id: 1,
        name: 1,
        email: 1,
        image: 1,
        role: 1,
        phone: 1,
        address: 1,
        createdAt: 1,
        status: 1,
      },
    },
  );

  if (!user) {
    res.status(404).send({ message: "Profile not found." });
    return;
  }

  res.send({
    profile: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      image: user.image || "",
      role: user.role || "customer",
      phone: user.phone || "",
      address: user.address || "",
      createdAt: user.createdAt,
    },
  });
});

app.patch("/api/profile", verifyToken, async (req, res) => {
  const { name, image, phone, address } = req.body;

  if (!name) {
    res.status(400).send({ message: "Your name is required." });
    return;
  }
  if (image && !/^https?:\/\//i.test(image)) {
    res
      .status(400)
      .send({ message: "Profile image must be a valid http(s) URL." });
    return;
  }

  // পরিবর্তন ৮: প্রোফাইল আপডেটে id এর বদলে _id: new ObjectId(req.user.id) ব্যবহার করা হয়েছে
  if (!ObjectId.isValid(req.user.id)) {
    res.status(400).send({ message: "Invalid user id." });
    return;
  }

  await users.updateOne(
    { _id: new ObjectId(req.user.id) },
    {
      $set: {
        name,
        image: image || "",
        phone: phone || "",
        address: address || "",
        updatedAt: new Date(),
      },
    },
  );

  res.send({ message: "Profile updated successfully." });
});

// payment Integration
app.post(
  "/api/payments/confirm",
  verifyToken,
  verifyCustomer,
  async (req, res) => {
    try {
      const { bookingId, sessionId } = req.body;

      if (!ObjectId.isValid(bookingId) || !sessionId) {
        res.status(400).send({ message: "Invalid bookingId or sessionId." });
        return;
      }

      const booking = await bookings.findOne({
        _id: new ObjectId(bookingId),
        customerId: req.user.id,
      });

      if (!booking) {
        res.status(404).send({ message: "Booking not found." });
        return;
      }

      const session = await stripe.checkout.sessions.retrieve(sessionId);

      if (
        session.payment_status !== "paid" ||
        session.metadata?.bookingId !== bookingId
      ) {
        res.status(400).send({ message: "Payment is not completed yet." });
        return;
      }

      const now = new Date();
      const transactionId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.id;

      await bookings.updateOne(
        { _id: booking._id },
        {
          $set: {
            paymentStatus: "paid",
            updatedAt: now,
          },
        },
      );

      await payments.updateOne(
        { bookingId },
        {
          $set: {
            status: "paid",
            gateway: "stripe",
            transactionId,
            paidAt: now,
          },
        },
      );

      res.send({ message: "Payment confirmed.", paymentStatus: "paid" });
    } catch (err) {
      res.status(500).send({ message: err.message || "Confirmation failed." });
    }
  },
);

app.listen(port, () => {
  console.log(`Gearshare API is running on port ${port}`);
});

export default app;
