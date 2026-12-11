// Shopper flows in a real browser on a LOCAL copy (in-memory MongoDB, throwaway users): npm run test:browser
// Uses the Edge (or Chrome) already installed: PW_CHANNEL=msedge (default) | chrome.
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
process.chdir(ROOT); // upload folders are relative to the repo, as on Render
const { chromium } = require("playwright-core");
const launch = () => chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
process.env.ADMIN_EMAIL = "admin@check.test";
process.env.ADMIN_PASSWORD = "check-admin-password-long";
process.env.SESSION_SECRET = "local-dialogs-check";
const R = (p) => require(path.join(ROOT, p));
const http = require("http");
const fs = require("fs");

const out = [];
const ok = (name, pass, detail) => out.push(`${pass ? "OK  " : "FAIL"} ${name} — ${detail}`);
const step = async (name, fn) => { try { const [p, d] = await fn(); ok(name, p, d); } catch (e) { ok(name, false, "ERROR " + e.message.split("\n")[0]); } };

(async () => {
  const { MongoMemoryServer } = R("node_modules/mongodb-memory-server");
  const mongod = await MongoMemoryServer.create();
  process.env.DB_URI = mongod.getUri("soundshoppie");
  const app = R("app.js");
  const mongoose = R("node_modules/mongoose");
  await mongoose.connect(process.env.DB_URI);
  await R("scripts/seed.js").seedDemo();
  await R("scripts/seed.js").ensureAdmin();
  const [User, Product, Cart, Order, Coupon] = ["users", "product", "cart", "order", "coupon"].map((m) => R("models/" + m));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const B = `http://127.0.0.1:${server.address().port}`;

  const browser = await launch();
  const native = [], errors = [];
  const newPage = async () => {
    const p = await (await browser.newContext({ viewport: { width: 1280, height: 850 } })).newPage();
    p.on("dialog", (d) => { native.push(d.type() + ": " + d.message()); d.dismiss(); });
    p.on("pageerror", (e) => errors.push(e.message));
    return p;
  };
  const popupText = async (p) => {
    await p.waitForSelector(".swal2-popup", { state: "visible", timeout: 8000 });
    return ((await p.textContent(".swal2-title")) + " " + (await p.textContent(".swal2-html-container"))).trim();
  };
  const press = async (p, which) => {
    await p.click(which === "yes" ? ".swal2-confirm" : ".swal2-cancel");
    await p.waitForSelector(".swal2-container", { state: "detached", timeout: 8000 });
  };

  // ---- shopper ----
  const p = await newPage();
  await p.goto(B + "/signup.");
  await p.fill('input[name="name"]', "Dialog Check");
  await p.fill('input[name="email"]', "bad@x");
  await p.fill('input[name="password"]', "check-pass-123");
  await p.fill('input[name="confirmPassword"]', "check-pass-123");
  await p.fill('input[name="mobile"]', "9000000002");
  await p.setInputFiles('input[name="image"]', path.join(ROOT, "public/images/855fa7e92a32c93d2e2935dc934e18e6.jpg"));
  await step("bad email shows a styled popup (not a browser box)", async () => {
    await p.click('form[action="/homeadd"] button[type="submit"]');
    const t = await popupText(p);
    const btnColor = await p.$eval(".swal2-confirm", (b) => getComputedStyle(b).color);
    await press(p, "yes");
    return [t.includes("Invalid email address") && p.url().endsWith("/signup."), `"${t}", button text ${btnColor}, still on sign-up`];
  });
  await step("4-letter ending (.test) now accepted, account created", async () => {
    await p.fill('input[name="email"]', "shopper@shop.test");
    await Promise.all([p.waitForURL((u) => !String(u).endsWith("/signup."), { timeout: 15000 }), p.click('form[action="/homeadd"] button[type="submit"]')]);
    return [!!(await User.findOne({ email: "shopper@shop.test" })), p.url().replace(B, "")];
  });
  const user = await User.findOne({ email: "shopper@shop.test" });
  const prod = await Product.findOne({ title: "Red On Ear Wired Headphones" });
  const items = async () => ((await Cart.findOne({ user: user._id })) || { products: [] }).products.length;

  await step("profile: Add Address button, full name on hover, Fav badge counts", async () => {
    await p.goto(B + "/userProfile");
    const before = await p.evaluate(() => ({
      add: document.querySelector('a[href*="/user/editProfile/"][href$="#addressForm"]')?.textContent.trim(),
      name: document.querySelector("#navbarDropdownMenuLink .h6"),
      fav: document.querySelector('a[href="/wishlist"] .badge')?.textContent.trim(),
    })).catch(() => null);
    const nav = await p.$eval("#navbarDropdownMenuLink .h6", (s) => ({ shown: s.textContent.trim(), title: s.title }));
    const avatar = await p.$eval("#navbarDropdownMenuLink img", (i) => ({ w: i.naturalWidth, src: i.getAttribute("src") }));
    fs.readdirSync("uploads/user").forEach((f) => fs.unlinkSync("uploads/user/" + f)); // what a Render restart does
    const afterWipe = await p.request.get(B + avatar.src);
    await p.goto(`${B}/add-to-wishlist/${prod._id}`);
    await p.goto(B + "/userProfile");
    const favAfter = await p.$eval('a[href="/wishlist"] .badge', (b) => b.textContent.trim());
    // The big photo on the profile and edit-profile pages must also come from the DB, after the wipe.
    const bigPhoto = async () => p.$eval(".profile-picture", (i) => ({ w: i.naturalWidth, src: i.getAttribute("src") }));
    const profilePic = await bigPhoto();
    await p.goto(`${B}/user/editProfile/${user._id}`);
    const editPic = await bigPhoto();
    const picsOk = [profilePic, editPic].every((x) => x.w >= 250 && x.src.startsWith("/userimage/"));
    const okAll = picsOk && avatar.w > 0 && avatar.src.startsWith("/userimage/") && afterWipe.status() === 200 && /jpeg/.test(afterWipe.headers()["content-type"]) && before.add === "Add Address" && nav.title === "Dialog Check" && nav.shown !== nav.title && before.fav === "0" && favAfter === "1";
    return [okAll, `avatar ${avatar.w}px, after disk wipe ${afterWipe.status()}, profile photo ${profilePic.w}px ${profilePic.src.split("/")[1]}, edit page ${editPic.w}px, button "${before.add}", name "${nav.shown}" title "${nav.title}", Fav ${before.fav} → ${favAfter}`];
  });

  await step("upload a new profile photo: the message says it worked (never \"[object Object]\")", async () => {
    await p.goto(`${B}/user/editProfile/${user._id}`);
    await p.setInputFiles('form#image input[name="image"]', path.join(ROOT, "public/images/855fa7e92a32c93d2e2935dc934e18e6.jpg"));
    await Promise.all([p.waitForURL(/\/userProfile/), p.click('form#image button[type="submit"]')]);
    const msg = await p.$eval("#msgs", (m) => ({ text: m.textContent.trim(), cls: m.className })).catch(() => null);
    return [!!msg && msg.text === "Profile picture updated successfully!" && /alert-success/.test(msg.cls), `message: ${JSON.stringify(msg)}`];
  });

  await step("no photo or a broken one: the default avatar shows, never a broken image", async () => {
    const photo = user.image;
    await User.updateOne({ _id: user._id }, { $unset: { image: 1 } });
    await p.goto(B + "/userProfile"); // the session still holds the old name, so the header tries it
    const none = await p.$eval(".profile-picture", (i) => ({ w: i.naturalWidth, src: i.getAttribute("src") }));
    await User.updateOne({ _id: user._id }, { $set: { image: photo } });
    await p.goto(B + "/userProfile");
    // A photo that fails to load (e.g. the DB is down): break the header and profile photos in place.
    await p.evaluate(() => document.querySelectorAll('#navbarDropdownMenuLink img, .profile-picture').forEach((i) => { i.src = "/public/images/missing.jpg"; }));
    await p.waitForTimeout(500);
    const broken = await p.$$eval('#navbarDropdownMenuLink img, .profile-picture', (l) => l.map((i) => ({ w: i.naturalWidth, src: i.getAttribute("src") })));
    const ok = none.w > 0 && none.src.endsWith("default-avatar.svg") && broken.length === 2 && broken.every((b) => b.w > 0 && b.src.endsWith("default-avatar.svg"));
    return [ok, `no photo → ${none.src} (${none.w}px); broken photos → ${broken.map((b) => `${b.src.split("/").pop()} ${b.w}px`).join(", ")}`];
  });

  await step("hearts: filled for a Fav product, outline for the rest (cards and product page)", async () => {
    await p.goto(B + "/viewproducts");
    const cards = await p.evaluate((id) => [...document.querySelectorAll(".product-card")].map((c) => ({
      mine: !!c.querySelector(`a[href="/productDetails/${id}"]`),
      solid: !!c.querySelector(".card-heart .fa-solid.fa-heart"), regular: !!c.querySelector(".card-heart .fa-regular.fa-heart"),
    })), String(prod._id));
    const mine = cards.find((c) => c.mine), others = cards.filter((c) => !c.mine);
    await p.goto(`${B}/productDetails/${prod._id}`);
    const pageSolid = await p.evaluate(() => !!document.querySelector(".product-actions .heart .fa-solid.fa-heart"));
    const other = await Product.findOne({ _id: R("node_modules/mongoose").trusted({ $ne: prod._id }) });
    await p.goto(`${B}/productDetails/${other._id}`);
    const otherOutline = await p.evaluate(() => !!document.querySelector(".product-actions .heart .fa-regular.fa-heart"));
    return [mine && mine.solid && others.length > 0 && others.every((c) => c.regular) && pageSolid && otherOutline,
      `Fav card filled ${mine && mine.solid}, ${others.filter((c) => c.regular).length}/${others.length} other cards outline, product page filled ${pageSolid}, other product page outline ${otherOutline}`];
  });

  await step("coupon hint only when a coupon is waiting to be unlocked", async () => {
    await p.request.get(`${B}/add-to-cart/${prod._id}`);
    const cartText = async () => { await p.goto(B + "/cart"); const t = await p.evaluate(() => document.body.innerText); return { hint: /unlock more coupons/.test(t), list: /Available Coupons/.test(t) }; };
    const day = 864e5, from = new Date(Date.now() - day), to = new Date(Date.now() + 30 * day);
    await Coupon.deleteMany({});
    const none = await cartText();
    await Coupon.create({ code: "BIG99", discount: 99999, startingDate: from, expiryDate: to, status: "active" });
    const locked = await cartText();
    await Coupon.create({ code: "SML1", discount: 100, startingDate: from, expiryDate: to, status: "active" });
    const fits = await cartText();
    await Coupon.deleteMany({});
    return [!none.hint && !none.list && locked.hint && !locked.list && fits.list && !fits.hint,
      `no coupons: hint ${none.hint}; only one needing a bigger cart: hint ${locked.hint}; one that fits: list ${fits.list}, hint ${fits.hint}`];
  });

  await step("cart delete: No keeps the item, Yes removes it", async () => {
    await p.request.get(`${B}/add-to-cart/${prod._id}`);
    await p.goto(B + "/cart");
    await p.click(".delete-btn");
    const t = await popupText(p);
    await press(p, "no");
    await p.waitForTimeout(500);
    const kept = await items();
    await p.click(".delete-btn");
    await popupText(p);
    await Promise.all([p.waitForURL(/\/cart/, { timeout: 15000 }), press(p, "yes")]);
    await p.waitForTimeout(500);
    return [kept === 1 && (await items()) === 0 && t.includes("delete this item"), `"${t}" — after No ${kept} item, after Yes ${await items()}`];
  });

  // COD order to cancel, a delivered one to return.
  await p.request.post(`${B}/user/address/${user._id}`, { form: { addressIndex: "0", houseName: "House 1", street: "Main St", village: "Town", district: "Thrissur", state: "Kerala", pincode: "680001" } });
  for (let i = 0; i < 2; i++) {
    await p.request.get(`${B}/add-to-cart/${prod._id}`);
    await p.request.post(`${B}/user/placeOrder/${user._id}`, { form: { selectedAddressIndex: "0", paymentMethod: "COD", paymentOption: "withoutWallet" } });
  }
  const [o1, o2] = await Order.find({ user: user._id }).sort({ _id: 1 });
  await Order.updateOne({ _id: o2._id }, { orderStatus: "Delivered", deliveredTimestamp: new Date() });

  await step("cancel order: styled confirm, Yes cancels it", async () => {
    await p.goto(`${B}/user/oders/${user._id}`);
    await p.click(`button[onclick^="sendStatusCancel('${o1._id}'"]`);
    const t = await popupText(p);
    await Promise.all([p.waitForLoadState("load"), press(p, "yes")]);
    await p.waitForTimeout(1500);
    const s = (await Order.findById(o1._id)).orderStatus;
    // the list shows the price charged (order line), "Paid", "Cancelled"
    await Order.updateOne({ _id: o1._id }, { $set: { "cart.products.0.finalprice": 1234 } });
    await p.goto(`${B}/user/oders/${user._id}`);
    const txt = await p.evaluate(() => document.body.innerText);
    const words = { paid: txt.includes("Paid Amount"), payed: txt.includes("Payed"), cancelled: /Cancelled/.test(txt), charged: txt.includes("₹1234.00") };
    return [s === "Cancel" && t.includes("cancel this order") && words.paid && !words.payed && words.cancelled && words.charged, `"${t}" → order ${s}; list ${JSON.stringify(words)}`];
  });
  await step("return order: text box, empty is refused, reason is saved", async () => {
    await p.goto(`${B}/user/oders/${user._id}`);
    await p.click(`button[onclick^="sendStatusReturn('${o2._id}'"]`);
    const t = await popupText(p);
    await p.click(".swal2-confirm");
    const msg = await p.textContent(".swal2-validation-message");
    await p.fill(".swal2-input", "Too big for my ears");
    await press(p, "yes");
    await p.waitForTimeout(1500);
    const o = await Order.findById(o2._id);
    return [o.orderStatus === "Return" && o.reason === "Too big for my ears" && /type something/.test(msg), `"${t}", empty → "${msg}", saved ${o.orderStatus}/"${o.reason}"`];
  });
  await step("no Cancel button on a shipped order", async () => {
    await Order.updateOne({ _id: o1._id }, { orderStatus: "Shipped" });
    await p.goto(`${B}/user/oders/${user._id}`);
    const n = await p.locator(`button[onclick^="sendStatusCancel('${o1._id}'"]`).count();
    return [n === 0, `${n} cancel button(s)`];
  });
  await step("COD order from the checkout page; Fav badge right on the 'order placed' page (a POST)", async () => {
    await p.request.get(`${B}/add-to-cart/${prod._id}`);
    await p.goto(`${B}/user/checkOut/${user._id}`);
    await Promise.all([p.waitForLoadState("load"), p.click("#cashCollapse button[type=submit]")]);
    await p.waitForTimeout(800);
    const fav = await p.$eval('a[href="/wishlist"] .badge', (b) => b.textContent.trim());
    return [/Order Success/i.test(await p.title()) && fav === "1", `page "${await p.title()}", Fav ${fav} (wishlist has 1)`];
  });
  await step("footer at the window bottom when a price filter finds nothing", async () => {
    const out = [];
    for (const w of [390, 1366]) {
      await p.setViewportSize({ width: w, height: 900 });
      await p.goto(`${B}/products/sortby/priceRange?sortBy=high-to-low&minPrice=34000&maxPrice=`);
      out.push(await p.evaluate(() => ({ empty: /No products available/.test(document.body.innerText), bottom: Math.round(document.querySelector(".site-footer").getBoundingClientRect().bottom), vh: innerHeight })));
    }
    await p.setViewportSize({ width: 1280, height: 850 });
    // never floating above the window's bottom edge (a taller page just puts it further down)
    return [out.every((o) => o.empty && o.bottom >= o.vh), out.map((o) => `footer ends ${o.bottom}px, window ${o.vh}px`).join("; ")];
  });

  // ---- admin: delete link with an apostrophe in the name ----
  const a = await newPage();
  await Product.updateOne({ _id: prod._id }, { title: "Kid's Speaker" });
  await a.goto(B + "/admin");
  await a.fill('input[name="email"]', process.env.ADMIN_EMAIL);
  await a.fill('input[name="password"]', process.env.ADMIN_PASSWORD);
  await Promise.all([a.waitForURL((u) => String(u).endsWith("/admin"), { timeout: 15000 }), a.click('#loginForm button[type="submit"]')]);
  await step("admin delete link: name with an apostrophe, No keeps the product", async () => {
    await a.goto(B + "/admin/products");
    const info = await a.evaluate(() => ({ url: location.pathname, title: document.title, filter: !!document.querySelector(".dataTables_filter input"), links: document.querySelectorAll("a[data-confirm]").length, msg: (document.querySelector(".alert, #msgs") || {}).innerText }));
    if (!info.filter) throw new Error(JSON.stringify(info));
    await a.fill(".dataTables_filter input", "Kid");
    await a.click(`a[href="/product/delete/${prod._id}"]`);
    const t = await popupText(a);
    await press(a, "no");
    await a.waitForTimeout(500);
    const still = !!(await Product.findById(prod._id));
    return [t.includes("Kid's Speaker") && still && a.url().endsWith("/admin/products"), `"${t}", product kept=${still}`];
  });

  ok("no browser alert/confirm/prompt boxes", native.length === 0, native.join(" | ") || "none");
  ok("no script errors", errors.length === 0, errors.slice(0, 3).join(" | ") || "none");
  await browser.close(); server.close(); await mongoose.disconnect(); await mongod.stop();
  console.log(out.join("\n"));
  console.log(`\n${out.filter((l) => l.startsWith("OK")).length}/${out.length} OK`);
  process.exit(out.some((l) => l.startsWith("FAIL")) ? 1 : 0);
})().catch((e) => { console.log(out.join("\n")); console.error("CHECK CRASHED:", e.stack.split("\n").slice(0, 3).join(" / ")); process.exit(1); });
