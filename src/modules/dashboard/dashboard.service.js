import { getCollections } from "../../config/db.js";
import { serializeId } from "../../utils/mongo.js";

function buildMonthlySeries(rows, valueKey, extraKey = null) {
  const year = new Date().getFullYear();
  const map = {};
  for (const row of rows) {
    map[Number(row._id.month)] = row;
  }
  return Array.from({ length: 12 }, (_, i) => {
    const entry = map[i + 1];
    const point = {
      month: new Date(year, i, 1).toLocaleString("en", { month: "short" }),
      [valueKey]: Number(entry?.value || 0),
    };
    if (extraKey) {
      point[extraKey] = Number(entry?.[extraKey] || 0);
    }
    return point;
  });
}

export async function getCustomerDashboard(userId) {
  const { orders, wishlist, reviews, notifications } = getCollections();

  const [
    orderSummaryAgg,
    wishlistCount,
    reviewsWritten,
    unreadNotifications,
    recentOrdersAgg,
    recentReviews,
  ] = await Promise.all([
    orders
      .aggregate([
        { $match: { customerId: userId } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
            totalSpent: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            deliveredOrders: 1,
            totalSpent: 1,
          },
        },
      ])
      .toArray(),
    wishlist.countDocuments({ userId }),
    reviews.countDocuments({ reviewerId: userId }),
    notifications.countDocuments({ userId, isRead: false }),
    orders
      .aggregate([
        { $match: { customerId: userId } },
        { $sort: { createdAt: -1 } },
        { $limit: 5 },
        {
          $lookup: {
            from: "user",
            let: { oid: "$ownerId" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: [{ $toString: "$_id" }, "$$oid"] },
                },
              },
              {
                $project: {
                  _id: 1,
                  name: 1,
                  businessName: 1,
                },
              },
            ],
            as: "ownerDoc",
          },
        },
        {
          $project: {
            _id: 1,
            customerId: 1,
            ownerId: 1,
            listingId: 1,
            listingTitle: 1,
            listingImage: 1,
            amount: 1,
            status: 1,
            paymentStatus: 1,
            createdAt: 1,
            owner: { $arrayElemAt: ["$ownerDoc", 0] },
          },
        },
      ])
      .toArray(),
    reviews.find({ reviewerId: userId }).sort({ createdAt: -1 }).limit(5).toArray(),
  ]);

  const summary = orderSummaryAgg[0] || {
    totalOrders: 0,
    deliveredOrders: 0,
    totalSpent: 0,
  };

  return {
    totalOrders: Number(summary.totalOrders || 0),
    deliveredOrders: Number(summary.deliveredOrders || 0),
    wishlistCount,
    reviewsWritten,
    unreadNotifications,
    totalSpent: Number(summary.totalSpent || 0),
    recentOrders: recentOrdersAgg.map((doc) => ({
      ...serializeId(doc),
      owner: doc.owner
        ? {
            id: String(doc.owner._id),
            name: doc.owner.name || "",
            businessName: doc.owner.businessName || "",
          }
        : null,
    })),
    recentReviews: recentReviews.map(serializeId),
  };
}

export async function getOwnerDashboard(ownerId) {
  const { listings, orders, payments, reviews } = getCollections();
  const yearStart = new Date(new Date().getFullYear(), 0, 1);

  const [
    listingStatusAgg,
    orderSummaryAgg,
    revenueAgg,
    monthlySalesAgg,
    ratingAgg,
    recentOrders,
  ] = await Promise.all([
    listings
      .aggregate([
        { $match: { ownerId, status: { $ne: "removed" } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
      ])
      .toArray(),
    orders
      .aggregate([
        { $match: { ownerId } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalSales: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
            pendingShipments: {
              $sum: { $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { ownerId, status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { ownerId, status: "paid", createdAt: { $gte: yearStart } } },
        {
          $group: {
            _id: { month: { $month: "$createdAt" } },
            value: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    reviews
      .aggregate([
        { $match: { ownerId } },
        { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray(),
    orders.find({ ownerId }).sort({ createdAt: -1 }).limit(5).toArray(),
  ]);

  const statusMap = Object.fromEntries(
    listingStatusAgg.map((row) => [row._id, Number(row.count || 0)]),
  );
  const listingCount = Object.values(statusMap).reduce((sum, n) => sum + n, 0);
  const activeListings = (statusMap.approved || 0) + (statusMap.active || 0);
  const pendingListings = statusMap.pending || 0;
  const soldListings = statusMap.sold || 0;
  const orderSummary = orderSummaryAgg[0] || {};
  const monthlySeries = buildMonthlySeries(monthlySalesAgg, "earnings", "count");

  return {
    listingCount,
    activeListings,
    pendingListings,
    soldListings,
    totalOrders: Number(orderSummary.totalOrders || 0),
    totalSales: Number(orderSummary.totalSales || 0),
    deliveredOrders: Number(orderSummary.deliveredOrders || 0),
    pendingShipments: Number(orderSummary.pendingShipments || 0),
    totalEarnings: Number(revenueAgg[0]?.total || 0),
    avgRating: ratingAgg[0] ? Number(ratingAgg[0].avg.toFixed(1)) : 0,
    reviewCount: Number(ratingAgg[0]?.count || 0),
    monthlyEarnings: monthlySeries,
    monthlySalesTrends: monthlySeries,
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
    userBreakdownAgg,
    pendingApplications,
    totalCategories,
    listingStatusAgg,
    monthlyListingsAgg,
    popularCategoriesAgg,
    orderSummaryAgg,
    monthlyOrdersAgg,
    revenueAgg,
    monthlyRevenueAgg,
    ownerApprovalTrendsAgg,
    totalReviews,
  ] = await Promise.all([
    users
      .aggregate([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            totalCustomers: {
              $sum: { $cond: [{ $eq: ["$role", "customer"] }, 1, 0] },
            },
            totalOwners: {
              $sum: { $cond: [{ $eq: ["$role", "owner"] }, 1, 0] },
            },
            pendingOwners: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$role", "owner"] },
                      { $eq: ["$ownerStatus", "pending"] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            approvedOwners: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$role", "owner"] },
                      { $eq: ["$ownerStatus", "approved"] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    ownerApplications.countDocuments({ status: "pending" }),
    categories.countDocuments({}),
    listings
      .aggregate([
        { $match: { status: { $ne: "removed" } } },
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
        { $sort: { count: -1 } },
      ])
      .toArray(),
    listings
      .aggregate([
        { $match: { createdAt: { $gte: yearStart }, status: { $ne: "removed" } } },
        {
          $group: {
            _id: { month: { $month: "$createdAt" } },
            value: { $sum: 1 },
          },
        },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    listings
      .aggregate([
        { $match: { status: { $in: ["approved", "active", "sold"] } } },
        {
          $group: {
            _id: "$categoryId",
            listingCount: { $sum: 1 },
            totalViews: { $sum: { $ifNull: ["$views", 0] } },
          },
        },
        {
          $lookup: {
            from: "categories",
            let: { cid: "$_id" },
            pipeline: [
              { $match: { $expr: { $eq: [{ $toString: "$_id" }, "$$cid"] } } },
              { $project: { name: 1 } },
            ],
            as: "categoryDoc",
          },
        },
        {
          $project: {
            _id: 0,
            categoryId: "$_id",
            name: {
              $ifNull: [
                { $arrayElemAt: ["$categoryDoc.name", 0] },
                "Uncategorized",
              ],
            },
            listingCount: 1,
            totalViews: 1,
          },
        },
        { $sort: { listingCount: -1, totalViews: -1 } },
        { $limit: 6 },
      ])
      .toArray(),
    orders
      .aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ])
      .toArray(),
    orders
      .aggregate([
        { $match: { createdAt: { $gte: yearStart } } },
        {
          $group: {
            _id: { month: { $month: "$createdAt" } },
            value: { $sum: 1 },
          },
        },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { status: "paid" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
    payments
      .aggregate([
        { $match: { status: "paid", createdAt: { $gte: yearStart } } },
        {
          $group: {
            _id: { month: { $month: "$createdAt" } },
            value: { $sum: "$amount" },
          },
        },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    ownerApplications
      .aggregate([
        { $match: { status: "approved", reviewedAt: { $gte: yearStart } } },
        {
          $group: {
            _id: { month: { $month: "$reviewedAt" } },
            value: { $sum: 1 },
          },
        },
        { $sort: { "_id.month": 1 } },
      ])
      .toArray(),
    reviews.countDocuments({}),
  ]);

  const userStats = userBreakdownAgg[0] || {};
  const totalListings = listingStatusAgg.reduce(
    (sum, item) => sum + Number(item.count || 0),
    0,
  );
  const pendingListings =
    listingStatusAgg.find((item) => item.status === "pending")?.count || 0;
  const orderStats = orderSummaryAgg[0] || {};

  return {
    totalUsers: Number(userStats.totalUsers || 0),
    totalCustomers: Number(userStats.totalCustomers || 0),
    totalOwners: Number(userStats.totalOwners || 0),
    pendingOwners: Number(userStats.pendingOwners || 0),
    approvedOwners: Number(userStats.approvedOwners || 0),
    pendingApplications,
    totalCategories,
    totalListings,
    pendingListings: Number(pendingListings),
    listingStatusDistribution: listingStatusAgg,
    totalOrders: Number(orderStats.totalOrders || 0),
    deliveredOrders: Number(orderStats.deliveredOrders || 0),
    totalReviews,
    totalRevenue: Number(revenueAgg[0]?.total || 0),
    monthlyRevenue: buildMonthlySeries(monthlyRevenueAgg, "revenue"),
    monthlyOrders: buildMonthlySeries(monthlyOrdersAgg, "orders"),
    monthlyListings: buildMonthlySeries(monthlyListingsAgg, "listings"),
    ownerApprovalTrends: buildMonthlySeries(ownerApprovalTrendsAgg, "approvals"),
    popularCategories: popularCategoriesAgg,
  };
}
