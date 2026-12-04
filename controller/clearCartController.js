const Cart = require("../models/cart");
const Wishlist = require("../models/wishlist");
const User = require("../models/users");
const Product = require("../models/product");
const express = require("express");
const userRouter = express.Router();
const session = require("express-session");
const mongoose = require("mongoose");
const ObjectId = mongoose.Types.ObjectId;
const app = express();

/** Carts untouched this long give their stock back (sessions expire after 2 hours anyway). */
const IDLE_MS = 2 * 60 * 60 * 1000;

/*
  Releases idle carts: their items go to the shopper's wishlist and their reserved stock back
  to the shop. It used to release only carts of users flagged logged out (a flag that stays
  "in" unless they press Log out) and measured age from when the cart was first created, so
  stock sat in forgotten carts indefinitely while fresh items could be swept from old carts.
*/
async function clearCartAndMoveToWishlist() {
  try {
    const carts = await Cart.find({ "products.0": mongoose.trusted({ $exists: true }) });
    for (const cart of carts) {
      const lastChange = (cart.updatedAt || cart.createdAt || new Date(0)).getTime();
      if (Date.now() - lastChange <= IDLE_MS) continue;
      for (const item of cart.products) {
        const product = await Product.findById(item.product);
        if (!product) continue;
        await Wishlist.findOneAndUpdate(
          { user: cart.user, "products.product": mongoose.trusted({ $ne: product._id }) },
          { $push: { products: { product: product._id } } }
        );
        await Wishlist.updateOne({ user: cart.user }, { $setOnInsert: { products: [{ product: product._id }] } }, { upsert: true });
        await Product.updateOne({ _id: product._id }, { $inc: { stock: item.quantity } });
      }
      await Cart.findByIdAndDelete(cart._id);
    }
  } catch (error) {
    console.error("Cart release job failed:", error.message);
  }
}
module.exports = { clearCartAndMoveToWishlist };
