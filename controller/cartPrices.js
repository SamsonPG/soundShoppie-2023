/*
  Keeps cart prices current. A cart line stores the price from when the item was added, so
  an offer that ended (or a price the admin changed) still applied at checkout. Every page
  that shows or charges a cart calls this first.
*/
const Product = require("../models/product");
const { finalPrice } = require("../utils/price");

/** Sets each line to the product's price today (with live offers); saves the cart if any changed. */
async function refreshCartPrices(cart) {
  if (!cart || !cart.products || !cart.products.length) return cart;
  let changed = false;
  for (const item of cart.products) {
    const id = item.product && item.product._id ? item.product._id : item.product;
    const product = await Product.findById(id).populate("category");
    if (!product) continue;
    const price = finalPrice(product);
    if (item.finalprice !== price) {
      item.finalprice = price;
      changed = true;
    }
  }
  if (changed) {
    cart.totalAmount = cart.products.reduce((total, i) => total + i.finalprice * i.quantity, 0);
    await cart.save();
  }
  return cart;
}

module.exports = { refreshCartPrices };
