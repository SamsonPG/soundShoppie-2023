const express = require("express");
const mongoose = require("mongoose");
const userRouter = express.Router();
const User = require("../models/users");
const { setUserPhoto } = require("../utils/userPhoto");
const multer = require("multer");
const sharp = require("sharp");
const path = require("path");
const fs = require("fs");
const app = express();
const Product = require("../models/product");
const Category = require("../models/category");
const categoryController = require("../controller/categoryController");
const productController = require("../controller/productController");
const {
  sendOTP,
  verifyOTP,
  sendOTPSignup,
  verifyOTPSignup,
  sendOTPForgotPassword,
  verifyOTPForgotPassword,
  verifyChangePassword,
} = require("../controller/twilio-sms");
const bcrypt = require("bcryptjs");
const Cart = require("../models/cart");
const Order = require("../models/order");
const cartController = require("../controller/cartController");
const userController = require("../controller/userController");
const orderController = require("../controller/orderController");
const wishlistController = require("../controller/wishlistController");
const razorpayController = require("../controller/razorpayController");
const userProfileController = require("../controller/userProfileController");

const { ownAccount, ownOrder } = require("../middlewares/ownership");
const sameSiteOnly = require("../middlewares/sameSiteOnly");
const Carousel = require("../models/carousel");
const {
  refreshUserSession,
  userLoginVerify,
  startUserSession,
} = require("../middlewares/middlewares");
const { tooManyAttempts, recordFailure, recordSuccess } = require("../middlewares/loginLimiter");
const paypalController = require("../controller/paypalController");

// Apply the middleware to all routes
userRouter.use(refreshUserSession);

userRouter.post("/login", async (req, res) => {
  try {
    if (tooManyAttempts(req)) {
      return res.status(429).render("user/login", {
        title: "Login",
        msg: "Too many wrong passwords. Please try again in 15 minutes.",
      });
    }
    const user = await User.findOne({ email: req.body.email });

    if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.password))) {
      // Invalid credentials or user not found
      recordFailure(req);
      return res.render("user/login", {
        title: "Login",
        msg: "Invalid email or password",
      });
    }

    if (user.access === "blocked") {
      // User is blocked
      return res.render("user/login", {
        title: "Login",
        msg: "User is blocked",
      });
    }

    recordSuccess(req);
    user.isLoggedIn = true;
    await user.save();
    await startUserSession(req, user); // fresh session id, no password hash in it
    res.redirect("/userHome"); // redirect to the user home page
  } catch (error) {
    res.render("user/login", { title: "Login", msg: "Wrong details" });
  }
});

// Configure multer storage and destination
// uploads/ is git-ignored, so on a fresh deploy uploads/user doesn't exist and multer (with a
// destination function) won't create it: every sign-up with a profile photo used to fail.
fs.mkdirSync("uploads/user", { recursive: true });
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/user"); // Specify the folder where the uploaded files will be stored
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, "image-" + uniqueSuffix + ".jpeg"); // Generate a unique filename for the uploaded file
  },
});

// Create multer instance
const upload = multer({ storage: storage, ...require("../middlewares/uploadLimits") });

// Serve the user's image: from MongoDB (utils/userPhoto.js), else an old photo still on disk,
// else the default avatar (Render's disk is wiped on restart, so old files disappear).
userRouter.get("/userimage/:image", async (req, res) => {
  // basename only: "/userimage/..%2F..%2F.env" used to resolve outside uploads/user.
  const image = path.basename(String(req.params.image || ""));
  if (!image || image.startsWith(".")) return res.status(404).end();
  if (User.db.readyState === 1) {
    const owner = await User.findOne({ image }).select("+imageData").catch(() => null);
    if (owner && owner.imageData) return res.type("jpeg").send(owner.imageData);
  }
  const file = path.join(__dirname, "..", "uploads", "user", image);
  if (fs.existsSync(file)) return res.sendFile(file);
  res.redirect("/public/images/default-avatar.svg");
});

userRouter.get(
  "/userProfile",
  refreshUserSession,
  userLoginVerify,
  async (req, res) => {
    if (req.session.user && req.session.user.access !== "blocked") {
      const userId = req.session.user._id;
      const cart = await Cart.findOne({ user: userId });
      res.render("user/userProfile", {
        title: "User Profile",
        user: req.session.user,
        message: req.session.message,
        cart: cart,
      });
    } else {
      res.render("user/signup", { title: "Sign Up" });
    }
  }
);

userRouter.get("/userlogout", refreshUserSession, async (req, res) => {
  if (req.session.user) {
    const userId = req.session.user._id;
    const user = await User.findOne({ _id: userId });
    if (user) {
      user.isLoggedIn = false;
      await user.save();
    }
  }
  req.session.user = null;
  const ITEMS_PER_PAGE = 8; // Number of items to display per page
  try {
    const page = req.query.page ? parseInt(req.query.page) : 1;
    const startIndex = (page - 1) * ITEMS_PER_PAGE;

    const totalProductCount = await productController.getTotalProductCount();
    const totalPages = Math.ceil(totalProductCount / ITEMS_PER_PAGE);

    const products = await productController.paginationgetProducts(req, res); // Pass the request and response objects

    const categories = await Category.find(); // Fetch categories from the database
    const carousel = await Carousel.findOne({ carouselstatus: "active" });
    res.render("user/landingPage", {
      title: "Home Page",
      products,
      categories,
      page,
      totalPages,
      carousel: carousel,
    });
  } catch (error) {
    res.render("error", { error: "An error occurred.", title: "Error Page" });
  }
});

userRouter.get("/signupMobile", refreshUserSession, (req, res) => {
  if (req.session.user && req.session.user.access !== "blocked") {
    // User session exists, redirect to userHome
    res.redirect("/userHome");
  } else {
    res.render("user/signupMobile", { title: "Sign Up" });
  }
});
userRouter.get("/signup.", refreshUserSession, (req, res) => {
  if (req.session.user && req.session.user.access !== "blocked") {
    // User session exists, redirect to userHome
    res.redirect("/userHome");
  } else {
    res.render("user/signup", { title: "Sign Up" });
  }
});

// The sign-in page has lived at "/login." since 2023 and every link uses it; a typed /login gets there too.
userRouter.get("/login", (req, res) => res.redirect(301, "/login."));

userRouter.get("/login.", refreshUserSession, (req, res) => {
  if (req.session.user && req.session.user.access !== "blocked") {
    // User session exists, redirect to userHome
    res.redirect("/userHome");
  } else {
    res.render("user/login", { title: "Login" });
  }
});

userRouter.get("/mobilelogin", refreshUserSession, (req, res) => {
  if (req.session.user && req.session.user.access !== "blocked") {
    // User session exists, redirect to userHome
    res.redirect("/userHome");
  } else {
    res.render("user/mobilelogin", { title: "Login" });
  }
});
userRouter.get("/loginForgotPassword", refreshUserSession, (req, res) => {
  if (req.session.user && req.session.user.access !== "blocked") {
    // User session exists, redirect to userHome
    res.redirect("/userHome");
  } else {
    res.render("user/loginForgotPassword", { title: "Forgot Password" });
  }
});
userRouter.post(
  "/sendOTP/forgotPassword",
  refreshUserSession,
  sendOTPForgotPassword
);
userRouter.post(
  "/verifyOTP/forgotPassword",
  refreshUserSession,
  verifyOTPForgotPassword
);
userRouter.post(
  "/otp/changePassword",
  refreshUserSession,

  verifyChangePassword
);
// send-otp
userRouter.post("/sendotp", sendOTP);

userRouter.post("/verifyOTP", verifyOTP);

userRouter.post(
  "/sendOTPSignup",
  refreshUserSession,
  upload.single("image"),
  sendOTPSignup
);
userRouter.post(
  "/verifyOTPSignup",
  refreshUserSession,
  upload.single("image"),

  verifyOTPSignup
);

// Add user from home signup

userRouter.post(
  "/homeadd",
  refreshUserSession,
  upload.single("image"),
  async (req, res) => {
    try {
      const existingUser = await User.findOne({ email: req.body.email });

      if (existingUser) {
        // User with the same email already exists
        return res.render("user/signup", {
          title: "Sign Up",
          msg: "Email Already Exists",
        });
      }

      const existingMobileUser = await User.findOne({
        mobile: req.body.mobile,
      });

      if (existingMobileUser) {
        // User with the same mobile number already exists
        return res.render("user/signup", {
          title: "Sign Up",
          msg: "Mobile Number Already Exists",
        });
      }

      if (req.session.user && req.session.user.access !== "blocked") {
        // An active user exists, redirect to userHome
        return res.redirect("/userHome");
      }
      if (!req.body.password || String(req.body.password).length < 8) {
        return res.render("user/signup", {
          title: "Sign Up",
          msg: "Choose a password of at least 8 characters",
        });
      }
      const saltRounds = 10; // Number of salt rounds for bcrypt

      // Hash the password using bcrypt
      const hashedPassword = await bcrypt.hash(req.body.password, saltRounds);

      // Create a new user object with the hashed password
      const user = new User({
        name: req.body.name,
        email: req.body.email,
        mobile: req.body.mobile,
        password: hashedPassword,
      });

      if (req.file) await setUserPhoto(user, req.file);
      user.isLoggedIn = true;
      await user.save();

      await startUserSession(req, user); // fresh session id, no password hash in it

      const page = 1; // Set the page value to 1 for the initial rendering
      const limit = 8; // Set the limit value as per your requirements

      const totalProductCount = await productController.getTotalProductCount();
      const totalPages = Math.ceil(totalProductCount / limit);
      const startIndex = (page - 1) * limit;

      const products = await productController.paginationgetProducts(
        { query: { page, limit } },
        { json: () => {} }
      );
      const categories = await Category.find(); // Fetch categories from the database

      const thumbnailUrl = req.file ? "/uploads/user/" + user.image : null;
      const userId = req.session.user._id;
      const cart = await Cart.findOne({ user: userId });

      const carousel = await Carousel.findOne({ carouselstatus: "active" });
      res.render("user/userHome", {
        title: "User Home",
        image: thumbnailUrl,
        user: req.session.user,
        products,
        categories,
        page,
        totalPages,
        carousel: carousel,
        cart: cart,
      });
    } catch (error) {
      // Don't send internal error text to the browser.
      console.error("Sign-up failed:", error.message);
      res.render("user/signup", { title: "Sign Up", msg: "Could not create the account. Please try again." });
    }
  }
);

userRouter.get(
  "/userHome",
  refreshUserSession,
  userLoginVerify,
  async (req, res) => {
    try {
      if (req.session.user && req.session.user.access !== "blocked") {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 8;

        const totalProductCount =
          await productController.getTotalProductCount();
        const totalPages = Math.ceil(totalProductCount / limit);

        const products = await productController.paginationgetProducts(
          req,
          res
        );
        const categories = await Category.find(); // Fetch categories from the database

        // Pass the image filename or URL to the template
        const thumbnailUrl = req.session.user.image
          ? "/userimage/" + req.session.user.image
          : null;
        const userId = req.session.user._id;
        const cart = await Cart.findOne({ user: userId });
        const carousel = await Carousel.findOne({ carouselstatus: "active" });
        res.render("user/userHome", {
          title: "User Home",
          image: thumbnailUrl,
          user: req.session.user,
          products,
          categories,
          page,
          totalPages,
          cart: cart,
          carousel: carousel,
        });
      } else {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 8;

        const totalProductCount =
          await productController.getTotalProductCount();
        const totalPages = Math.ceil(totalProductCount / limit);

        const products = await productController.paginationgetProducts(
          req,
          res
        );
        const categories = await Category.find(); // Fetch categories from the database
        const carousel = await Carousel.findOne({ carouselstatus: "active" });
        // Pass the image filename or URL to the template
        const thumbnailUrl = req.session.user.image
          ? "/userimage/" + req.session.user.image
          : null;

        res.render("user/userHome", {
          title: "User Home",
          image: thumbnailUrl,
          user: req.session.user,
          products,
          categories,
          page,
          totalPages,
          carousel: carousel,
        });
      }
    } catch (error) {
      res.render("error", { error: "An error occurred.", title: "Error Page" });
    }
  }
);

userRouter.get(
  "/productDetails/:id",

  productController.renderProductPage
);

userRouter.get("/viewproducts", productController.viewProductsPage);

userRouter.get(
  "/viewproducts/sortbyPrice",
  productController.displayProductsByPrice
);
userRouter.get(
  "/viewproducts/sortbyName",
  productController.displayProductsByName
);
userRouter.get(
  "/products/sortby/priceRange",

  productController.displayProductsByPriceRange
);
userRouter.get("/search", productController.productSearch);

userRouter.get(
  "/categoryDetails/:categoryId",
  productController.displayProductsByCategory
);

userRouter.get(
  "/cart",

  refreshUserSession,
  userLoginVerify,
  cartController.renderCartPage
);
userRouter.get(
  "/add-to-cart/:id", sameSiteOnly,
  refreshUserSession,
  userLoginVerify,
  cartController.addToCart
);
userRouter.get(
  "/cart/increment/:itemId", sameSiteOnly,

  refreshUserSession,
  userLoginVerify,
  cartController.incrementCartItem
);
userRouter.get(
  "/cart/decrement/:itemId", sameSiteOnly,

  refreshUserSession,
  userLoginVerify,
  cartController.decrementCartItem
);
userRouter.get(
  "/cart/delete/:itemId", sameSiteOnly,

  refreshUserSession,
  userLoginVerify,
  cartController.deleteCartItem
);

userRouter.get(
  "/user/address/:Id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userController.addressAdd
);
userRouter.post(
  "/user/profile/address/:Id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.profileaddUserAddress
);
userRouter.post(
  "/user/address/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userController.addUserAddress
);
userRouter.get(
  "/user/checkOut/:Id",

  refreshUserSession,
  userLoginVerify,
  ownAccount,
  orderController.renderCheckOutPage
);
userRouter.get(
  "/user/buyNow/:productId", sameSiteOnly,
  refreshUserSession,
  userLoginVerify,
  orderController.buyNow
);

userRouter.post(
  "/user/placeOrder/:Id",

  refreshUserSession,
  userLoginVerify,
  ownAccount,
  orderController.renderPlaceOrderPage
);
// Route for initiating the PayPal payment
userRouter.post(
  "/user/order/paypal/pay/:Id",

  refreshUserSession,
  userLoginVerify,
  ownAccount,
  paypalController.payWithPayPal
);
// PayPal sends the shopper back here after approving; the server captures and checks it.
userRouter.get("/paypal/return", refreshUserSession, userLoginVerify, paypalController.paypalReturn);

userRouter.get(
  "/success",

  refreshUserSession,
  userLoginVerify,
  async (req, res) => {
    try {
      // Display only. This used to mark the latest order paid from ?paymentStatus= in the
      // URL; a payment is now confirmed only by /user/order/razorpay/verify.
      const userId = req.session.user._id;
      const cart = await Cart.findOne({ user: userId });
      res.render("user/orderSuccess", {
        title: "User Order Success",
        user: req.session.user,
        msg: req.session.msg,
        cart: cart,
      });
    } catch (error) {
      // Handle the error and render an appropriate error page
      res.render("error", {
        error: "Failed to clear cart",
        title: "Error Page",
      });
    }
  }
);

// Add a new route for handling the cancel URL
userRouter.get(
  "/cancel", sameSiteOnly,

  refreshUserSession,
  userLoginVerify,
  async (req, res, next) => {
    try {
      const userId = req.session.user._id;

      // Only an unpaid online-payment order may be dropped here. This used to delete the
      // latest order whatever it was, on a plain GET another site could trigger.
      const order = await Order.findOne({
        user: userId,
        paymentStatus: "failed",
        // trusted(): sanitizeFilter would turn this $in into a literal (never-matching) value.
        paymentMethod: mongoose.trusted({ $in: ["Razorpay", "PayPal"] }),
      }).sort({ createdAt: -1 });

      if (order) {
        // Delete the order
        await Order.findByIdAndDelete(order._id);
      } else {
      }

      const cart = await Cart.findOne({ user: userId });
      // Render the orderCancelled template
      res.render("user/orderCancelled", {
        user: req.session.user,
        msg: req.session.msg,
        title: "User Order Cancelled",
        cart: cart,
      });
    } catch (error) {
      res.redirect("/failed");
      next(error);
    }
  }
);

userRouter.get(
  "/failed",

  refreshUserSession,
  userLoginVerify,
  async (req, res) => {
    const userId = req.session.user._id;
    const cart = await Cart.findOne({ user: userId });
    res.render("user/orderFailed", {
      user: req.session.user,
      msg: req.session.msg,
      title: "User Order Failed",
      cart: cart,
    });
  }
);
// Route for initiating the Razorpay payment
userRouter.post(
  "/user/order/razorpay/pay/:Id",

  refreshUserSession,
  userLoginVerify,
  ownAccount,
  razorpayController.payWithRazorpay
);
// Confirms a Razorpay payment by its signature, then marks the order paid.
userRouter.post(
  "/user/order/razorpay/verify",
  refreshUserSession,
  userLoginVerify,
  razorpayController.verifyRazorpayPayment
);
userRouter.post(
  "/update-address/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.updateUserAddress
);
userRouter.post(
  "/update-user-info/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.updateUserInfo
);
userRouter.post(
  "/update-profile-picture/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  upload.single("image"),
  userProfileController.updateProfilePicture
);
userRouter.post(
  "/change-password/:id",

  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.changePassword
);
userRouter.get(
  "/user/editProfile/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.rendereditUserProfile
);
userRouter.get(
  "/user/oders/:id",
  refreshUserSession,
  userLoginVerify,
  ownAccount,
  userProfileController.renderUserOrder
);
userRouter.post(
  "/user/order/update/:orderId",

  refreshUserSession,
  userLoginVerify,
  ownOrder,
  orderController.userEditOrder
);
userRouter.get(
  "/user/order/view/:id",
  refreshUserSession,
  userLoginVerify,
  ownOrder,
  orderController.renderUserSingleOrderPage
);
userRouter.post(
  "/apply-coupon",

  refreshUserSession,
  userLoginVerify,
  cartController.applyCoupon
);
userRouter.get(
  "/wishlist",
  refreshUserSession,
  userLoginVerify,
  wishlistController.renderWishlistPage
);
userRouter.get(
  "/add-to-wishlist/:id", sameSiteOnly,
  refreshUserSession,
  userLoginVerify,
  wishlistController.addToWishlist
);

userRouter.get(
  "/delete-wishlist-item/:index", sameSiteOnly,
  refreshUserSession,
  userLoginVerify,
  wishlistController.deleteWishlistItem
);

module.exports = userRouter;
