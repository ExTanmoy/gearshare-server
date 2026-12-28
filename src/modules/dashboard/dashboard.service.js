import { getCollections } from "../../config/db.js";
import { serializeId } from "../../utils/mongo.js";

function buildMonthlySeries(rows, valueKey) {
  const year = new Date().getFullYear();
  const map = {};
  for (const row of rows) {
    map[Number(row._id.month)] = Number(row.value || 0);
  }
  return Array.from({ length: 12 }, (_, i) => ({
    month: new Date(year, i, 1).toLocaleString("en", { month: "short" }),
    [valueKey]: map[i + 1] || 0,
  }));
}

export async function getCustomerDashboard(userId) {
  const { orders, wishlist, reviews, notifications } = getCollections();
  const [
    totalOrders,
    deliveredOrders,
    wishlistCount,
    reviewsWritten,
    unreadNotifications,
    recentOrders,
    recentReviews,
  ] = await Promise.all([
    orders.countDocuments({ customerId: userId }),
    orders.countDocuments({ customerId: userId, status: "delivered" }),
    wishlist.countDocuments({ userId }),
    reviews.countDocuments({ reviewerId: userId }),
    notifications.countDocuments({ userId, isRead: false }),
    orders.find({ customerId: userId }).sort({ createdAt: -1 }).limit(5).toArray(),
    reviews.find({ reviewerId: userId }).sort({ createdAt: -1 }).limit(5).toArray(),
  ]);

  const spentAgg = await orders
    .aggregate([
      { $match: { customerId: userId, paymentStatus: "paid" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ])
    .toArray();

  return {
    totalOrders,
    deliveredOrders,
    wishlistCount,
    reviewsWritten,
    unreadNotifications,
    totalSpent: Number(spentAgg[0]?.total || 0),
    recentOrders: recentOrders.map(serializeId),
    recentReviews: recentReviews.map(serializeId),
  };
}

export async function getOwnerDashboard(ownerId) {
  const { listings, orders, payments, reviews } = getCollections();
  const yearStart = new Date(new Date().getFullYear(), 0, 1);

  const [
    listingCount,
    activeListings,
    pendingListings,
    soldListings,
    totalOrders,
    deliveredOrders,
    pendingShipments,
    recentOrders,
    revenueAgg,
    monthlyAgg,
    ratingAgg,
  ] = await Promise.all([
    listings.countDocuments({ ownerId, status: { $ne: "removed" } }),
    listings.countDocuments({ ownerId, status: { $in: ["approved", "active"] } }),
    listings.countDocuments({ ownerId, status: "pending" }),
    listings.countDocuments({ ownerId, status: "sold" }),
    orders.countDocuments({ ownerId }),
    orders.countDocuments({ ownerId, status: "delivered" }),
    orders.countDocuments({ ownerId, status: "confirmed" }),
    orders.find({ ownerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    payments
      .aggregate([
        { $match: { ownerId, status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { ownerId, status: "paid", createdAt: { $gte: yearStart } } },
        { $group: { _id: { month: { $month: "$createdAt" } }, value: { $sum: "$amount" } } },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    reviews
      .aggregate([
        { $match: { ownerId } },
        { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
  ]);

  return {
    listingCount,
    activeListings,
    pendingListings,
    soldListings,
    totalOrders,
    deliveredOrders,
    pendingShipments,
    totalEarnings: Number(revenueAgg[0]?.total || 0),
    avgRating: ratingAgg[0] ? Number(ratingAgg[0].avg.toFixed(1)) : 0,
    reviewCount: Number(ratingAgg[0]?.count || 0),
    monthlyEarnings: buildMonthlySeries(monthlyAgg, "earnings"),
    recentOrders: recentOrders.map(serializeId),
  };
}

export async function getAdminDashboard() {
  const {
    users,
    categories,
    listings,
    orders,
    payments,
    ownerApplications,
    reviews,
  } = getCollections();
  const yearStart = new Date(new Date().getFullYear(), 0, 1);

  const [
    totalUsers,
    totalOwners,
    pendingApplications,
    totalCategories,
    totalListings,
    pendingListings,
    totalOrders,
    deliveredOrders,
    totalReviews,
    revenueAgg,
    monthlyOrdersAgg,
  ] = await Promise.all([
    users.countDocuments({}),
    users.countDocuments({ role: "owner", ownerStatus: "approved" }),
    ownerApplications.countDocuments({ status: "pending" }),
    categories.countDocuments({}),
    listings.countDocuments({}),
    listings.countDocuments({ status: "pending" }),
    orders.countDocuments({}),
    orders.countDocuments({ status: "delivered" }),
    reviews.countDocuments({}),
    payments
      .aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    orders
      .aggregate([
        { $match: { createdAt: { $gte: yearStart } } },
        { $group: { _id: { month: { $month: "$createdAt" } }, value: { $sum: 1 } } },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
  ]);

  return {
    totalUsers,
    totalOwners,
    pendingApplications,
    totalCategories,
    totalListings,
    pendingListings,
    totalOrders,
    deliveredOrders,
    totalReviews,
    totalRevenue: Number(revenueAgg[0]?.total || 0),
    monthlyOrders: buildMonthlySeries(monthlyOrdersAgg, "orders"),
  };
}
