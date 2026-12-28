import { getCollections } from "../../config/db.js";
import { PUBLIC_LISTING_STATUSES } from "../../utils/constants.js";
import { escapeRegex, serializeId } from "../../utils/mongo.js";

export async function findRelevantListingsForQuery(queryText = "", limit = 12) {
  const { listings, categories } = getCollections();
  const baseQuery = { status: { $in: PUBLIC_LISTING_STATUSES } };

  const text = String(queryText || "").trim();
  const priceMatch = text.match(/(\d[\d,]*)/);
  const maxPrice =
    /(?:under|below|less than|within|নিচে|কম|মধ্যে)/i.test(text) && priceMatch
      ? Number(priceMatch[1].replace(/,/g, ""))
      : null;

  const searchQuery = { ...baseQuery };
  if (maxPrice && Number.isFinite(maxPrice) && maxPrice > 0) {
    searchQuery.price = { $lte: maxPrice };
  }

  const keywords = text
    .toLowerCase()
    .split(/[^a-z0-9\u0980-\u09ff]+/i)
    .filter((w) => w.length >= 3 && !["the", "and", "for", "with", "under", "below", "need", "want", "show", "find", "give", "bdt", "taka"].includes(w))
    .slice(0, 5);

  if (keywords.length > 0) {
    searchQuery.$or = keywords.flatMap((kw) => [
      { title: { $regex: escapeRegex(kw), $options: "i" } },
      { description: { $regex: escapeRegex(kw), $options: "i" } },
      { categoryName: { $regex: escapeRegex(kw), $options: "i" } },
      { location: { $regex: escapeRegex(kw), $options: "i" } },
      { condition: { $regex: escapeRegex(kw), $options: "i" } },
    ]);
  }

  let items = await listings
    .find(searchQuery)
    .sort({ isFeatured: -1, views: -1, createdAt: -1 })
    .limit(limit)
    .toArray();

  // Fallback: return recent approved listings so assistant always knows real inventory
  if (items.length === 0) {
    items = await listings
      .find(baseQuery)
      .sort({ isFeatured: -1, createdAt: -1 })
      .limit(Math.min(limit, 8))
      .toArray();
  }

  const activeCategories = await categories
    .find({ isActive: true })
    .project({ name: 1 })
    .toArray();

  return {
    categories: activeCategories.map((c) => c.name),
    listings: items.map((doc) => {
      const s = serializeId(doc);
      return {
        id: s.id,
        title: s.title,
        price: s.price,
        condition: s.condition,
        categoryName: s.categoryName || "",
        location: s.location,
        status: s.status,
      };
    }),
  };
}
