/*
  Checkout amounts, worked out on the server from the database.

  The checkout form used to send deductedTotalAmount, walletAmount and newWalletBalance, and
  every checkout route saved them as given — including `wallet.balance = newWalletBalance` —
  so a shopper could set their own price or wallet balance. Only the payment option (with or
  without wallet) is taken from the form now.
*/
const Product = require("../models/product");
const Wallet = require("../models/wallet");

const round2 = (n) => Math.round(n * 100) / 100;
/** Share of the order total the wallet may pay (the checkout page uses the same 50%). */
const WALLET_SHARE = 0.5;
/** Most of the order total a coupon may cover (the cart only offers coupons within it). */
const COUPON_SHARE = 0.5;

/**
 * @param {string} userId  the signed-in shopper
 * @param {object} cart    their Cart document
 * @param {string} paymentOption  "withWallet" or anything else
 * @returns {Promise<{totalAmount:number, couponDiscount:number, walletAmount:number,
 *   deductedTotalAmount:number, newWalletBalance:number, wallet:object|null}>}
 */
async function checkoutTotals(userId, cart, paymentOption) {
  let totalAmount = 0;
  for (const item of cart.products) {
    const product = await Product.findById(item.product);
    if (!product) throw new Error("Product not found");
    // finalprice is the offer price the cart stored when the item was added.
    const unit = item.finalprice > 0 ? item.finalprice : product.price;
    totalAmount += unit * item.quantity;
  }
  totalAmount = round2(totalAmount);
  // A coupon may cover at most half the order (the rule it was applied under). It used to be
  // capped only at the total, so applying it and then shrinking the cart made orders ~free.
  const couponDiscount = round2(Math.min(Math.max(cart.coupon?.discount || 0, 0), totalAmount * COUPON_SHARE));
  const payable = round2(totalAmount - couponDiscount);

  let wallet = null;
  let walletAmount = 0;
  let newWalletBalance = 0;
  if (paymentOption === "withWallet") {
    wallet = await Wallet.findOne({ owner: userId });
    const balance = Math.max(wallet ? wallet.balance : 0, 0);
    // Same rule the checkout page shows (orderController.renderCheckOutPage): the wallet
    // covers at most WALLET_SHARE of the order total, and never more than is left to pay.
    walletAmount = round2(Math.min(balance, totalAmount * WALLET_SHARE, payable));
    newWalletBalance = round2(balance - walletAmount);
  }
  return {
    totalAmount,
    couponDiscount,
    walletAmount,
    deductedTotalAmount: round2(payable - walletAmount),
    newWalletBalance,
    wallet,
  };
}

module.exports = { checkoutTotals, round2 };
