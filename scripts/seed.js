/*
  Demo data for the 2026 portfolio revival.

  The 2023 product records lived in a MongoDB Atlas cluster that can no longer be resumed (its
  snapshot's MongoDB version is too old), so the catalogue was rebuilt. Catalogue 2 (Dec 2026):
  every product photo is a free Unsplash photo (Unsplash License; credit not required, given
  anyway on the product page and in the README), cut out onto pure white and squared to
  800x800. Names are generic on purpose: this is a demo shop, not a listing of real brand
  products at real prices. Descriptions are original.

  - seedDemo(): makes sure the categories, the 25 demo products and the banner exist. It runs
    on every start (app.js) and via `npm run seed`, but only changes products when the stored
    catalogue version is older than CATALOGUE_VERSION, so edits made in the admin panel stay.
    An upgrade updates each old product in place (matched by its old title, `was`), keeping
    its _id so existing orders, carts and wishlists still point at a real product.
  - ensureAdmin(): creates or updates the admin login from ADMIN_EMAIL + ADMIN_PASSWORD
    (set by the owner on the host; never committed). The password is stored as a bcrypt hash.
*/
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const Admin = require("../models/admin");
const Category = require("../models/category");
const Product = require("../models/product");
const Carousel = require("../models/carousel");

const CATALOGUE_VERSION = 3; // 3: extra photos (same photographer, same shoot) for 5 products

const CATEGORIES = [
  { name: "Headphones", description: "Over-ear and on-ear headphones", offerpercentage: 10 },
  { name: "Earbuds", description: "True wireless earbuds", offerpercentage: 0 },
  { name: "Earphones", description: "Wired and neckband earphones", offerpercentage: 0 },
  { name: "Speakers", description: "Portable and smart speakers", offerpercentage: 5 },
  { name: "Accessories", description: "Stands, amplifiers and more", offerpercentage: 0 },
];

// [title, category, price (INR), description, images, photo credit, title it replaces in catalogue 1]
const PRODUCTS = [
  ["Noise Cancelling Over Ear Headphones", "Headphones", 24999, "Over-ear headphones with active noise cancelling, a mesh headband and cushioned cups for all-day listening.", ["unsplash-r2uugFQvAZ0.jpg"], "Stefan Riedl"],
  ["Marbled Bluetooth Speaker Ocean", "Speakers", 5999, "Hand-marbled portable speaker in ocean blues, so no two are alike. Rechargeable, with a perforated front grille.", ["unsplash-QV41ArqYbIE.jpg", "unsplash-dWzHgzm6TJ0.jpg", "unsplash-v-i5lzRiSPc.jpg", "unsplash-OgF4W7opw_U.jpg"], "gomi", "Portable Bluetooth Speaker"],
  ["Classic Wireless Earbuds White", "Earbuds", 2999, "Lightweight stem earbuds with a relaxed open fit, for calls, podcasts and music.", ["unsplash-NuOGFo4PudE.jpg"], "Kuiye Chen", "In Ear Wired Earphones"],
  ["Wireless Earbuds With Case", "Earbuds", 14999, "Noise-cancelling in-ear earbuds that charge in a pocket-size magnetic case.", ["unsplash-wscuT4NtHXE.jpg"], "Nidheesh Kavalan"],
  ["Desktop Headphone Amplifier", "Accessories", 8999, "Compact desktop amplifier with a volume knob and a 6.3 mm output, for driving studio headphones.", ["unsplash-wkJKmEvOps8.jpg"], "Blaz Erzetic", "Earbud Carrying Case"],
  ["Wireless Over Ear Headphones", "Headphones", 9999, "Closed-back wireless headphones with soft cushioned ear cups and a fold-flat design for travel.", ["unsplash-0QAe85hi_Mw.jpg"], "Cosmin Ursea"],
  ["Wood Cup Open Back Headphones", "Headphones", 18999, "Open-back headphones with wooden cups and a self-adjusting headband, for a wide, natural sound.", ["unsplash-tqAmHGbIPdM.jpg", "unsplash-z1Y7CykA5Z8.jpg"], "Blaz Erzetic", "Leather Wired Headphones"],
  ["Studio Wired Headphones", "Headphones", 3499, "Lightweight wired headphones with swivel ear cups and a single-sided cable.", ["unsplash-LSNJ-pltdu8.jpg"], "Kiran CK"],
  ["Bass Boost Wireless Headphones", "Headphones", 4999, "Wireless headphones tuned for deep bass, with wood-inlay ear cups and on-ear controls.", ["unsplash-OnUG2D_cWpg.jpg"], "Andrey Matveev"],
  ["Red On Ear Wired Headphones", "Headphones", 1299, "Light, colourful on-ear headphones for school, travel and everyday music.", ["unsplash-Tt_TIhVpYoM.jpg"], "Yarenci Hdz"],
  ["Sport Wireless Earbuds", "Earbuds", 3999, "Secure-fit wireless earbuds that shrug off sweat, with a pocket charging case.", ["unsplash-mru38VH7tII.jpg"], "insung yoon"],
  ["Wireless Earbuds Pro", "Earbuds", 12999, "In-ear earbuds with silicone tips, active noise cancelling and a wireless charging case.", ["unsplash-r8rYXthJOZw.jpg"], "insung yoon", "Wireless Earbuds Midnight Blue"],
  ["Mini Portable Speaker Grey", "Speakers", 2999, "Pocket-size speaker with a wrist strap, for walks, picnics and the shower.", ["unsplash-WB52caEpmI.jpg"], "Lynda Sanchez"],
  ["Home Smart Speaker White", "Speakers", 19999, "Room-filling smart speaker wrapped in white mesh fabric, made for the shelf or the kitchen counter.", ["unsplash-Fj7l30GcAEQ.jpg"], "Nicolas Lafargue", "Home Bluetooth Speaker"],
  ["Compact Smart Speaker Grey", "Speakers", 3499, "Palm-size smart speaker in grey fabric, for the bedside, the desk or a small room.", ["unsplash-en-9cltURag.jpg"], "Moritz Kindler", "Compact Speaker White"],
  ["True Wireless Earbuds Plus", "Earbuds", 9999, "True wireless earbuds with a slim flip-top case and touch controls.", ["unsplash-pCLu1XhmGiU.jpg"], "insung yoon", "Classic Wired Earbuds White"],
  ["Metal In Ear Earphones", "Earphones", 1799, "In-ear earphones with brushed metal housings and a tangle-resistant cable.", ["unsplash-qhqFVkrArIA.jpg"], "Behnam Norouzi"],
  ["Planar Open Back Headphones", "Headphones", 34999, "Planar magnetic open-back headphones with wooden housings and metal grilles.", ["unsplash-80VLgM7z6yw.jpg", "unsplash-POSEpGFATJ0.jpg"], "Blaz Erzetic", "Pro In Ear Monitors"],
  ["Open Back Studio Headphones", "Headphones", 29999, "Open-back studio headphones with a suspension headband and metal grilles, built for long mixing sessions.", ["unsplash-FVO8Brah-yM.jpg", "unsplash-_KwrqAbjrbE.jpg"], "Blaz Erzetic", "Gaming Headset With Mic"],
  ["Everyday Wireless Headphones", "Headphones", 5999, "Comfortable wireless headphones in sand and grey, for work calls, music and everything in between.", ["unsplash-L0NApha-j0w.jpg"], "Suleman Serwar"],
  ["Over Ear Headphones Forest Green", "Headphones", 21999, "Over-ear headphones with a knit mesh headband and aluminium cups in deep forest green.", ["unsplash-uNC9-RgzjTA.jpg", "unsplash-P7KF3cTRKcE.jpg", "unsplash-yDC3NXxrtyc.jpg"], "Sam Grozyan", "Foldable Headphones Black"],
  ["Mini Smart Speaker Midnight", "Speakers", 8999, "Round smart speaker in midnight mesh with a glowing touch top.", ["unsplash-EZL-sB9tFfI.jpg"], "Robert Stump", "Noise Cancelling Headphones Matte Black"],
  ["Headphone Stand With Oak Base", "Accessories", 2999, "Black metal headphone stand on a solid oak base.", ["unsplash-gmD-3m5caxM.jpg"], "Blaz Erzetic", "Walnut Headphone Stand"],
  ["Curved Headphone Stand Black", "Accessories", 1999, "Curved black stand that holds headphones by the headband and keeps the desk clear.", ["unsplash-E1n-5Emx38M.jpg"], "Mathew Schwartz", "Oak Headphone Stand"],
  ["Marbled Bluetooth Speaker Lime", "Speakers", 5999, "Hand-marbled portable speaker in lime and teal, so no two are alike.", ["unsplash-xrXQ9dizarg.jpg", "unsplash-b9-r9L52UVI.jpg", "unsplash-54IdCUzNWFA.jpg"], "gomi", "Metal Headphone Stand Black"],
];

// The landing page shows one active carousel and slides through its images; its heading and
// subHeading scroll across the page. Banners are made from the catalogue's own photos
// (G:/tmp/ss-img/final via the banner script); an upgrade resets the seeded banner's images.
const BANNERS = [
  [
    "Sound that goes everywhere",
    "Headphones, earbuds and speakers for every day",
    ["banner-headphones.jpg", "banner-speaker.jpg", "banner-smart-speaker.jpg"],
  ],
];

async function seedDemo() {
  const meta = mongoose.connection.collection("meta");
  const stored = await meta.findOne({ _id: "catalogue" });
  if (stored && stored.version >= CATALOGUE_VERSION) return { catalogue: stored.version };

  const ids = {};
  for (const c of CATEGORIES) {
    const doc = await Category.findOneAndUpdate(
      { name: c.name },
      { $setOnInsert: { ...c, status: "active" } },
      { upsert: true, new: true }
    );
    ids[c.name] = doc._id;
  }
  let updated = 0;
  let created = 0;
  for (const [title, category, price, description, images, credit, was] of PRODUCTS) {
    const fields = { title, category: ids[category], price, description, images, photoCredit: `${credit} on Unsplash` };
    // trusted(): sanitizeFilter would otherwise turn the $in into a literal match.
    const existing = await Product.findOne({ title: mongoose.trusted({ $in: [title, was || title] }) });
    if (existing) {
      await Product.updateOne({ _id: existing._id }, { $set: fields });
      updated++;
    } else {
      await Product.create({ ...fields, status: "active", view: "unblocked", stock: 25 });
      created++;
    }
  }
  for (const [heading, subHeading, images] of BANNERS) {
    await Carousel.updateOne(
      { heading },
      { $set: { subHeading, images }, $setOnInsert: { carouselstatus: "active" } },
      { upsert: true }
    );
  }
  await meta.updateOne({ _id: "catalogue" }, { $set: { version: CATALOGUE_VERSION, at: new Date() } }, { upsert: true });
  return { catalogue: CATALOGUE_VERSION, updated, created };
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

module.exports = { seedDemo, ensureAdmin, PRODUCTS, CATEGORIES, BANNERS, CATALOGUE_VERSION };

if (require.main === module) {
  require("dotenv").config();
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
