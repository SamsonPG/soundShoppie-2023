/*
  What happens to stock and money when an order closes. One copy, used by the admin orders
  table and the shopper's orders page (each used to carry its own, slightly different, copy).

  Fixed 2026-12: refunds paid back the order's list total, so a coupon discount came back as
  wallet money; two page loads at once could both refund (the "already refunded" flag was read,
  then written); and abandoned online payments were deleted with their stock added back while
  the items were still reserved in the shopper's cart, which inflated stock.
*/
const mongoose = require("mongoose");
const Order = require("../models/order");
const Product = require("../models/product");
const Wallet = require("../models/wallet");
const { round2 } = require("./checkoutTotals");

const CLOSED = ["Cancel", "Return Approved"];
/** Online orders still unpaid after this long are treated as abandoned. */
const ABANDONED_AFTER_MS = 60 * 60 * 1000;

/** Wallet refund for a closed order: what the shopper actually paid, never the list total. */
function refundAmount(order) {
  if (order.paymentStatus !== "success") return 0;
  const cart = order.cart || {};
  const wallet = Math.max(cart.walletAmount || 0, 0);
  // The part paid by card/UPI or cash. Older orders without it: total minus coupon minus wallet.
  const rest =
    typeof cart.deductedTotalAmount === "number"
      ? Math.max(cart.deductedTotalAmount, 0)
      : Math.max((cart.totalAmount || 0) - ((cart.coupon && cart.coupon.discount) || 0) - wallet, 0);
  // Cash on delivery cancelled before delivery: no cash changed hands, only the wallet share did.
  if (order.paymentMethod === "COD" && order.orderStatus === "Cancel") return round2(wallet);
  return round2(rest + wallet);
}

/** Restock and refund a Cancelled / Return Approved order, exactly once. Returns true if it ran. */
async function settleClosedOrder(orderId) {
  // Claim the order first: only one caller can flip notUploaded -> uploaded.
  const order = await Order.findOneAndUpdate(
    { _id: orderId, orderStatus: mongoose.trusted({ $in: CLOSED }), backStockStatus: "notUploaded" },
    { $set: { backStockStatus: "uploaded" } },
    { new: true }
  );
  if (!order) return false;
  // An unpaid order never took stock (its items are still in the cart) and owes no refund.
  if (order.paymentStatus !== "success") return true;

  for (const item of order.cart.products) {
    await Product.updateOne({ _id: item.product }, { $inc: { stock: item.quantity } });
  }
  const amount = refundAmount(order);
  if (amount > 0) {
    const wallet = await Wallet.findOneAndUpdate(
      { owner: order.user },
      { $inc: { balance: amount }, $setOnInsert: { userName: order.userName || "Shopper" } },
      { upsert: true, new: true }
    );
    const entry = wallet.transactions.find((t) => String(t.order) === String(order._id));
    if (entry) entry.walletUpdate = "walletCredited";
    else wallet.transactions.push({ order: order._id, walletUpdate: "walletCredited" });
    await wallet.save();
  }
  return true;
}

/** Settle every closed order not settled yet (optionally only one shopper's). */
async function settleClosedOrders(filter = {}) {
  const pending = await Order.find({
    ...filter,
    orderStatus: mongoose.trusted({ $in: CLOSED }),
    backStockStatus: "notUploaded",
  }).select("_id");
  for (const o of pending) await settleClosedOrder(o._id);
}

/** Delete online orders left unpaid for an hour. No restock: the items are still in the cart. */
async function dropAbandonedPayments(filter = {}) {
  await Order.deleteMany({
    ...filter,
    paymentStatus: "failed",
    createdAt: mongoose.trusted({ $lt: new Date(Date.now() - ABANDONED_AFTER_MS) }),
  });
}

module.exports = { refundAmount, settleClosedOrder, settleClosedOrders, dropAbandonedPayments, CLOSED };
