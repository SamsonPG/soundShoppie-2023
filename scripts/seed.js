/*
  Demo data for the 2026 portfolio revival.

  The 2023 product records lived in a MongoDB Atlas cluster that can no longer be resumed
  (its snapshot's MongoDB version is too old), so the catalogue is rebuilt from the product
  photos still in uploads/product. Names are generic on purpose: this is a demo shop, not a
  listing of real brand products at real prices. Banners use product-only images (the 2023
  carousel also held celebrity campaign photos, which are left out).

  - seedDemo(): adds categories, products and banners only when the shop has no products,
    so it never overwrites edits made in the admin panel. Runs on start (app.js) and via
    `npm run seed`.
  - ensureAdmin(): creates or updates the admin login from ADMIN_EMAIL + ADMIN_PASSWORD
    (set by the owner on the host; never committed). The password is stored as a bcrypt hash.
*/
const bcrypt = require("bcryptjs");
const Admin = require("../models/admin");
const Category = require("../models/category");
const Product = require("../models/product");
const Carousel = require("../models/carousel");

const CATEGORIES = [
  { name: "Headphones", description: "Over-ear and on-ear headphones", offerpercentage: 10 },
  { name: "Earbuds", description: "True wireless earbuds", offerpercentage: 0 },
  { name: "Earphones", description: "Wired and neckband earphones", offerpercentage: 0 },
  { name: "Speakers", description: "Portable Bluetooth speakers", offerpercentage: 5 },
  { name: "Accessories", description: "Music players, cases and more", offerpercentage: 0 },
];

const PRODUCTS = [
  ["Noise Cancelling Over Ear Headphones", "Headphones", 24999, "Wireless over-ear headphones with active noise cancelling and up to 24 hours of battery.", ["1685399239999-thumbnail.jpg", "1685399240016-thumbnail.jpg", "1685716829889-thumbnail.jpg"]],
  ["Studio Monitor Headphones", "Headphones", 8999, "Closed-back wired headphones for recording and mixing, with a coiled cable.", ["1685399599439-thumbnail.jpg", "1685399599459-thumbnail.jpg"]],
  ["Lightweight On Ear Headphones", "Headphones", 1499, "Foldable on-ear headphones for everyday listening.", ["1685399732593-thumbnail.jpg", "1685399732610-thumbnail.jpg"]],
  ["Wireless Earbuds Black", "Earbuds", 19999, "True wireless noise-cancelling earbuds with a pocketable charging case.", ["1685399393322-thumbnail.jpg", "1685399031954-thumbnail.jpg"]],
  ["Wireless Earbuds White", "Earbuds", 19999, "True wireless noise-cancelling earbuds in white.", ["1685399393338-thumbnail.jpg", "1685399031940-thumbnail.jpg"]],
  ["Compact Wireless Earbuds", "Earbuds", 7999, "Small, light earbuds with a compact charging case.", ["1685399853703-thumbnail.jpg", "1685399854043-thumbnail.jpg"]],
  ["In Ear Wired Earphones", "Earphones", 899, "Wired in-ear earphones with an inline microphone.", ["1685400009648-thumbnail.jpg", "1685400009664-thumbnail.jpg", "1685717947149-thumbnail.jpg"]],
  ["Wireless Neckband Earphones", "Earphones", 1999, "Bluetooth neckband earphones with magnetic earbuds.", ["1685400198567-thumbnail.jpg"]],
  ["Portable Bluetooth Speaker", "Speakers", 12999, "Waterproof portable speaker with a carry strap.", ["1685400632346-thumbnail.jpg", "1685699874813-thumbnail.jpeg", "1685715310131-thumbnail.jpeg"]],
  ["Digital Music Player", "Accessories", 7499, "Compact music player with a colour screen and FM radio.", ["1685400859980-thumbnail.jpg", "1685401418829-thumbnail.jpg", "1685401418847-thumbnail.jpg"]],
  ["Earbud Carrying Case", "Accessories", 1299, "Fabric-wrapped protective case with a clip.", ["1685399031924-thumbnail.jpg", "1685399031966-thumbnail.jpg", "1688534618229-thumbnail.jpg"]],
];

const BANNERS = [
  ["Sound that goes everywhere", "Portable speakers built for the outdoors", "1688977704415-thumbnail.jpg"],
  ["Quiet when you need it", "Noise cancelling headphones", "1688977858627-thumbnail.jpg"],
  ["Hear every detail", "Headphones for work and play", "1689003135618-thumbnail.jpg"],
];

async function seedDemo() {
  if ((await Product.estimatedDocumentCount()) > 0) return { seeded: false };
  const ids = {};
  for (const c of CATEGORIES) {
    const doc = await Category.findOneAndUpdate(
      { name: c.name },
      { $setOnInsert: { ...c, status: "active" } },
      { upsert: true, new: true }
    );
    ids[c.name] = doc._id;
  }
  for (const [title, category, price, description, images] of PRODUCTS) {
    await Product.updateOne(
      { title },
      { $setOnInsert: { title, category: ids[category], price, description, images, status: "active", view: "unblocked", stock: 25 } },
      { upsert: true }
    );
  }
  for (const [heading, subHeading, image] of BANNERS) {
    await Carousel.updateOne(
      { heading },
      { $setOnInsert: { heading, subHeading, images: [image], carouselstatus: "active" } },
      { upsert: true }
    );
  }
  return { seeded: true, products: PRODUCTS.length };
}

async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) return { admin: "not configured" };
  if (password.length < 12) {
    console.warn("ADMIN_PASSWORD must be at least 12 characters; admin login not created.");
    return { admin: "password too short" };
  }
  const existing = await Admin.findOne({ email });
  if (existing && (await bcrypt.compare(password, existing.password))) return { admin: "unchanged" };
  const hash = await bcrypt.hash(password, 12);
  await Admin.updateOne({ email }, { $set: { email, password: hash } }, { upsert: true });
  return { admin: existing ? "password updated" : "created" };
}

module.exports = { seedDemo, ensureAdmin, PRODUCTS, CATEGORIES, BANNERS };

if (require.main === module) {
  require("dotenv").config();
  const mongoose = require("mongoose");
  mongoose.set("sanitizeFilter", true);
  mongoose
    .connect(process.env.DB_URI)
    .then(async () => {
      console.log(await seedDemo(), await ensureAdmin());
      await mongoose.disconnect();
    })
    .catch((error) => {
      console.error("Seed failed:", error.message);
      process.exit(1);
    });
}
