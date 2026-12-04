const express = require("express");
const User = require("../models/users");
const path = require("path");
const fs = require("fs");
const Product = require("../models/product");
const Cart = require("../models/cart");
const bcrypt = require("bcryptjs");
const Category = require("../models/category");
const Order = require("../models/order");
const categoryController = require("../controller/categoryController");
const productController = require("../controller/productController");
const userRouter = express.Router();
const cartController = require("../controller/cartController");
const userController = require("../controller/userController");
const orderController = require("../controller/orderController");
const wishlistController = require("../controller/wishlistController");
const userProfileController = require("../controller/userProfileController");
const Carousel = require("../models/carousel");
const {
  refreshUserSession,
  userLoginVerify,
  startUserSession,
} = require("../middlewares/middlewares");

require("dotenv").config();
const { TWILIO_SERVICE_SID, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN } =
  process.env;
// Twilio is optional: without credentials the twilio() call throws, which used to crash the
// app on start. Text-message login is then unavailable and the email/password login is used.
const smsConfigured = Boolean(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_SERVICE_SID);
const client = smsConfigured
  ? require("twilio")(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, { lazyLoading: true })
  : null;

const sendOTP = async (req, res, next) => {
  const { mobile } = req.body;

  try {
    const existingMobileUser = await User.findOne({ mobile: req.body.mobile });

    if (existingMobileUser) {
      // Send OTP using Twilio
      const otpResponse = await client.verify.v2
        .services(TWILIO_SERVICE_SID)
        .verifications.create({
          to: `+91${mobile}`,
          channel: "sms",
        });
      res.render("user/otplogin", { mobile, title: "OTP Login Page" });
    } else {
      return res.render("user/mobilelogin", {
        msg: "Please Signup New User",
        title: "OTP Login Page",
      });
    }
  } catch (error) {
    return res.render("user/mobilelogin", {
      msg: "Failed to send OTP",
      title: "OTP Login Page",
    });
  }
};

const verifyOTP = async (req, res, next) => {
  const { mobile, otp } = req.body;

  try {
    // Verify OTP using Twilio
    const verificationResult = await client.verify.v2
      .services(TWILIO_SERVICE_SID)
      .verificationChecks.create({
        to: `+91${mobile}`,
        code: otp,
      });

    if (verificationResult.status === "approved") {
      const user = await User.findOne({ mobile: req.body.mobile });
      await startUserSession(req, user); // fresh session id, no password hash in it
      user.isLoggedIn = true;
      await user.save();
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
        cart: cart,
        carousel: carousel,
      });
    } else {
      return res.render("user/mobilelogin", {
        msg: "Invalid OTP",
        title: "OTP Login Page",
      });
    }
  } catch (error) {
    return res.render("user/otplogin", {
      mobile,
      msg: "Invalid OTP",
      title: "OTP Login Page",
    });
  }
};

const sendOTPSignup = async (req, res, next) => {
  const { mobile } = req.body;
  const { name, email, password } = req.body;

  try {
    const existingUser = await User.findOne({ email: req.body.email });
    const existingMobileUser = await User.findOne({ mobile: req.body.mobile });

    if (existingUser) {
      // User with the same email already exists
      return res.render("user/signupMobile", {
        title: "Sign Up",
        msg: "Email Already Exists",
      });
    } else if (existingMobileUser) {
      // User with the same mobile number already exists
      return res.render("user/signupMobile", {
        title: "Sign Up",
        msg: "Mobile Number Already Exists",
      });
    } else if (req.session.user && req.session.user.access !== "blocked") {
      // An active user exists, redirect to userHome
      return res.redirect("/userHome");
    }

    // Keep the new account's details on the server (password hashed) until the code is
    // verified. They used to go back to the browser in hidden fields, password included.
    // "Resend code" posts no password and reuses what is kept.
    const kept = req.session.pendingSignup;
    if (password) {
      if (String(password).length < 8) {
        return res.render("user/signupMobile", { title: "Sign Up", msg: "Choose a password of at least 8 characters" });
      }
      req.session.pendingSignup = {
        name: String(name || ""),
        email: String(email || ""),
        mobile: String(mobile),
        passwordHash: await bcrypt.hash(String(password), 10),
        at: Date.now(),
      };
    } else if (!kept || kept.mobile !== String(mobile)) {
      return res.render("user/signupMobile", { title: "Sign Up", msg: "Please fill in the sign-up form again." });
    }

    // Send OTP using Twilio
    const otpResponse = await client.verify.v2
      .services(TWILIO_SERVICE_SID)
      .verifications.create({
        to: `+91${mobile}`,
        channel: "sms",
      });

    return res.render("user/otploginSignup", {
      mobile,
      name,
      email,
      title: "OTP Signup ",
      msg: "",
    });
  } catch (error) {
    return res.render("user/signupMobile", {
      msg: "Failed to send OTP",
      title: "OTP Signup ",
    });
  }
};

const SIGNUP_WINDOW_MS = 15 * 60 * 1000;
const verifyOTPSignup = async (req, res, next) => {
  const { otp } = req.body;
  // The account details come from the server-side copy made by sendOTPSignup.
  const pending = req.session.pendingSignup;
  const mobile = pending && pending.mobile;
  try {
    if (!pending || Date.now() - pending.at > SIGNUP_WINDOW_MS) {
      delete req.session.pendingSignup;
      return res.render("user/signupMobile", { msg: "Please fill in the sign-up form again.", title: "Mobile Signup " });
    }
    // Verify OTP using Twilio
    const verificationResult = await client.verify.v2
      .services(TWILIO_SERVICE_SID)
      .verificationChecks.create({
        to: `+91${mobile}`,
        code: otp,
      });

    if (verificationResult.status === "approved") {
      delete req.session.pendingSignup;
      // Create the account from the kept details (password already hashed)
      const user = new User({
        name: pending.name,
        email: pending.email,
        mobile: pending.mobile,
        password: pending.passwordHash,
        image: "",
      });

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
      return res.render("user/userHome", {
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
      const errorMessage = verificationResult.error
        ? verificationResult.error.message
        : "Invalid OTP";
      return res.render("user/signupMobile", {
        msg: "Invalid OTP",
        title: "Mobile Signup ",
      });
    }
  } catch (error) {
    return res.render("user/signupMobile", {
      mobile,
      msg: "Invalid OTP",
      title: "Mobile Signup ",
    });
  }
};

const sendOTPForgotPassword = async (req, res, next) => {
  const { mobile } = req.body;
  try {
    const existingUser = await User.findOne({ email: req.body.email });
    const existingMobileUser = await User.findOne({ mobile: req.body.mobile });

    if (existingMobileUser && existingUser) {
      // Send OTP using Twilio
      const otpResponse = await client.verify.v2
        .services(TWILIO_SERVICE_SID)
        .verifications.create({
          to: `+91${mobile}`,
          channel: "sms",
        });
      res.render("user/otpForgotPassword", {
        mobile,
        title: "Forgot Password",
        msg: "",
      });
    } else {
      return res.render("user/loginForgotPassword", {
        title: "Sign Up",
        msg: "Entered Email and Mobile doesn't Exists",
      });
    }
  } catch (error) {
    return res.render("user/loginForgotPassword", {
      msg: "Failed to send OTP",
      title: "Sign Up",
    });
  }
};

const verifyOTPForgotPassword = async (req, res, next) => {
  const { mobile, otp } = req.body;

  try {
    // Verify OTP using Twilio
    const verificationResult = await client.verify.v2
      .services(TWILIO_SERVICE_SID)
      .verificationChecks.create({
        to: `+91${mobile}`,
        code: otp,
      });

    if (verificationResult.status === "approved") {
      // Remember who proved the code, for 10 minutes; verifyChangePassword accepts only this.
      req.session.passwordReset = { mobile: String(mobile), at: Date.now() };
      res.render("user/changePassword", { mobile, title: "Change Password" });
    } else {
      return res.render("user/otpForgotPassword", {
        msg: "Invalid OTP",
        title: "Change Password",
      });
    }
  } catch (error) {
    return res.render("user/otpForgotPassword", {
      mobile,
      msg: "Invalid OTP",
      title: "Change Password",
    });
  }
};
const RESET_WINDOW_MS = 10 * 60 * 1000;
const verifyChangePassword = async (req, res, next) => {
  const { mobile } = req.body;
  try {
    // Only right after this session verified a code for this number. It used to reset the
    // password of any mobile number posted here, with no code at all, and sign in as them.
    const reset = req.session.passwordReset;
    delete req.session.passwordReset;
    if (!reset || reset.mobile !== String(mobile) || Date.now() - reset.at > RESET_WINDOW_MS) {
      return res.render("user/loginForgotPassword", { title: "Forgot Password", msg: "Please verify your phone number again." });
    }
    if (!req.body.password || String(req.body.password).length < 8) {
      return res.render("user/loginForgotPassword", { title: "Forgot Password", msg: "Choose a password of at least 8 characters." });
    }
    const user = await User.findOne({ mobile: String(mobile) });

    const saltRounds = 10; // Number of salt rounds for bcrypt

    // Hash the password using bcrypt
    const hashedPassword = await bcrypt.hash(req.body.password, saltRounds);
    await startUserSession(req, user); // fresh session id, no password hash in it
    user.isLoggedIn = true;
    user.password = hashedPassword;
    await user.save();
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
      cart: cart,
      carousel: carousel,
    });
  } catch (error) {
    return res.render("user/otpForgotPassword", {
      mobile,
      msg: "Invalid OTP",
      title: "Forgot Password",
    });
  }
};

const smsUnavailable = (req, res) =>
  res.render("user/login", {
    title: "Login",
    msg: "Text-message login isn't available on this demo. Please sign in with email and password.",
  });
const handlers = {
  sendOTP,
  verifyOTP,
  sendOTPSignup,
  verifyOTPSignup,
  sendOTPForgotPassword,
  verifyOTPForgotPassword,
  verifyChangePassword,
};
module.exports = Object.fromEntries(
  Object.entries(handlers).map(([name, fn]) => [name, smsConfigured ? fn : smsUnavailable])
);
module.exports.smsConfigured = smsConfigured;
