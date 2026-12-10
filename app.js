// Load .env before anything else: controllers read process.env when they are required.
require("dotenv").config();
const express = require("express");
const nocache = require("nocache");
const session = require("express-session");
const { MongoStore } = require("connect-mongo");
const path = require("path");
const app = express();
const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");
// Strip $-operators from query filters, so a login body like {"email": {"$ne": null}}
// cannot match an arbitrary account.
mongoose.set("sanitizeFilter", true);
mongoose.set("strictQuery", true);
const adminRouter = require("./routes/admin");
const userRouter = require("./routes/user");
const landingRouter = require("./routes/landing");
const PORT = process.env.PORT || 4000;
const Category = require("./models/category");
const bodyParser = require("body-parser");
const cron = require("node-cron");
const User = require("./models/users");
const {
  clearCartAndMoveToWishlist,
} = require("./controller/clearCartController");
// Basic browser protections on every response: no framing by other sites (clickjacking), no
// MIME sniffing, and no full URLs leaked in the Referer header to other sites.
app.use((req, res, next) => {
  res.set({
    "X-Frame-Options": "SAMEORIGIN",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  next();
});
// Only the two root files the browser needs. This used to be express.static(__dirname),
// which served the whole project — source code and the .env secrets file included.
app.get("/sw.js", (req, res) => res.sendFile(path.join(__dirname, "sw.js")));
app.get("/manifest.json", (req, res) => res.sendFile(path.join(__dirname, "manifest.json")));
// Health check for the host (Render pings this).
app.get("/healthz", (req, res) =>
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({ ok: mongoose.connection.readyState === 1 })
);
// Behind Render's proxy, so secure cookies and req.ip work.
app.set("trust proxy", 1);

const jsonParser = bodyParser.json();
app.use(jsonParser);
// app.use('/twilio-sms',twilioRouter)

// Helper function to get the category name from ID
app.locals.getCategoryName = async (categoryId) => {
  try {
    const category = await Category.findById(categoryId);
    return category.name;
  } catch (error) {
    // Handle the error appropriately
  }
};

app.use(nocache());
app.use(express.json());
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views")); // independent of the folder it is started from
// Shown on every page: this is a portfolio demo, not a real shop.
app.locals.demoMode = process.env.DEMO_MODE !== "false";
app.locals.finalPrice = require("./utils/price").finalPrice;
// PayPal (Orders v2, sandbox unless PAYPAL_MODE=live) shows only when its keys are set.
app.locals.paypalEnabled = Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
app.use(express.urlencoded({ extended: false }));

// Session middleware should be defined before the router middleware
app.use(
  session({
    // A fixed SESSION_SECRET keeps people signed in across restarts; without one, a random
    // secret per start (everyone is signed out when the server restarts).
    secret: process.env.SESSION_SECRET || uuidv4(),
    // Sessions live in MongoDB ("sessions" collection), not in memory, so logins survive a
    // restart or Render's free-plan sleep. Reuses mongoose's client once connected. Tests run
    // without a database and keep express-session's in-memory store.
    store:
      process.env.NODE_ENV === "test"
        ? undefined
        : MongoStore.create({
            clientPromise: new Promise((resolve) =>
              mongoose.connection.once("open", () => resolve(mongoose.connection.getClient()))
            ),
            ttl: 2 * 60 * 60,
          }),
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 2 * 60 * 60 * 1000,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  })
);

// Load static assets
app.use("/public", express.static(path.join(__dirname, "public")));
app.use("/partials", express.static(path.join(__dirname, "views/partials")));
app.use("/uploads", express.static("uploads"));
// Admin-uploaded images whose file a Render restart wiped: served from MongoDB.
app.get("/uploads/:folder/:name", require("./utils/storedImages").serveStoredImage);

// Fav badge in the navbar (like the cart count) and filled/outline hearts on product cards:
// the signed-in shopper's wishlist, for every page including ones rendered as the answer to a
// form POST (order placed, sign-up). After the static files, so images don't each cost a query.
const Wishlist = require("./models/wishlist");
app.use(async (req, res, next) => {
  if (req.session.user) {
    try {
      const list = await Wishlist.findOne({ user: req.session.user._id }, { products: 1 }).lean();
      res.locals.wishlistCount = list ? list.products.length : 0;
      res.locals.wishlistIds = list ? list.products.map((p) => String(p.product)) : [];
    } catch (e) {
      // the badge is optional; never fail the page over it
    }
  }
  next();
});

app.use("/", userRouter);
app.use("/", adminRouter);
app.use("/", landingRouter);
app.use("/admin", adminRouter);

app.use((req, res, next) => {
  res.locals.message = req.session.message;
  delete req.session.message;
  next();
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).render("error", { error: "", request: req, title: "Error Page" });
});

app.use("*", (req, res) => {
  res.status(404).render("error", { error: "", request: req, title: "Error Page" });
});

/** Connects to MongoDB, seeds an empty database, starts the cart job and the HTTP server. */
function start() {
  mongoose
    .connect(process.env.DB_URI)
    .catch((error) => console.error("MongoDB connection failed:", error.message));
  const db = mongoose.connection;
  db.on("error", (error) => console.error("MongoDB error:", error.message));
  db.once("open", async () => {
    console.log("MongoDB connected");
    // Demo catalogue on an empty database, and the admin login from ADMIN_EMAIL/ADMIN_PASSWORD.
    try {
      const { seedDemo, ensureAdmin } = require("./scripts/seed");
      console.log("Seed:", await seedDemo(), await ensureAdmin());
    } catch (error) {
      console.error("Seed failed:", error.message);
    }
  });
  cron.schedule("*/30 * * * *", () => {
    clearCartAndMoveToWishlist();
  });
  // 0.0.0.0, not the default "::": Render's port scan only saw an IPv4 listener.
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on 0.0.0.0:${PORT}`);
  });
}

// Tests import the app without a database, the cart job or a listening server.
if (require.main === module) start();
module.exports = app;
