const test = require("node:test");
const assert = require("node:assert");
const { finalPrice } = require("../utils/price");

const cat = (status, offerpercentage) => ({ status, offerpercentage });

test("category % offer applies only while the category is active", () => {
  assert.strictEqual(finalPrice({ price: 1000, status: "active", offerprice: 0 }, cat("active", 10)), 900);
  assert.strictEqual(finalPrice({ price: 1000, status: "active", offerprice: 0 }, cat("inactive", 10)), 1000);
});

test("product flat offer applies only while the product offer is active", () => {
  assert.strictEqual(finalPrice({ price: 1000, status: "active", offerprice: 150 }, cat("active", 0)), 850);
  assert.strictEqual(finalPrice({ price: 1000, status: "inactive", offerprice: 150 }, cat("active", 0)), 1000);
});

test("both offers stack: % of the list price, then the flat amount", () => {
  assert.strictEqual(finalPrice({ price: 1000, status: "active", offerprice: 100 }, cat("active", 10)), 800);
});

test("rounds to whole rupees and never goes below zero", () => {
  assert.strictEqual(finalPrice({ price: 24999, status: "active", offerprice: 0 }, cat("active", 10)), 22499);
  assert.strictEqual(finalPrice({ price: 100, status: "active", offerprice: 500 }, cat("active", 0)), 0);
});

test("reads a populated product.category when no category is passed", () => {
  assert.strictEqual(finalPrice({ price: 2000, status: "inactive", offerprice: 0, category: cat("active", 5) }), 1900);
  assert.strictEqual(finalPrice({ price: 2000, status: "inactive", offerprice: 0, category: "6b11be84705be0ed28c2fdbb" }), 2000);
});
