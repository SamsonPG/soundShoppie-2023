/*
  Regression tests for the 2026-12 order, refund and sign-in fixes. Run: npm test (no database).
  Each test names the hole it guards; put the old code back and it fails.
  The full flows (cart, coupon, checkout, cancel, refund race, stock) are also exercised end to
  end against a real MongoDB; see README "Testing".
*/
process.env.NODE_ENV = "test";

const test = require("node:test");
const assert = require("node:assert/strict");

const { refundAmount } = require("../controller/orderSettlement");
const { checkoutTotals } = require("../controller/checkoutTotals");
const { sessionUser } = require("../middlewares/middlewares");
const limiter = require("../middlewares/loginLimiter");
const orderController = require("../controller/orderController");
const Product = require("../models/product");
const Order = require("../models/order");

const paid = (cart, extra = {}) => ({ paymentStatus: "success", paymentMethod: "Razorpay", orderStatus: "Cancel", cart, ...extra });

test("refund is what was paid, not the list total (coupon money used to come back as cash)", () => {
  const cart = { totalAmount: 10000, coupon: { discount: 2000 }, deductedTotalAmount: 8000, walletAmount: 0 };
  assert.equal(refundAmount(paid(cart)), 8000);
  // wallet share + card share
  assert.equal(refundAmount(paid({ totalAmount: 10000, deductedTotalAmount: 5000, walletAmount: 5000 })), 10000);
  // older orders without deductedTotalAmount: (total - coupon - wallet) paid by card + the wallet share
  assert.equal(refundAmount(paid({ totalAmount: 3000, coupon: { discount: 500 }, walletAmount: 1000 })), 2500);
});

test("cash on delivery cancelled before delivery refunds only the wallet share", () => {
  const cart = { totalAmount: 4000, deductedTotalAmount: 2000, walletAmount: 2000 };
  assert.equal(refundAmount(paid(cart, { paymentMethod: "COD", orderStatus: "Cancel" })), 2000);
  assert.equal(refundAmount(paid(cart, { paymentMethod: "COD", orderStatus: "Return Approved" })), 4000);
});

test("an unpaid order refunds nothing", () => {
  assert.equal(refundAmount(paid({ totalAmount: 5000, deductedTotalAmount: 5000 }, { paymentStatus: "failed" })), 0);
});

test("a coupon covers at most half the order (shrinking the cart after applying it made orders ~free)", async (t) => {
  t.mock.method(Product, "findById", async () => ({ price: 1000 }));
  const cart = { products: [{ product: "p", quantity: 1, finalprice: 1000 }], coupon: { discount: 5000 } };
  const totals = await checkoutTotals("u", cart, "withoutWallet");
  assert.equal(totals.couponDiscount, 500);
  assert.equal(totals.deductedTotalAmount, 500);
});

const fakeRes = () => {
  const res = { body: null };
  res.json = (b) => ((res.body = b), res);
  return res;
};
const editOrder = async (t, order, body) => {
  const doc = { ...order, saved: false, save: async function () { this.saved = true; } };
  t.mock.method(Order, "findById", async () => doc);
  const res = fakeRes();
  await orderController.userEditOrder({ params: { orderId: "o" }, body }, res);
  return { res, doc };
};

test("a delivered order can't be cancelled (that kept the goods and refunded them)", async (t) => {
  const { res, doc } = await editOrder(t, { orderStatus: "Delivered", paymentStatus: "success" }, { orderStatus: "Cancel" });
  assert.equal(res.body.success, false);
  assert.equal(doc.saved, false);
});

test("a paid order can be cancelled before it ships", async (t) => {
  const { res, doc } = await editOrder(t, { orderStatus: "Processing", paymentStatus: "success" }, { orderStatus: "Cancel" });
  assert.equal(res.body.success, true);
  assert.equal(doc.orderStatus, "Cancel");
});

test("a return needs a delivered order and a reason", async (t) => {
  assert.equal((await editOrder(t, { orderStatus: "Processing", paymentStatus: "success" }, { orderStatus: "Return", returnReason: "x" })).res.body.success, false);
  assert.equal((await editOrder(t, { orderStatus: "Delivered", paymentStatus: "success" }, { orderStatus: "Return", returnReason: "Too big" })).res.body.success, true);
});

test("the session copy of a user never holds the password hash", () => {
  const doc = { toObject: () => ({ _id: "1", name: "A", password: "$2a$10$hash" }) };
  assert.deepEqual(sessionUser(doc), { _id: "1", name: "A" });
});

test("sign-in is refused after 5 wrong passwords for one email", () => {
  const req = { ip: "203.0.113.9", body: { email: "Someone@Example.com" } };
  for (let i = 0; i < limiter.LIMITS.perEmail; i++) {
    assert.equal(limiter.tooManyAttempts(req), false);
    limiter.recordFailure(req);
  }
  assert.equal(limiter.tooManyAttempts(req), true);
  // another email from the same address is still allowed (until the per-address limit)
  assert.equal(limiter.tooManyAttempts({ ip: req.ip, body: { email: "other@example.com" } }), false);
});

// ---- second review (Dec 2026): link actions, admin input, live cart prices ----
const sameSiteOnly = require("../middlewares/sameSiteOnly");
const { refreshCartPrices } = require("../controller/cartPrices");
const Category = require("../models/category");
const Coupon = require("../models/coupon");

test("a link action started on another site is refused; on the site it goes through", () => {
  const run = (site) => {
    let nextCalled = false, status = 0;
    const res = { status(c) { status = c; return this; }, render() { return this; } };
    sameSiteOnly({ get: () => site }, res, () => (nextCalled = true));
    return { nextCalled, status };
  };
  assert.deepEqual(run("cross-site"), { nextCalled: false, status: 403 });
  assert.equal(run("same-origin").nextCalled, true);
  assert.equal(run(undefined).nextCalled, true); // older browsers send no header
});

test("admin can't save a free product, a >90% category offer or a negative coupon", () => {
  const product = new Product({ title: "t", category: "6b11be84705be0ed28c2fdbb", price: 100, offerprice: 150, description: "d", images: ["a.jpg"], stock: 1 });
  assert.match(String(product.validateSync()), /more than the price/);
  const negative = new Product({ title: "t", category: "6b11be84705be0ed28c2fdbb", price: -5, description: "d", images: ["a.jpg"], stock: 1 });
  assert.match(String(negative.validateSync()), /negative/);
  assert.match(String(new Category({ name: "c", description: "d", offerpercentage: 150 }).validateSync()), /90%/);
  assert.match(String(new Coupon({ code: "X", discount: -100, startingDate: new Date(), expiryDate: new Date() }).validateSync()), /at least/);
});

test("cart lines move to today's price before anything is shown or charged", async (t) => {
  t.mock.method(Product, "findById", () => ({ populate: async () => ({ price: 2499, offerprice: 0, status: "active", category: null }) }));
  let saved = false;
  const cart = { products: [{ product: "p", quantity: 2, finalprice: 1799 }], save: async () => { saved = true; } };
  await refreshCartPrices(cart);
  assert.equal(cart.products[0].finalprice, 2499);
  assert.equal(cart.totalAmount, 4998);
  assert.equal(saved, true);
});
