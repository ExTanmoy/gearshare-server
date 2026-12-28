import { getCollections } from "./db.js";

export async function ensureIndexes() {
  const {
    categories,
    listings,
    orders,
    payments,
    reviews,
    ownerApplications,
    wishlist,
    notifications,
  } = getCollections();

  await Promise.all([
    categories.createIndex({ name: 1 }, { unique: true, name: "uniq_category_name" }),
    categories.createIndex({ isActive: 1 }, { name: "idx_category_active" }),

    listings.createIndex({ status: 1, createdAt: -1 }, { name: "idx_listings_status_created" }),
    listings.createIndex({ categoryId: 1, status: 1 }, { name: "idx_listings_category_status" }),
    listings.createIndex({ ownerId: 1, createdAt: -1 }, { name: "idx_listings_owner_created" }),
    listings.createIndex({ price: 1 }, { name: "idx_listings_price" }),
    listings.createIndex({ views: -1 }, { name: "idx_listings_views" }),
    listings.createIndex({ isFeatured: 1, status: 1 }, { name: "idx_listings_featured" }),

    orders.createIndex({ customerId: 1, createdAt: -1 }, { name: "idx_orders_customer" }),
    orders.createIndex({ ownerId: 1, createdAt: -1 }, { name: "idx_orders_owner" }),
    orders.createIndex({ listingId: 1 }, { name: "idx_orders_listing" }),
    orders.createIndex({ status: 1, paymentStatus: 1 }, { name: "idx_orders_status" }),

    payments.createIndex({ orderId: 1 }, { unique: true, name: "uniq_payment_order" }),
    payments.createIndex(
      { transactionId: 1 },
      {
        unique: true,
        partialFilterExpression: { transactionId: { $type: "string" } },
        name: "uniq_payment_transaction",
      },
    ),

    reviews.createIndex({ orderId: 1 }, { unique: true, name: "uniq_review_order" }),
    reviews.createIndex({ listingId: 1, createdAt: -1 }, { name: "idx_reviews_listing" }),
    reviews.createIndex({ ownerId: 1, createdAt: -1 }, { name: "idx_reviews_owner" }),

    ownerApplications.createIndex({ customerId: 1, createdAt: -1 }, { name: "idx_owner_app_customer" }),
    ownerApplications.createIndex({ status: 1, createdAt: -1 }, { name: "idx_owner_app_status" }),

    wishlist.createIndex(
      { userId: 1, listingId: 1 },
      { unique: true, name: "uniq_wishlist_user_listing" },
    ),

    notifications.createIndex({ userId: 1, createdAt: -1 }, { name: "idx_notifications_user" }),
    notifications.createIndex({ userId: 1, isRead: 1 }, { name: "idx_notifications_unread" }),
  ]);
}
