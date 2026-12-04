/*
  Regression tests for the 2026 security fixes. Run: npm test (no database needed).
  Each test names the hole it guards; put the old code back and it fails.
*/
process.env.NODE_ENV = "test";
process.env.RAZORPAY_KEY_ID = "rzp_test_dummy";
process.env.RAZORPAY_KEY_SECRET = "test_secret_for_signature_checks";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");

const app = require("../app");
const { signatureValid } = require("../controller/razorpayController");
const { checkoutTotals } = require("../controller/checkoutTotals");
const { ownAccount } = require("../middlewares/ownership");
const Product = require("../models/product");
const Wallet = require("../models/wallet");

let server;
let base;
test.before(async () => {
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const get = (path, opts) => fetch(base + path, { redirect: "manual", ...opts });

test("project files are not served (was express.static(__dirname))", async () => {
  for (const path of ["/package.json", "/app.js", "/controller/userController.js", "/.env", "/scripts/seed.js"]) {
    const res = await get(path);
    const body = await res.text();
    assert.notEqual(res.status, 200, `${path} must not be served`);
    assert.ok(!body.includes("require(") && !body.includes('"dependencies"'), `${path} leaked source`);
  }
  assert.equal((await get("/manifest.json")).status, 200);
  assert.equal((await get("/sw.js")).status, 200);
});

test("profile image route cannot leave uploads/user (was path traversal)", async () => {
  const res = await get("/userimage/..%2F..%2Fpackage.json");
  const body = await res.text();
  assert.notEqual(res.status, 200);
  assert.ok(!body.includes('"dependencies"'));
});

test("admin actions need an admin session (category/coupon update and graph data were open)", async () => {
  const update = await get("/category/update/64b000000000000000000000", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Hacked" }),
  });
  assert.match(await update.text(), /Admin Login/i);
  const coupon = await get("/coupon/update/64b000000000000000000000", { method: "POST" });
  assert.match(await coupon.text(), /Admin Login/i);
  const graph = await get("/graphdata");
  assert.match(await graph.text(), /Admin Login/i);
});

test("shopper pages need a login", async () => {
  const res = await get("/user/order/view/64b000000000000000000000");
  assert.equal(res.status, 302);
  assert.match(res.headers.get("location") || "", /login/i);
});

test("health check reports the database state", async () => {
  const res = await get("/healthz");
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { ok: false });
});

test("Razorpay signature: genuine passes, tampered or malformed fails", () => {
  const sig = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update("order_1|pay_1").digest("hex");
  assert.equal(signatureValid("order_1", "pay_1", sig), true);
  assert.equal(signatureValid("order_1", "pay_2", sig), false);
  assert.equal(signatureValid("order_1", "pay_1", sig.slice(0, -1)), false);
  assert.equal(signatureValid("order_1", "pay_1", undefined), false);
  assert.equal(signatureValid({ $ne: 1 }, "pay_1", sig), false);
});

test("checkout amounts come from the database, not the form", async (t) => {
  const prices = { a: 1000, b: 250 };
  t.mock.method(Product, "findById", async (id) => (prices[id] ? { price: prices[id] } : null));
  let wallet = { balance: 10000 };
  t.mock.method(Wallet, "findOne", async () => wallet);
  const cart = {
    products: [
      { product: "a", quantity: 2, finalprice: 900 }, // offer price wins: 1800
      { product: "b", quantity: 1, finalprice: 0 }, //   list price: 250
    ],
    coupon: { discount: 50 },
  };

  const plain = await checkoutTotals("u1", cart, "withoutWallet");
  assert.equal(plain.totalAmount, 2050);
  assert.equal(plain.deductedTotalAmount, 2000);
  assert.equal(plain.walletAmount, 0);

  // Wallet pays at most 50% of the total, like the checkout page shows.
  const rich = await checkoutTotals("u1", cart, "withWallet");
  assert.equal(rich.walletAmount, 1025);
  assert.equal(rich.deductedTotalAmount, 975);
  assert.equal(rich.newWalletBalance, 8975);

  wallet = { balance: 300 };
  const poor = await checkoutTotals("u1", cart, "withWallet");
  assert.equal(poor.walletAmount, 300);
  assert.equal(poor.newWalletBalance, 0);

  // A coupon larger than the order covers at most half of it (never free, never negative).
  const huge = await checkoutTotals("u1", { ...cart, coupon: { discount: 99999 } }, "withoutWallet");
  assert.equal(huge.deductedTotalAmount, 1025);
});

test("ownAccount: another user's id is refused, and a form userId is replaced", () => {
  const res = () => {
    const r = { code: 200, rendered: null };
    r.status = (c) => ((r.code = c), r);
    r.render = (v) => ((r.rendered = v), r);
    return r;
  };
  let nexted = 0;
  const next = () => nexted++;

  const other = res();
  ownAccount({ session: { user: { _id: "me" } }, params: { id: "someone-else" }, body: {} }, other, next);
  assert.equal(other.code, 403);
  assert.equal(nexted, 0);

  const otherCap = res();
  ownAccount({ session: { user: { _id: "me" } }, params: { Id: "someone-else" }, body: {} }, otherCap, next);
  assert.equal(otherCap.code, 403);

  const req = { session: { user: { _id: "me" } }, params: { id: "me" }, body: { userId: "victim" } };
  ownAccount(req, res(), next);
  assert.equal(nexted, 1);
  assert.equal(req.body.userId, "me");
});
