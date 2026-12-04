/*
  Razorpay checkout (test mode for the demo).

  Rewritten 2026: the old handler took userId, totals and the new wallet balance from the
  browser, charged the cart total without the coupon, crashed on an undefined `savedOrder`
  when a wallet was used, and nothing ever checked that a payment happened (a visit to
  /success?paymentStatus=success marked the order paid). Now the server works out the
  amount (checkoutTotals), creates the Razorpay order for exactly that, and marks the order
  paid only after verifying Razorpay's signature (verifyRazorpayPayment).
*/
const crypto = require("crypto");
const Razorpay = require("razorpay");
const Cart = require("../models/cart");
const User = require("../models/users");
const Order = require("../models/order");
const { checkoutTotals } = require("./checkoutTotals");
const { refreshCartPrices } = require("./cartPrices");

const razorpayConfigured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const razorpay = razorpayConfigured
  ? new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET })
  : null;

const payWithRazorpay = async (req, res) => {
  try {
    if (!razorpay) return res.status(503).json({ error: "Online payment is not set up on this demo" });
    const userId = req.session.user._id;
    const selectedAddressIndex = Number(req.body.selectedAddressIndex);

    const cart = await Cart.findOne({ user: userId });
    if (!cart || !cart.products.length) return res.status(400).json({ error: "Your cart is empty" });
    await refreshCartPrices(cart); // today's prices, not those from when items were added
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    const address = user.addresses[selectedAddressIndex];
    if (!address) return res.status(400).json({ error: "Please select an address" });

    // No wallet on this route (the page sends no wallet option): coupon applied, nothing else.
    const { totalAmount, deductedTotalAmount } = await checkoutTotals(userId, cart, "withoutWallet");
    const amountPaise = Math.round(deductedTotalAmount * 100);
    if (amountPaise < 100) return res.status(400).json({ error: "Order total is too small for online payment" });

    const order = await Order.create({
      user: userId,
      userName: user.name,
      cart: {
        products: cart.products.map((p) => ({ product: p.product, quantity: p.quantity, finalprice: p.finalprice })),
        totalAmount,
        coupon: cart.coupon,
        deductedTotalAmount,
        walletAmount: 0,
        newWalletBalance: 0,
        paymentOption: "withoutWallet",
      },
      mobile: user.mobile,
      address,
      orderStatus: "Processing",
      reason: "",
      paymentMethod: "Razorpay",
      paymentStatus: "failed", // until verifyRazorpayPayment confirms it
    });

    const razorpayOrder = await razorpay.orders.create({
      amount: amountPaise,
      currency: "INR",
      receipt: "order_" + order._id.toString(),
      payment_capture: 1,
    });
    order.razorpayOrderId = razorpayOrder.id;
    await order.save();

    res.json({
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: razorpayOrder.id,
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
    });
  } catch (error) {
    console.error("Razorpay order failed:", error.message);
    res.status(500).json({ error: "Failed to initiate payment" });
  }
};

/** Constant-time check of Razorpay's payment signature: HMAC-SHA256(order_id|payment_id, key secret). */
function signatureValid(orderId, paymentId, signature) {
  if (![orderId, paymentId, signature].every((v) => typeof v === "string" && v.length > 0)) return false;
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "")
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const verifyRazorpayPayment = async (req, res) => {
  try {
    if (!razorpay) return res.status(503).json({ ok: false });
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (!signatureValid(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      return res.status(400).json({ ok: false, error: "Payment could not be verified" });
    }
    const userId = req.session.user._id;
    const order = await Order.findOneAndUpdate(
      { user: userId, razorpayOrderId: razorpay_order_id },
      { $set: { paymentStatus: "success" } },
      { new: true }
    );
    if (!order) return res.status(404).json({ ok: false, error: "Order not found" });
    await Cart.findOneAndUpdate(
      { user: userId },
      { $set: { products: [], totalAmount: 0, coupon: { code: "", discount: 0 } } }
    );
    res.json({ ok: true });
  } catch (error) {
    console.error("Razorpay verify failed:", error.message);
    res.status(500).json({ ok: false });
  }
};

module.exports = { payWithRazorpay, verifyRazorpayPayment, signatureValid, razorpayConfigured };
