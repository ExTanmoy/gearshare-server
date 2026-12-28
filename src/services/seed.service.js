import { getCollections } from "../config/db.js";
import { DEFAULT_CATEGORIES } from "../utils/constants.js";

export async function seedDefaultCategories() {
  const { categories } = getCollections();
  const count = await categories.countDocuments({});
  if (count > 0) return;

  const now = new Date();
  const docs = DEFAULT_CATEGORIES.map((category) => ({
    ...category,
    createdAt: now,
    updatedAt: now,
  }));

  await categories.insertMany(docs);
  console.log(`Seeded ${docs.length} default marketplace categories.`);
}
