// Admin pages and actions in a real browser on a LOCAL copy (in-memory MongoDB, throwaway admin): npm run test:browser
// Uses the Edge (or Chrome) already installed: PW_CHANNEL=msedge (default) | chrome.
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
process.chdir(ROOT); // upload folders are relative to the repo, as on Render
const { chromium } = require("playwright-core");
const launch = () => chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
process.env.ADMIN_EMAIL = "admin@check.test";
process.env.ADMIN_PASSWORD = "check-admin-password-long";
process.env.SESSION_SECRET = "local-admin-check";
const R = (p) => require(path.join(ROOT, p));
const http = require("http");
const fs = require("fs");

const out = [];
const ok = (name, pass, detail) => out.push(`${pass ? "OK  " : "FAIL"} ${name} — ${detail}`);
const step = async (name, fn) => { try { const [p, d] = await fn(); ok(name, p, d); } catch (e) { ok(name, false, "ERROR " + e.message.split("\n")[0]); } };

(async () => {
  const started = Date.now();
  const { MongoMemoryServer } = R("node_modules/mongodb-memory-server");
  const mongod = await MongoMemoryServer.create();
  process.env.DB_URI = mongod.getUri("soundshoppie");
  const app = R("app.js");
  const mongoose = R("node_modules/mongoose");
  await mongoose.connect(process.env.DB_URI);
  await R("scripts/seed.js").seedDemo();
  await R("scripts/seed.js").ensureAdmin();
  const [User, Product, Order, Category, Coupon, Carousel] = ["users", "product", "order", "category", "coupon", "carousel"].map((m) => R("models/" + m));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const B = `http://127.0.0.1:${server.address().port}`;
  const browser = await launch();

  // a shopper with one COD order, so the order pages have something to show
  const shop = await browser.newContext();
  await shop.request.post(`${B}/homeadd`, { form: { name: "Order Shopper", email: "orders@check.test", mobile: "9000000003", password: "check-pass-123" } });
  const shopper = await User.findOne({ email: "orders@check.test" });
  const prod = await Product.findOne({ title: "Red On Ear Wired Headphones" });
  await shop.request.get(`${B}/add-to-cart/${prod._id}`);
  await shop.request.post(`${B}/user/address/${shopper._id}`, { form: { addressIndex: "0", houseName: "H", street: "S", village: "V", district: "D", state: "Kerala", pincode: "680001" } });
  await shop.request.post(`${B}/user/placeOrder/${shopper._id}`, { form: { selectedAddressIndex: "0", paymentMethod: "COD", paymentOption: "withoutWallet" } });
  const order = await Order.findOne({ user: shopper._id });

  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  const a = await ctx.newPage();
  const errors = [], native = [], bad = [];
  a.on("pageerror", (e) => errors.push(`${new URL(a.url()).pathname}: ${e.message}`));
  a.on("dialog", (d) => { native.push(d.message()); d.dismiss(); });
  a.on("response", (r) => { if (r.status() >= 500) bad.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await a.goto(B + "/admin");
  await a.fill('input[name="email"]', process.env.ADMIN_EMAIL);
  await a.fill('input[name="password"]', process.env.ADMIN_PASSWORD);
  await Promise.all([a.waitForURL((u) => String(u).endsWith("/admin")), a.click('#loginForm button[type="submit"]')]);

  const cat = await Category.findOne();
  const pages = ["/admin", "/admin/products", "/addProduct", `/product/edit/${prod._id}`, "/admin/category", "/category/add",
    `/category/edit/${cat._id}`, "/admin/coupons", "/coupon/add", "/admin/orders", `/admin/order/view/${order._id}`,
    "/admin/sales-report", "/admin/users", "/admin/carousel_table", "/carousel/add"];
  const car = await Carousel.findOne();
  if (car) pages.push(`/carousel/edit/${car._id}`);
  for (const path of pages) {
    await step(`page ${path.replace(/[0-9a-f]{24}/, ":id")}`, async () => {
      const before = errors.length;
      const res = await a.goto(B + path, { waitUntil: "networkidle" });
      const info = await a.evaluate(() => ({
        title: document.title,
        login: /Admin Login/i.test(document.title),
        broken: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.getAttribute("src")).map((i) => i.getAttribute("src")).slice(0, 3),
        overflow: document.documentElement.scrollWidth - innerWidth,
      }));
      const errs = errors.slice(before);
      return [res.status() === 200 && !info.login && info.broken.length === 0 && errs.length === 0,
        `${res.status()} "${info.title}"${info.broken.length ? ", broken " + info.broken.join(" ") : ""}${errs.length ? ", script error " + errs[0] : ""}${info.overflow > 0 ? `, ${info.overflow}px sideways scroll` : ""}`];
    });
  }

  await step("add a product with a photo", async () => {
    await a.goto(B + "/addProduct");
    await a.fill('input[name="title"]', "Admin Check Speaker");
    await a.selectOption('select[name="categoryId"]', { index: 1 }).catch(() => a.selectOption('select[name="categoryId"]', { index: 0 }));
    await a.fill('input[name="price"]', "4999");
    await a.fill('input[name="offerprice"]', "4499");
    await a.selectOption('select[name="status"]', "active");
    await a.fill('textarea[name="description"], input[name="description"]', "Check product");
    await a.fill('input[name="stock"]', "5");
    await a.setInputFiles('input[name="images"]', path.join(ROOT, "public/images/855fa7e92a32c93d2e2935dc934e18e6.jpg"));
    // 4499 is a sale price, but the field is the discount (₹ off, max 30%): explain, don't just go red
    await a.click('form[action="/product/add"] button[type="submit"]');
    await a.waitForSelector(".swal2-popup", { timeout: 8000 });
    const why = await a.textContent(".swal2-html-container");
    await a.click(".swal2-confirm");
    await a.waitForSelector(".swal2-container", { state: "detached" });
    await a.fill('input[name="offerprice"]', "500");
    await Promise.all([a.waitForLoadState("load"), a.click('form[action="/product/add"] button[type="submit"]')]);
    if (!/30% of the price/.test(why)) return [false, `no explanation for a too-big discount: "${why}"`];
    const p = await Product.findOne({ title: "Admin Check Speaker" });
    if (!p) return [false, `not created (now on ${new URL(a.url()).pathname}): ${(await a.evaluate(() => (document.querySelector(".alert, #msgs, .text-danger") || {}).innerText || "")).slice(0, 160)}`];
    const img = await a.request.get(`${B}/uploads/product/${p.images[0]}`);
    return [img.status() === 200 && p.offerprice === 500, `"${why}" → with ₹500 off: created, ${p.images.length} photo(s), photo ${img.status()}`];
  });
  await step("order status → Delayed (styled success, then saved)", async () => {
    await a.goto(B + "/admin/orders");
    await a.selectOption(`.order-status-select[data-order-id="${order._id}"]`, "Delayed");
    await a.waitForSelector(".swal2-popup", { timeout: 8000 });
    const t = await a.textContent(".swal2-html-container");
    await Promise.all([a.waitForLoadState("load"), a.click(".swal2-confirm")]);
    await a.waitForTimeout(800);
    const s = (await Order.findById(order._id)).orderStatus;
    return [s === "Delayed" && /updated successfully/.test(t), `"${t}" → ${s}`];
  });
  await step("block, then unblock a shopper", async () => {
    await a.goto(B + "/admin/users");
    await Promise.all([a.waitForLoadState("load"), a.click(`form[action="/admin/block/${shopper._id}"] button`)]);
    const blocked = (await User.findById(shopper._id)).access;
    await a.goto(B + "/admin/users");
    await Promise.all([a.waitForLoadState("load"), a.click(`form[action="/admin/unblock/${shopper._id}"] button`)]);
    const after = (await User.findById(shopper._id)).access;
    return [blocked === "blocked" && after === "unblocked", `block → ${blocked}, unblock → ${after}`];
  });
  await step("add a category and a coupon", async () => {
    await a.goto(B + "/category/add");
    await a.fill('input[name="name"]', "Check Category");
    await a.fill('input[name="offerpercentage"]', "10");
    await a.selectOption('select[name="status"]', "active");
    await a.fill('textarea[name="description"], input[name="description"]', "x");
    await Promise.all([a.waitForLoadState("load"), a.click('form[action="/admin/category/add"] button[type="submit"]')]);
    await a.goto(B + "/coupon/add");
    await a.fill('input[name="code"]', "CHK10");
    await a.fill('input[name="startingDate"]', new Date().toISOString().slice(0, 10)); // the form allows today onwards
    await a.fill('input[name="expiryDate"]', "2027-12-31");
    await a.fill('input[name="discount"]', "100");
    await a.selectOption('select[name="status"]', "active");
    await Promise.all([a.waitForLoadState("load"), a.click('form[action="/coupon/add"] button[type="submit"]')]);
    const couponMsg = (await a.evaluate(() => (document.querySelector(".alert, #msgs, .text-danger") || {}).innerText || "")).slice(0, 160);
    const c = await Category.exists({ name: "Check Category" }), k = await Coupon.exists({ code: "CHK10" });
    return [!!c && !!k, `category ${c ? "added" : "missing"}, coupon ${k ? "added" : "missing: " + couponMsg}`];
  });

  ok("no server errors (5xx)", bad.length === 0, bad.slice(0, 4).join(" | ") || "none");
  ok("no browser alert/confirm boxes", native.length === 0, native.join(" | ") || "none");
  ok("no script errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
  await browser.close(); server.close(); await mongoose.disconnect(); await mongod.stop();
  for (const f of fs.readdirSync("uploads/product")) if (fs.statSync("uploads/product/" + f).mtimeMs >= started) fs.unlinkSync("uploads/product/" + f); // photos this run added
  console.log(out.join("\n"));
  console.log(`\n${out.filter((l) => l.startsWith("OK")).length}/${out.length} OK`);
  process.exit(out.some((l) => l.startsWith("FAIL")) ? 1 : 0);
})().catch((e) => { console.log(out.join("\n")); console.error("CHECK CRASHED:", e.stack.split("\n").slice(0, 3).join(" / ")); process.exit(1); });
