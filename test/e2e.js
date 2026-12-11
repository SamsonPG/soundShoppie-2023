// End-to-end run of SoundShoppie against a throwaway in-memory MongoDB on localhost.
// Signs up test shoppers, uses the real cart/wishlist/address/checkout routes, then tries each
// attack found in the Dec 2026 review and prints WORKS / SAFE, or BROKEN / VULNERABLE.
// Run: npm run test:e2e   (first run downloads a MongoDB binary; exits 1 if any check fails)
const http = require("node:http");
const path = require("node:path");
const { MongoMemoryServer } = require("mongodb-memory-server");

const repo = path.resolve(__dirname, "..");
process.chdir(repo); // uploads/ is resolved from the working folder
const r = (m) => require(path.join(repo, m));
process.env.NODE_ENV = "development"; // plain http: cookies without the Secure flag
process.env.SESSION_SECRET = "e2e-session-secret";
// Text-message handlers switch on only with Twilio settings. The reset step never calls Twilio,
// so dummy values are enough to exercise it.
process.env.TWILIO_ACCOUNT_SID = "AC00000000000000000000000000000000";
process.env.TWILIO_AUTH_TOKEN = "e2e";
process.env.TWILIO_SERVICE_SID = "VA00000000000000000000000000000000";
// Throwaway admin for this in-memory database only (scripts/seed.js ensureAdmin creates it).
process.env.ADMIN_EMAIL = "admin@e2e.test";
process.env.ADMIN_PASSWORD = "e2e-admin-password-long";

const results = [];
const record = (kind, name, ok, detail = "") => results.push({ kind, name, ok, detail });
const check = async (kind, name, fn) => {
  try { const { ok, detail } = await fn(); record(kind, name, ok, detail); }
  catch (e) { record(kind, name, false, "ERROR " + e.message); }
};

(async () => {
  const mongod = await MongoMemoryServer.create();
  process.env.DB_URI = mongod.getUri("soundshoppie");
  const app = r("app.js");
  const mongoose = r("node_modules/mongoose");
  await mongoose.connect(process.env.DB_URI);
  await r("scripts/seed.js").seedDemo();
  await r("scripts/seed.js").ensureAdmin();
  const [User, Product, Cart, Order, Wallet, Coupon, Wishlist] =
    ["users", "product", "cart", "order", "wallet", "coupon", "wishlist"].map((m) => r("models/" + m));
  const bcrypt = r("node_modules/bcryptjs");
  const server = http.createServer(app);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;

  const client = () => {
    let cookie = "";
    const req = async (method, p, body, json, extraHeaders = {}) => {
      const headers = { ...(cookie ? { cookie } : {}), ...extraHeaders };
      let payload;
      if (body instanceof FormData) payload = body; // multipart (fetch sets the boundary)
      else if (body) {
        headers["content-type"] = json ? "application/json" : "application/x-www-form-urlencoded";
        payload = json ? JSON.stringify(body) : new URLSearchParams(body).toString();
      }
      const res = await fetch(base + p, { method, headers, body: payload, redirect: "manual" });
      for (const c of res.headers.getSetCookie()) if (c.startsWith("connect.sid=")) cookie = c.split(";")[0];
      return { status: res.status, location: res.headers.get("location"), text: await res.text(), headers: res.headers };
    };
    return {
      get: (p, headers) => req("GET", p, null, false, headers),
      post: (p, b, json) => req("POST", p, b, json),
      // as if the browser followed a link from another site
      crossSite: (p) => req("GET", p, null, false, { "sec-fetch-site": "cross-site" }),
    };
  };
  let n = 0;
  const signup = async (extra = {}) => {
    n++;
    const c = client();
    const u = { name: `Shopper ${n}`, email: `shopper${n}@e2e.test`, mobile: `90000000${String(n).padStart(2, "0")}`, password: `pass-${n}-long-enough`, ...extra };
    await c.post("/homeadd", u);
    const doc = await User.findOne({ email: u.email });
    return { c, u, id: String(doc._id) };
  };
  const product = (title) => Product.findOne({ title });
  const cartOf = (id) => Cart.findOne({ user: id });
  const addAddress = (s) => s.c.post(`/user/address/${s.id}`, { addressIndex: "0", houseName: "House 1", street: "Main St", village: "Town", district: "Thrissur", state: "Kerala", pincode: "680001" });
  const walletBalance = async (id) => (await Wallet.find({ owner: id })).reduce((t, w) => t + w.balance, 0);

  // ---------- functional: the signed-in shop works ----------
  const A = await signup();
  await check("works", "sign up (email) creates the account and signs in", async () => {
    const res = await A.c.get("/userHome");
    return { ok: res.status === 200 && res.text.includes("/userlogout"), detail: `GET /userHome ${res.status}` };
  });
  await check("works", "sign up with a profile photo: photo kept in the database, survives a disk wipe", async () => {
    const fs = require("node:fs");
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "Photo Shopper", email: "photo@e2e.test", mobile: "9000000099", password: "photo-pass-long" })) form.append(k, v);
    form.append("image", new Blob([fs.readFileSync(path.join(repo, "uploads", "carousel", "banner-speaker.jpg"))], { type: "image/jpeg" }), "me.jpg");
    const res = await client().post("/homeadd", form);
    const u = await User.findOne({ email: "photo@e2e.test" }).select("+imageData");
    const onDisk = !!(u && u.image) && fs.existsSync(path.join(repo, "uploads", "user", u.image)); // Render wipes the disk
    const served = u && u.image ? await client().get(`/userimage/${u.image}`) : { status: 0, headers: new Headers() };
    const gone = await client().get("/userimage/1700000000000-lost.jpg"); // a photo lost before this fix
    const ok = res.status === 200 && !!u?.imageData?.length && !onDisk && served.status === 200 &&
      /image\/jpeg/.test(served.headers.get("content-type")) && gone.status === 302 && /default-avatar/.test(gone.location);
    return { ok, detail: `sign-up ${res.status}, ${u?.imageData?.length || 0}-byte photo in DB, on disk ${onDisk}, served ${served.status} ${served.headers.get("content-type")}, lost photo → ${gone.status} ${gone.location}` };
  });
  await check("works", "a typed /login reaches the sign-in page", async () => {
    const res = await client().get("/login");
    return { ok: res.status === 301 && res.location === "/login.", detail: `/login → ${res.status} ${res.location}` };
  });
  await check("works", "log out, then log in with email + password", async () => {
    await A.c.get("/userlogout");
    const login = await A.c.post("/login", { email: A.u.email, password: A.u.password });
    const home = await A.c.get("/userHome");
    return { ok: login.status === 302 && home.status === 200, detail: `login ${login.status} -> home ${home.status}` };
  });
  const red = await product("Red On Ear Wired Headphones");
  const pro = await product("Wireless Earbuds Pro");
  await check("works", "add to cart, +, -, cart page shows the item", async () => {
    await A.c.get(`/add-to-cart/${red._id}`);
    const line = (await cartOf(A.id)).products[0];
    await A.c.get(`/cart/increment/${line._id}`);
    const q2 = (await cartOf(A.id)).products[0].quantity;
    await A.c.get(`/cart/decrement/${line._id}`);
    const q1 = (await cartOf(A.id)).products[0].quantity;
    const page = await A.c.get("/cart");
    return { ok: q2 === 2 && q1 === 1 && page.status === 200 && page.text.includes(red.title), detail: `qty 2->${q2}, 1->${q1}, page ${page.status}` };
  });
  await check("works", "wishlist add, view, remove", async () => {
    await A.c.get(`/add-to-wishlist/${pro._id}`);
    const view = await A.c.get("/wishlist");
    await A.c.get("/delete-wishlist-item/0");
    const after = await Wishlist.findOne({ user: A.id });
    return { ok: view.text.includes(pro.title) && after.products.length === 0, detail: `listed=${view.text.includes(pro.title)} left=${after.products.length}` };
  });
  await check("works", "add an address, checkout page loads", async () => {
    await addAddress(A);
    const page = await A.c.get(`/user/checkOut/${A.id}`);
    const u = await User.findById(A.id);
    return { ok: u.addresses.length === 1 && page.status === 200, detail: `addresses=${u.addresses.length} checkout ${page.status}` };
  });
  await check("works", "cash-on-delivery order is placed and the cart empties", async () => {
    const res = await A.c.post(`/user/placeOrder/${A.id}`, { selectedAddressIndex: "0", paymentMethod: "COD", paymentOption: "withoutWallet" });
    const o = await Order.findOne({ user: A.id }).sort({ _id: -1 });
    const cart = await cartOf(A.id);
    return { ok: res.status === 200 && o && o.paymentMethod === "COD" && cart.products.length === 0, detail: `status ${res.status}, order ${o && o.paymentMethod}/${o && o.paymentStatus}, cart ${cart.products.length}` };
  });

  // ---------- attacks: each should be SAFE ----------
  await check("attack", "COD form posted as 'Razorpay' becomes a paid online order", async () => {
    await A.c.get(`/add-to-cart/${red._id}`);
    await A.c.post(`/user/placeOrder/${A.id}`, { selectedAddressIndex: "0", paymentMethod: "Razorpay", paymentOption: "withoutWallet" });
    const o = await Order.findOne({ user: A.id }).sort({ _id: -1 });
    const vuln = o.paymentMethod === "Razorpay" && o.paymentStatus === "success";
    return { ok: !vuln, detail: `saved as ${o.paymentMethod}/${o.paymentStatus}` };
  });
  await check("attack", "cancel an order after it was delivered (keep goods + refund)", async () => {
    const o = await Order.findOne({ user: A.id }).sort({ _id: -1 });
    await Order.updateOne({ _id: o._id }, { orderStatus: "Delivered" });
    const res = await A.c.post(`/user/order/update/${o._id}`, { orderStatus: "Cancel" }, true);
    const after = await Order.findById(o._id);
    return { ok: after.orderStatus === "Delivered", detail: `response ${res.text.slice(0, 40)}, status now ${after.orderStatus}` };
  });
  await check("attack", "refund pays back more than was paid (coupon) / twice (parallel page loads)", async () => {
    const B = await signup();
    await addAddress(B);
    const u = await User.findById(B.id);
    const o = await Order.create({
      user: B.id, userName: u.name, mobile: u.mobile, address: u.addresses[0], orderStatus: "Processing", reason: "",
      paymentMethod: "Razorpay", paymentStatus: "success",
      cart: { products: [{ product: pro._id, quantity: 1, finalprice: 10000 }], totalAmount: 10000, coupon: { code: "X", discount: 2000 }, deductedTotalAmount: 8000, walletAmount: 0, newWalletBalance: 0, paymentOption: "withoutWallet" },
    });
    await B.c.post(`/user/order/update/${o._id}`, { orderStatus: "Cancel" }, true);
    await Promise.all([1, 2, 3, 4].map(() => B.c.get(`/user/oders/${B.id}`)));
    const bal = await walletBalance(B.id);
    return { ok: bal === 8000, detail: `paid 8000, wallet credited ${bal}` };
  });
  await check("attack", "apply a big coupon, then shrink the cart (coupon > half the order)", async () => {
    const C = await signup();
    await addAddress(C);
    await Coupon.create({ code: "BIG5000", discount: 5000, status: "active", startingDate: new Date(Date.now() - 864e5), expiryDate: new Date(Date.now() + 864e5) });
    await C.c.get(`/add-to-cart/${pro._id}`); // 12,999
    await C.c.post("/apply-coupon", { couponCode: "BIG5000" });
    const applied = (await cartOf(C.id)).coupon.discount;
    const line = (await cartOf(C.id)).products[0];
    await C.c.get(`/add-to-cart/${red._id}`);
    await C.c.get(`/cart/delete/${line._id}`); // only the 1,169 item is left
    await C.c.post(`/user/placeOrder/${C.id}`, { selectedAddressIndex: "0", paymentMethod: "COD", paymentOption: "withoutWallet" });
    const o = await Order.findOne({ user: C.id }).sort({ _id: -1 });
    const total = o.cart.totalAmount, pay = o.cart.deductedTotalAmount;
    return { ok: applied === 5000 && pay >= total / 2, detail: `coupon ${applied} on a ${total} order -> pays ${pay}` };
  });
  await check("attack", "reset someone's password with only their phone number (no code)", async () => {
    const V = await signup();
    const attacker = client();
    await attacker.post("/otp/changePassword", { mobile: V.u.mobile, password: "attacker-chose-this" });
    const v = await User.findById(V.id);
    const taken = await bcrypt.compare("attacker-chose-this", v.password);
    return { ok: !taken, detail: taken ? "password replaced" : "unchanged" };
  });
  await check("attack", "abandoned online payment + orders page adds stock back (inflation)", async () => {
    const D = await signup();
    await addAddress(D);
    const before = (await product("Studio Wired Headphones")).stock;
    const studio = await product("Studio Wired Headphones");
    await D.c.get(`/add-to-cart/${studio._id}`); // reserves 1
    const u = await User.findById(D.id);
    await Order.create({ user: D.id, userName: u.name, mobile: u.mobile, address: u.addresses[0], orderStatus: "Processing", reason: "", paymentMethod: "Razorpay", paymentStatus: "failed", cart: { products: [{ product: studio._id, quantity: 1, finalprice: 3149 }], totalAmount: 3149, deductedTotalAmount: 3149, walletAmount: 0, newWalletBalance: 0, paymentOption: "withoutWallet" } });
    await D.c.get(`/user/oders/${D.id}`);
    const after = (await product("Studio Wired Headphones")).stock;
    return { ok: after === before - 1, detail: `stock ${before} -> ${after} with 1 still in the cart` };
  });
  await check("attack", "wallet disappears after renaming the account", async () => {
    const E = await signup();
    await E.c.get("/cart"); // creates the wallet
    await Wallet.updateOne({ owner: E.id }, { balance: 500 });
    await E.c.post(`/update-user-info/${E.id}`, { name: "Renamed Shopper", email: E.u.email, mobile: E.u.mobile });
    const page = await E.c.get("/cart");
    const wallets = await Wallet.countDocuments({ owner: E.id });
    return { ok: wallets === 1, detail: `${wallets} wallet(s) after rename` };
  });
  await check("attack", "one shopper reserves a product's whole stock (+ clicked 30 times)", async () => {
    const F = await signup();
    const amp = await product("Desktop Headphone Amplifier");
    await F.c.get(`/add-to-cart/${amp._id}`);
    const line = (await cartOf(F.id)).products[0];
    for (let i = 0; i < 30; i++) await F.c.get(`/cart/increment/${line._id}`);
    const q = (await cartOf(F.id)).products[0].quantity;
    const left = (await product("Desktop Headphone Amplifier")).stock;
    return { ok: q <= 5, detail: `quantity ${q}, stock left ${left}` };
  });
  await check("attack", "session store keeps the password hash", async () => {
    const docs = await mongoose.connection.db.collection("sessions").find().toArray();
    // connect-mongo stores each session as a JSON string
    const leaked = docs.filter((d) => /"password":"\$2/.test(typeof d.session === "string" ? d.session : JSON.stringify(d.session))).length;
    return { ok: leaked === 0, detail: `${leaked} of ${docs.length} sessions hold a bcrypt hash` };
  });
  await check("attack", "unlimited password guesses", async () => {
    const G = await signup();
    const guesser = client();
    let blocked = false;
    for (let i = 0; i < 12; i++) {
      const res = await guesser.post("/login", { email: G.u.email, password: "wrong-" + i });
      if (res.status === 429 || /too many/i.test(res.text)) { blocked = true; break; }
    }
    return { ok: blocked, detail: blocked ? "blocked after repeated failures" : "12 wrong guesses, never slowed down" };
  });
  await check("attack", "search box takes a raw regular expression", async () => {
    const res = await client().get("/search?q=" + encodeURIComponent("("));
    const all = await client().get("/search?q=" + encodeURIComponent(".*"));
    const n = JSON.parse(all.text).length;
    return { ok: res.status === 200 && n === 0, detail: `'(' -> ${res.status}; '.*' matched ${n} products` };
  });
  await check("attack", "page can be framed by another site (clickjacking)", async () => {
    const res = await client().get("/viewproducts");
    const xfo = res.headers.get("x-frame-options"), nosniff = res.headers.get("x-content-type-options");
    return { ok: Boolean(xfo) && nosniff === "nosniff", detail: `X-Frame-Options=${xfo} nosniff=${nosniff}` };
  });
  await check("attack", "GET /user crashes (undefined refreshSession)", async () => {
    const res = await client().get("/user");
    return { ok: res.status !== 500, detail: `status ${res.status}` };
  });

  // ---------- second pass: link actions, live prices, admin ----------
  await check("attack", "a link on another site adds to a shopper's cart", async () => {
    const H = await signup();
    const amp = await product("Desktop Headphone Amplifier");
    const res = await H.c.crossSite(`/add-to-cart/${amp._id}`);
    const cross = ((await cartOf(H.id)) || { products: [] }).products.length;
    await H.c.get(`/add-to-cart/${amp._id}`, { "sec-fetch-site": "same-origin" });
    const same = (await cartOf(H.id)).products.length;
    return { ok: cross === 0 && same === 1, detail: `cross-site ${res.status} -> ${cross} item(s); on the site -> ${same}` };
  });
  await check("attack", "price changed while the item sits in the cart (old price charged)", async () => {
    const I = await signup();
    await addAddress(I);
    const metal = await product("Metal In Ear Earphones"); // 1,799, no offers
    await I.c.get(`/add-to-cart/${metal._id}`);
    await Product.updateOne({ _id: metal._id }, { price: 2499 }); // admin raises the price
    const page = await I.c.get("/cart");
    await I.c.post(`/user/placeOrder/${I.id}`, { selectedAddressIndex: "0", paymentMethod: "COD", paymentOption: "withoutWallet" });
    const o = await Order.findOne({ user: I.id }).sort({ _id: -1 });
    await Product.updateOne({ _id: metal._id }, { price: 1799 });
    const shown = /2,?499/.test(page.text);
    return { ok: shown && o.cart.totalAmount === 2499, detail: `cart shows new price: ${shown}; order total ${o.cart.totalAmount}` };
  });
  const admin = client();
  await check("works", "admin signs in and opens the products page", async () => {
    const login = await admin.post("/adminlogin", { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    const page = await admin.get("/admin/products");
    return { ok: login.status === 302 && page.status === 200 && page.text.includes("Wireless Earbuds Pro"), detail: `login ${login.status}, products ${page.status}` };
  });
  await check("attack", "a link on another site makes the signed-in admin delete a product", async () => {
    const throwaway = await Product.create({ title: "E2E throwaway", category: red.category, price: 100, description: "x", images: ["x.jpg"], stock: 1 });
    const res = await admin.crossSite(`/product/delete/${throwaway._id}`);
    const kept = await Product.exists({ _id: throwaway._id });
    await admin.get(`/product/delete/${throwaway._id}`, { "sec-fetch-site": "same-origin" });
    const goneAfterRealClick = !(await Product.exists({ _id: throwaway._id }));
    return { ok: Boolean(kept) && goneAfterRealClick, detail: `cross-site ${res.status} kept=${Boolean(kept)}; admin's own click deletes=${goneAfterRealClick}` };
  });
  await check("works", "admin's product photo survives a disk wipe (Render restart), and goes with the product", async () => {
    const fs = require("node:fs");
    const form = new FormData();
    for (const [k, v] of Object.entries({ title: "E2E photo product", categoryId: String(red.category), price: "999", offerprice: "0", status: "inactive", description: "x", stock: "3" })) form.append(k, v);
    form.append("images", new Blob([fs.readFileSync(path.join(repo, "uploads", "carousel", "banner-speaker.jpg"))], { type: "image/jpeg" }), "e2e-photo.jpg");
    await admin.post("/product/add", form);
    const p = await Product.findOne({ title: "E2E photo product" });
    const name = p && p.images[0];
    const file = name && path.join(repo, "uploads", "product", name);
    if (file && fs.existsSync(file)) fs.unlinkSync(file); // what a restart does to the disk
    const afterWipe = name ? await client().get(`/uploads/product/${name}`) : { status: 0, headers: new Headers() };
    const refilled = !!file && fs.existsSync(file);
    if (p) await admin.get(`/product/delete/${p._id}`, { "sec-fetch-site": "same-origin" });
    if (file && fs.existsSync(file)) fs.unlinkSync(file);
    const afterDelete = name ? await client().get(`/uploads/product/${name}`) : { status: 0 };
    const ok = !!name && afterWipe.status === 200 && /image\//.test(afterWipe.headers.get("content-type")) && refilled && afterDelete.status === 404;
    return { ok, detail: `photo ${name ? "saved" : "missing"}; after wipe ${afterWipe.status} ${afterWipe.headers.get("content-type")}, disk refilled ${refilled}; after product delete ${afterDelete.status}` };
  });
  await check("attack", "upload a banner image without signing in", async () => {
    const fs = require("node:fs");
    const dir = path.join(repo, "uploads"); // where the admin upload middleware stores files
    const filesIn = () => fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile());
    if (fs.existsSync(path.join(dir, "evil.jpg"))) fs.unlinkSync(path.join(dir, "evil.jpg")); // leftover from an old run
    const before = new Set(filesIn());
    const form = new FormData();
    form.append("heading", "x");
    form.append("images", new Blob([fs.readFileSync(path.join(dir, "carousel", "banner-speaker.jpg"))], { type: "image/jpeg" }), "evil.jpg");
    await client().post("/admin/carousel/add", form);
    const stored = filesIn().filter((f) => !before.has(f));
    const added = stored.length;
    for (const f of stored) fs.unlinkSync(path.join(dir, f)); // clean up if anything was stored
    return { ok: added === 0, detail: `${added} file(s) stored for a signed-out visitor` };
  });
  await check("attack", "admin sets an offer bigger than the price (free product)", async () => {
    let refused = false;
    try { await Product.create({ title: "E2E offer", category: red.category, price: 100, offerprice: 150, description: "x", images: ["x.jpg"], stock: 1 }); }
    catch (e) { refused = /more than the price/.test(e.message); }
    await Product.deleteOne({ title: "E2E offer" });
    return { ok: refused, detail: refused ? "refused" : "saved" };
  });
  await check("works", "price filter and sorts use the price shoppers see (offers applied)", async () => {
    const shown = (html) => [...html.matchAll(/class="card-price">₹([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, "")));
    const ranged = shown((await client().get("/products/sortby/priceRange?sortBy=low-to-high&minPrice=19500&maxPrice=31000")).text);
    const inRange = ranged.length > 0 && ranged.every((p) => p >= 19500 && p <= 31000);
    const ascending = ranged.every((p, i) => i === 0 || ranged[i - 1] <= p);
    const all = shown((await client().get("/viewproducts/sortbyPrice?sortBy=high-to-low")).text);
    const descending = all.length > 5 && all.every((p, i) => i === 0 || all[i - 1] >= p);
    return { ok: inRange && ascending && descending, detail: `range ${ranged.join(",")}; high-to-low ordered=${descending}` };
  });

  // ---------- report ----------
  for (const x of results) {
    const tag = x.kind === "works" ? (x.ok ? "WORKS     " : "BROKEN    ") : (x.ok ? "SAFE      " : "VULNERABLE");
    console.log(`${tag} ${x.name} — ${x.detail}`);
  }
  const passed = results.filter((x) => x.ok).length;
  console.log(`\n${passed}/${results.length} passed`);
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
  process.exit(passed === results.length ? 0 : 1);
})().catch((e) => { console.error("E2E crashed:", e); process.exit(1); });
