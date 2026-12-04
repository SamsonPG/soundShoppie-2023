/*
  PayPal checkout (Orders v2) with PayPal's API simulated: no network, no database.
  The 2023 flow charged rupee totals as dollars and never captured the payment.
*/
process.env.NODE_ENV = "test";
process.env.PAYPAL_CLIENT_ID = "test-client";
process.env.PAYPAL_CLIENT_SECRET = "test-secret";
process.env.PAYPAL_INR_PER_USD = "80";

const test = require("node:test");
const assert = require("node:assert/strict");
const { payWithPayPal, paypalReturn, toUsd } = require("../controller/paypalController");
const Cart = require("../models/cart");
const User = require("../models/users");
const Order = require("../models/order");
const Product = require("../models/product");
const Wallet = require("../models/wallet");

const fakeRes = () => {
  const r = { redirectedTo: null };
  r.redirect = (to) => ((r.redirectedTo = to), r);
  return r;
};
const fakeReq = (extra) => ({
  session: { user: { _id: "u1" } },
  protocol: "https",
  get: () => "shop.example",
  body: {},
  query: {},
  ...extra,
});

test("rupees convert to a two-decimal USD string", () => {
  assert.equal(toUsd(8000), "100.00");
  assert.equal(toUsd(1299), "16.24");
});

test("pay: PayPal order is for the server's total in USD, and the shopper goes to approve it", async (t) => {
  t.mock.method(Cart, "findOne", async () => ({ products: [{ product: "p1", quantity: 2, finalprice: 0 }], coupon: { discount: 0 }, save: async () => {} }));
  t.mock.method(User, "findById", async () => ({ name: "Test", mobile: "1", addresses: [{ city: "Thrissur" }] }));
  // Awaited directly (checkoutTotals) or with .populate("category") (refreshCartPrices).
  const product = { price: 4000 };
  t.mock.method(Product, "findById", () => Object.assign(Promise.resolve(product), { populate: async () => product }));
  let saved = null;
  t.mock.method(Order, "create", async (doc) => {
    saved = { ...doc, _id: { toString: () => "o1" }, save: async () => {} };
    return saved;
  });
  const calls = [];
  t.mock.method(global, "fetch", async (url, opts) => {
    calls.push({ url, body: opts.body });
    if (url.endsWith("/v1/oauth2/token")) return { ok: true, json: async () => ({ access_token: "tok" }) };
    return { ok: true, json: async () => ({ id: "PP1", links: [{ rel: "approve", href: "https://sandbox.paypal/approve/PP1" }] }) };
  });

  const res = fakeRes();
  await payWithPayPal(fakeReq({ body: { selectedAddressIndex: "0", paymentOption: "withoutWallet", deductedTotalAmount: "1" } }), res);

  assert.equal(res.redirectedTo, "https://sandbox.paypal/approve/PP1");
  const create = JSON.parse(calls.find((c) => c.url.endsWith("/v2/checkout/orders")).body);
  assert.equal(create.purchase_units[0].amount.value, "100.00"); // ₹8000 / 80, not the "1" the form sent
  assert.equal(create.purchase_units[0].amount.currency_code, "USD");
  assert.equal(create.application_context.return_url, "https://shop.example/paypal/return");
  assert.equal(saved.paymentStatus, "failed");
  assert.equal(saved.paypalOrderId, "PP1");
  assert.equal(saved.paypalAmountUsd, "100.00");
});

const captureWith = (status, value) => async (url) => {
  if (url.endsWith("/v1/oauth2/token")) return { ok: true, json: async () => ({ access_token: "tok" }) };
  return {
    ok: true,
    json: async () => ({
      status,
      purchase_units: [{ payments: { captures: [{ status, amount: { currency_code: "USD", value } }] } }],
    }),
  };
};

const stubOrder = () => ({
  _id: "o1",
  paypalAmountUsd: "100.00",
  paymentStatus: "failed",
  cart: { paymentOption: "withoutWallet", walletAmount: 0 },
  save: async function () {},
});

test("return: a completed capture for the same amount marks the order paid", async (t) => {
  const order = stubOrder();
  t.mock.method(Order, "findOne", async () => order);
  t.mock.method(Cart, "findOneAndUpdate", async () => ({}));
  t.mock.method(Wallet, "findOne", async () => null);
  t.mock.method(global, "fetch", captureWith("COMPLETED", "100.00"));
  const res = fakeRes();
  await paypalReturn(fakeReq({ query: { token: "PP1" } }), res);
  assert.equal(order.paymentStatus, "success");
  assert.equal(res.redirectedTo, "/success");
});

test("return: a different captured amount or an unfinished capture does not mark it paid", async (t) => {
  for (const [status, value] of [["COMPLETED", "1.00"], ["PENDING", "100.00"]]) {
    const order = stubOrder();
    t.mock.method(Order, "findOne", async () => order);
    t.mock.method(global, "fetch", captureWith(status, value));
    const res = fakeRes();
    await paypalReturn(fakeReq({ query: { token: "PP1" } }), res);
    assert.equal(order.paymentStatus, "failed", `${status} ${value}`);
    assert.equal(res.redirectedTo, "/failed");
    t.mock.restoreAll();
  }
});

test("return: someone else's or an already-paid PayPal order is not captured", async (t) => {
  t.mock.method(Order, "findOne", async () => null);
  let fetched = false;
  t.mock.method(global, "fetch", async () => {
    fetched = true;
    return { ok: true, json: async () => ({}) };
  });
  const res = fakeRes();
  await paypalReturn(fakeReq({ query: { token: "PP-other" } }), res);
  assert.equal(res.redirectedTo, "/failed");
  assert.equal(fetched, false);
});
