/*
  PayPal checkout through PayPal's Orders v2 REST API (sandbox unless PAYPAL_MODE=live).

  Rewritten 2026. The 2023 code used paypal-rest-sdk (retired by PayPal), created a payment
  but never executed it, charged the rupee total as US dollars, hard-coded the return URL to
  soundshoppie.de and took the wallet balance from the browser. Now:
    1. payWithPayPal works out the amount on the server (checkoutTotals), saves an unpaid
       order, creates a PayPal order for that amount and sends the shopper to approve it;
    2. paypalReturn captures it, checks PayPal says COMPLETED for the same amount, and only
       then marks the order paid, takes the wallet share and empties the cart.
  PayPal doesn't take INR for accounts outside India, so the charge is in USD at
  PAYPAL_INR_PER_USD (a demo rate, default 84).
*/
const Cart = require("../models/cart");
const User = require("../models/users");
const Order = require("../models/order");
const Wallet = require("../models/wallet");
const { checkoutTotals } = require("./checkoutTotals");
const { refreshCartPrices } = require("./cartPrices");

const paypalConfigured = () => Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
const apiBase = () =>
  process.env.PAYPAL_MODE === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
const inrPerUsd = () => {
  const rate = Number(process.env.PAYPAL_INR_PER_USD);
  return rate > 0 ? rate : 84;
};
/** Rupees → the USD string PayPal expects ("12.34"). */
const toUsd = (inr) => (Math.round((inr / inrPerUsd()) * 100) / 100).toFixed(2);

async function paypalToken() {
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(`${apiBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`PayPal auth failed (${res.status})`);
  return (await res.json()).access_token;
}

async function paypalApi(path, body) {
  const res = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await paypalToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`PayPal ${path} failed (${res.status}): ${data.name || ""}`);
  return data;
}

const payWithPayPal = async (req, res) => {
  try {
    if (!paypalConfigured()) return res.redirect("/failed");
    const userId = req.session.user._id;
    const paymentOption = req.body.paymentOption === "withWallet" ? "withWallet" : "withoutWallet";
    const cart = await Cart.findOne({ user: userId });
    if (!cart || !cart.products.length) return res.redirect("/cart");
    await refreshCartPrices(cart); // today's prices, not those from when items were added
    const user = await User.findById(userId);
    const address = user && user.addresses[Number(req.body.selectedAddressIndex)];
    if (!address) return res.redirect(`/user/checkOut/${userId}`);

    const { totalAmount, walletAmount, deductedTotalAmount, newWalletBalance } = await checkoutTotals(userId, cart, paymentOption);
    const usd = toUsd(deductedTotalAmount);
    if (Number(usd) < 0.01) return res.redirect("/failed");

    const order = await Order.create({
      user: userId,
      userName: user.name,
      cart: {
        products: cart.products.map((p) => ({ product: p.product, quantity: p.quantity, finalprice: p.finalprice })),
        totalAmount,
        coupon: cart.coupon,
        walletAmount,
        deductedTotalAmount,
        newWalletBalance,
        paymentOption,
      },
      mobile: user.mobile,
      address,
      orderStatus: "Processing",
      reason: "",
      paymentMethod: "PayPal",
      paymentStatus: "failed", // until paypalReturn captures it
    });

    // Return to this same site, whatever its address is (no hard-coded domain).
    const base = `${req.protocol}://${req.get("host")}`;
    const ppOrder = await paypalApi("/v2/checkout/orders", {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: order._id.toString(),
          description: "SoundShoppie demo order",
          amount: { currency_code: "USD", value: usd },
        },
      ],
      application_context: {
        brand_name: "SoundShoppie (demo)",
        user_action: "PAY_NOW",
        shipping_preference: "NO_SHIPPING",
        return_url: `${base}/paypal/return`,
        cancel_url: `${base}/cancel`,
      },
    });
    order.paypalOrderId = ppOrder.id;
    order.paypalAmountUsd = usd;
    await order.save();

    const approve = (ppOrder.links || []).find((l) => l.rel === "approve" || l.rel === "payer-action");
    if (!approve) throw new Error("PayPal returned no approval link");
    res.redirect(approve.href);
  } catch (error) {
    console.error("PayPal order failed:", error.message);
    res.redirect("/failed");
  }
};

const paypalReturn = async (req, res) => {
  try {
    if (!paypalConfigured()) return res.redirect("/failed");
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const userId = req.session.user._id;
    // The order must be this shopper's and still unpaid.
    const order = token ? await Order.findOne({ user: userId, paypalOrderId: token, paymentStatus: "failed" }) : null;
    if (!order) return res.redirect("/failed");

    const capture = await paypalApi(`/v2/checkout/orders/${encodeURIComponent(token)}/capture`);
    const unit = capture.purchase_units && capture.purchase_units[0];
    const captured = unit && unit.payments && unit.payments.captures && unit.payments.captures[0];
    const paid =
      capture.status === "COMPLETED" &&
      captured &&
      captured.status === "COMPLETED" &&
      captured.amount &&
      captured.amount.currency_code === "USD" &&
      captured.amount.value === order.paypalAmountUsd;
    if (!paid) {
      console.error("PayPal capture not complete or amount mismatch for order", order._id.toString());
      return res.redirect("/failed");
    }

    order.paymentStatus = "success";
    await order.save();
    if (order.cart.paymentOption === "withWallet" && order.cart.walletAmount > 0) {
      const wallet = await Wallet.findOne({ owner: userId });
      if (wallet) {
        wallet.balance = Math.max(0, Math.round((wallet.balance - order.cart.walletAmount) * 100) / 100);
        wallet.transactions.push({ order: order._id, walletUpdate: "walletNotCredited" });
        await wallet.save();
      }
    }
    await Cart.findOneAndUpdate(
      { user: userId },
      { $set: { products: [], totalAmount: 0, coupon: { code: "", discount: 0 } } }
    );
    res.redirect("/success");
  } catch (error) {
    console.error("PayPal capture failed:", error.message);
    res.redirect("/failed");
  }
};

module.exports = { payWithPayPal, paypalReturn, paypalConfigured, toUsd };
