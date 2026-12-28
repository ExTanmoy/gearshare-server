export const ROLES = Object.freeze({
  ADMIN: "admin",
  OWNER: "owner",
  CUSTOMER: "customer",
});

export const OWNER_STATUSES = Object.freeze({
  NONE: "none",
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
});

export const LISTING_CONDITIONS = Object.freeze([
  "new",
  "like-new",
  "used",
  "refurbished",
]);

export const LISTING_STATUSES = Object.freeze([
  "pending",
  "approved",
  "rejected",
  "sold",
  "active",
  "removed",
]);

export const PUBLIC_LISTING_STATUSES = Object.freeze(["approved", "active"]);

export const ORDER_STATUSES = Object.freeze([
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
]);

export const PAYMENT_STATUSES = Object.freeze([
  "unpaid",
  "paid",
  "failed",
  "refunded",
]);

export const PAYMENT_RECORD_STATUSES = Object.freeze([
  "pending",
  "paid",
  "failed",
  "refunded",
]);

export const APPLICATION_STATUSES = Object.freeze([
  "pending",
  "approved",
  "rejected",
]);

export const DEFAULT_CATEGORIES = [
  {
    name: "Construction Equipment",
    description: "Drills, mixers, excavators, scaffolding, and heavy-duty jobsite gear.",
    image: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=900&q=80",
    isActive: true,
  },
  {
    name: "Photography Equipment",
    description: "Cameras, lenses, lighting kits, drones, and studio accessories.",
    image: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=900&q=80",
    isActive: true,
  },
  {
    name: "Vehicles & Transportation",
    description: "Cargo vans, utility trucks, trailers, and moving equipment.",
    image: "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=900&q=80",
    isActive: true,
  },
  {
    name: "Agriculture Equipment",
    description: "Tillers, pumps, sprayers, harvesters, and field-ready tools.",
    image: "https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=900&q=80",
    isActive: true,
  },
  {
    name: "Electronics",
    description: "Generators, audio gear, projectors, laptops, and tech hardware.",
    image: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=900&q=80",
    isActive: true,
  },
  {
    name: "Event Equipment",
    description: "Tents, sound systems, staging, chairs, and lighting for gatherings.",
    image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=900&q=80",
    isActive: true,
  },
];
