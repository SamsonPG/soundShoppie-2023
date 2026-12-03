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

// Only products whose original photos exist at full size (600x800 or 535x400): the other 2023
// uploads survive only as 100x100 thumbnails, which look blurry on a product page.
const PRODUCTS = [
  ["Noise Cancelling Over Ear Headphones", "Headphones", 24999, "Wireless over-ear headphones with active noise cancelling, a soft headband and up to 24 hours of listening on a charge.", ["1688621031313-thumbnail-003aqc45mbl_1_.jpg", "1685716829889-thumbnail.jpg", "1685720939512-thumbnail.jpg", "1685721103906-thumbnail.jpg"]],
  ["Portable Bluetooth Speaker", "Speakers", 12999, "Water-resistant portable speaker with a carry strap, built for the beach, the park and the shower.", ["1685699874813-thumbnail.jpeg", "1685720142592-thumbnail.jpg", "1685721447815-thumbnail.jpeg"]],
  ["In Ear Wired Earphones", "Earphones", 899, "Lightweight wired in-ear earphones with an inline microphone for calls.", ["1685727527778-thumbnail.jpg", "1685717947149-thumbnail.jpg", "1685717076278-thumbnail.jpg"]],
  ["Wireless Earbuds With Case", "Earbuds", 19999, "True wireless noise-cancelling earbuds in a fabric-wrapped charging case.", ["1685717848528-thumbnail.jpg"]],
  ["Earbud Carrying Case", "Accessories", 1299, "Protective earbud case with a metal clip to hang it on a bag.", ["1688534618229-thumbnail.jpg", "1688551983894-thumbnail.jpg", "1688621075737-thumbnail-003aqceb2cvbk-_4_.jpg"]],

  // Added 2026 with free photos from Unsplash (Unsplash License: free to use, credit not
  // required — given anyway, on the product page and in the README). Generic names on purpose:
  // the photos are not of a particular brand's model. Descriptions are original.
  ["Wireless Over Ear Headphones", "Headphones", 9999, "Closed-back wireless headphones with soft cushioned ear cups and a fold-flat design for travel. Photo: Cosmin Ursea on Unsplash.", ["unsplash-0QAe85hi_Mw.jpg"]],
  ["Leather Wired Headphones", "Headphones", 6499, "On-ear headphones with brushed metal cups and a tan leather headband, wired for zero lag. Photo: Lee Campbell on Unsplash.", ["unsplash-GI6L2pkiZgQ.jpg"]],
  ["Studio Wired Headphones", "Headphones", 3499, "Lightweight wired headphones with swivel ear cups and a single-sided cable. Photo: Kiran CK on Unsplash.", ["unsplash-LSNJ-pltdu8.jpg"]],
  ["Bass Boost Wireless Headphones", "Headphones", 4999, "Wireless headphones tuned for deep bass, with on-ear controls and a built-in microphone. Photo: C D-X on Unsplash.", ["unsplash-PDX_a_82obo.jpg"]],
  ["Red On Ear Wired Headphones", "Headphones", 1299, "Light, colourful on-ear headphones for school, travel and everyday music. Photo: Yarenci Hdz on Unsplash.", ["unsplash-Tt_TIhVpYoM.jpg"]],
  ["Sport Wireless Earbuds", "Earbuds", 3999, "Secure-fit wireless earbuds that shrug off sweat, with a pocket charging case. Photo: Roger Cai on Unsplash.", ["unsplash-HuTUDQqr88c.jpg"]],
  ["Wireless Earbuds Midnight Blue", "Earbuds", 2499, "Compact wireless earbuds with touch controls and a slim charging case. Photo: TheRegisti on Unsplash.", ["unsplash-qt9_OfTaaeY.jpg"]],
  ["Mini Portable Speaker Grey", "Speakers", 2999, "Pocket-size speaker with a wrist strap, for walks, picnics and the shower. Photo: Lynda Sanchez on Unsplash.", ["unsplash-WB52caEpmI.jpg"]],
  ["Home Bluetooth Speaker", "Speakers", 8999, "Room-filling speaker with a fabric grille, made for the shelf or the desk. Photo: Jonas Jacobsson on Unsplash.", ["unsplash-VSYq9nS-fY0.jpg"]],
  ["Compact Speaker White", "Speakers", 1999, "Small square speaker with a leather loop, ideal for the bedside. Photo: Nicolas J Leclercq on Unsplash.", ["unsplash-gbG65gRAGx4.jpg"]],
  ["Classic Wired Earbuds White", "Earphones", 499, "Simple wired earbuds with a 3.5 mm plug, for phones, laptops and long commutes. Photo: Arturo Añez on Unsplash.", ["unsplash-8tl8K-2aINQ.jpg"]],
  ["Metal In Ear Earphones", "Earphones", 1799, "In-ear earphones with brushed metal housings and a tangle-resistant cable. Photo: Behnam Norouzi on Unsplash.", ["unsplash-qhqFVkrArIA.jpg"]],
  ["Pro In Ear Monitors", "Earphones", 14999, "Stage-style in-ear monitors with a detachable braided cable and a snug, noise-blocking fit. Photos: Zakir Hussain on Unsplash.", ["unsplash-nbaU01ActXc.jpg", "unsplash-Q4esO4mwiFw.jpg", "unsplash-J5ljA1IiHig.jpg"]],
  ["Gaming Headset With Mic", "Headphones", 3999, "Over-ear gaming headset with a boom microphone and soft ear cushions for long sessions. Photo: Fausto Sandoval on Unsplash.", ["unsplash-w5m3PIGvkqI.jpg"]],
  ["Everyday Wireless Headphones", "Headphones", 5999, "Comfortable wireless headphones for work calls, music and everything in between. Photo: Ales Nesetril on Unsplash.", ["unsplash-tSJ6HVplkko.jpg"]],
  ["Foldable Headphones Black", "Headphones", 2499, "Lightweight headphones that fold flat to slip into a bag. Photo: N1CE on Unsplash.", ["unsplash-z9lkA2Jhyss.jpg"]],
  ["Noise Cancelling Headphones Matte Black", "Headphones", 14999, "Premium over-ear headphones with a matte finish and active noise cancelling. Photo: Jason Leung on Unsplash.", ["unsplash-xR4JHzr69Og.jpg"]],
  ["Walnut Headphone Stand", "Accessories", 2999, "Hand-finished walnut stand that keeps headphones off the desk and the headband in shape. Photo: Faizur Rehman on Unsplash.", ["unsplash-SrJA7t3Tsmc.jpg"]],
  ["Oak Headphone Stand", "Accessories", 1999, "Minimal oak block stand with a curved hanger. Photo: Workperch on Unsplash.", ["unsplash-G8UAl_XAnJs.jpg"]],
  ["Metal Headphone Stand Black", "Accessories", 1499, "Sturdy black metal stand with a weighted base. Photo: Charles Patterson on Unsplash.", ["unsplash-8NHxsdy_CII.jpg"]],
];

// The landing page shows one active carousel and slides through its images; its heading and
// subHeading scroll across the page. Banners were made in 2026 from the product photos.
const BANNERS = [
  [
    "Sound that goes everywhere",
    "Headphones, earbuds and speakers for every day",
    ["banner-headphones.jpg", "banner-speaker.jpg", "banner-earbuds.jpg"],
  ],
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
  for (const [heading, subHeading, images] of BANNERS) {
    await Carousel.updateOne(
      { heading },
      { $setOnInsert: { heading, subHeading, images, carouselstatus: "active" } },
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
