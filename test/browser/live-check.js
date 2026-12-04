// Read-only check of the LIVE shop's public pages (no sign-in): npm run check:live
// Uses the Edge (or Chrome) already installed: PW_CHANNEL=msedge (default) | chrome.
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");
process.chdir(ROOT); // upload folders are relative to the repo, as on Render
const { chromium } = require("playwright-core");
const launch = () => chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
const B = "https://soundshoppie.onrender.com";
const out = [];
const ok = (name, pass, detail) => out.push(`${pass ? "OK  " : "FAIL"} ${name} — ${detail}`);
(async () => {
  const b = await launch();
  for (const w of [390, 1366]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 850 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const imgsOk = () => p.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
      await new Promise((r) => setTimeout(r, 1200));
      const imgs = [...document.querySelectorAll(".product-card img, #main_product_image")];
      return { total: imgs.length, broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).length };
    });
    const overflow = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

    // home + paging
    const home = await p.goto(B + "/", { waitUntil: "networkidle", timeout: 120000 });
    const hi = await imgsOk();
    ok(`${w} home`, home.status() === 200 && hi.broken === 0 && (await overflow()) === 0, `status ${home.status()}, ${hi.total} images, ${hi.broken} broken`);
    const t1 = await p.textContent("#home-products .card-title");
    await p.locator("#home-pager a.page-link", { hasText: "2" }).click();
    await p.waitForFunction((t) => document.querySelector("#home-products .card-title").textContent !== t, t1, { timeout: 60000 });
    await p.waitForTimeout(1200);
    const pg = await p.evaluate(() => ({ top: Math.round(document.getElementById("home-products-heading").getBoundingClientRect().top), bar: Math.round(document.querySelector(".navbar.fixed-top").getBoundingClientRect().bottom), q: location.search }));
    ok(`${w} home paging`, pg.q === "?page=2" && pg.top >= pg.bar - 2 && pg.top < pg.bar + 40, `?page=2, heading at ${pg.top}px under bar ${pg.bar}px`);

    // products + slider
    await p.goto(B + "/viewproducts", { waitUntil: "networkidle", timeout: 120000 });
    const pi = await imgsOk();
    const sl = await p.evaluate(() => ({ cards: document.querySelectorAll(".product-card").length, marks: [...document.querySelectorAll("#slider .noUi-value")].map((e) => e.textContent).join(" "), label: document.getElementById("priceRangeLabel").textContent }));
    ok(`${w} products page`, sl.cards === 25 && pi.broken === 0 && (await overflow()) === 0, `${sl.cards} products, ${pi.broken} broken images`);
    ok(`${w} price slider`, sl.marks === "0 10k 20k 30k 40k 50k+" && sl.label.includes("₹0"), `marks "${sl.marks}", label "${sl.label}"`);

    // range results keep the range, prices in range
    await p.goto(B + "/products/sortby/priceRange?sortBy=low-to-high&minPrice=19500&maxPrice=31000", { waitUntil: "networkidle", timeout: 120000 });
    const rr = await p.evaluate(() => ({
      prices: [...document.querySelectorAll(".card-price")].map((e) => Number((e.textContent.match(/₹([\d,]+)/) || [])[1]?.replace(/,/g, ""))).filter(Boolean),
      handles: document.getElementById("slider").noUiSlider.get(),
      heading: [...document.querySelectorAll("h2")].map((h) => h.innerText.replace(/\s+/g, " ")).find((t) => t.includes("Sorted")) || "",
    }));
    ok(`${w} price range results`, rr.prices.length > 0 && rr.prices.every((x) => x >= 19500 && x <= 31000) && rr.handles.join() === "19500,31000", `prices ${rr.prices.join(",")}; slider ${rr.handles.join("-")}; "${rr.heading.trim()}"`);

    // product page: gallery + marquee
    const id = await p.evaluate(() => document.querySelector('a[href^="/productDetails/"]').getAttribute("href"));
    await p.goto(B + id, { waitUntil: "networkidle", timeout: 120000 });
    await p.mouse.move(1, 1);
    const x = () => p.$eval(".scroll-content", (el) => new DOMMatrix(getComputedStyle(el).transform).m41);
    const x1 = await x(); await p.waitForTimeout(1500); const x2 = await x();
    const g = await p.evaluate(() => ({ thumbs: document.querySelectorAll(".thumb-btn").length, sets: document.querySelectorAll(".marquee-set").length }));
    ok(`${w} product page`, g.thumbs >= 1 && g.sets === 2 && x2 < x1, `${g.thumbs} thumbnail(s), strip moving ${Math.round(x1 - x2)}px/1.5s`);

    // login page footer at the bottom
    await p.goto(B + "/login.", { waitUntil: "networkidle", timeout: 120000 });
    const f = await p.evaluate(() => ({ bottom: Math.round(document.querySelector(".site-footer").getBoundingClientRect().bottom), vh: innerHeight, docH: document.documentElement.scrollHeight }));
    ok(`${w} footer on short page`, f.docH > f.vh || f.bottom === f.vh, `footer bottom ${f.bottom} / window ${f.vh}`);
    ok(`${w} no script errors`, errors.length === 0, errors.slice(0, 2).join(" | ") || "none");
    await ctx.close();
  }
  await b.close();
  // HTTP-level checks
  const head = await fetch(B + "/viewproducts");
  ok("security headers", head.headers.get("x-frame-options") === "SAMEORIGIN" && head.headers.get("x-content-type-options") === "nosniff", `${head.headers.get("x-frame-options")}, ${head.headers.get("x-content-type-options")}`);
  const search = await (await fetch(B + "/search?q=speaker")).json();
  ok("search", Array.isArray(search) && search.length > 0, `${search.length} results for "speaker"`);
  for (const path of ["/cart", "/wishlist", "/admin/orders"]) {
    const r = await fetch(B + path, { redirect: "manual" });
    ok(`${path} needs sign-in`, r.status === 302 || (r.status === 200 && /login/i.test(await r.text())), `status ${r.status}`);
  }
  const hz = await (await fetch(B + "/healthz")).json();
  ok("health check", hz.ok === true, JSON.stringify(hz));
  console.log(out.join("\n"));
  console.log(`\n${out.filter((l) => l.startsWith("OK")).length}/${out.length} OK`);
  process.exit(out.some((l) => l.startsWith("FAIL")) ? 1 : 0);
})().catch((e) => { console.error("CHECK CRASHED:", e.message); process.exit(1); });
