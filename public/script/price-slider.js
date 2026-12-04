// Price-range filter in the sidebar (products page and product page share it).
// Whole rupees in ₹500 steps, marks every ₹10k, and it starts at the range the shopper last
// searched (data-min / data-max from the results page). The top of the range means
// "₹50,000 and up", so a pricier product added later is never filtered out.
(function () {
  var el = document.getElementById("slider");
  if (!el || typeof noUiSlider === "undefined") return;
  var TOP = 50000;
  var STEP = 500;
  var minInput = document.getElementById("minPriceInput");
  var maxInput = document.getElementById("maxPriceInput");
  var label = document.getElementById("priceRangeLabel");
  var clamp = function (v, fallback) {
    var n = Math.round(Number(v));
    return isFinite(n) && v !== "" && v != null ? Math.min(Math.max(n, 0), TOP) : fallback;
  };
  var rupees = function (v) { return "₹" + Math.round(v).toLocaleString("en-IN"); };

  var start = [clamp(el.dataset.min, 0), clamp(el.dataset.max, TOP)];
  if (start[0] > start[1]) start = [0, TOP];

  var slider = noUiSlider.create(el, {
    start: start,
    connect: true,
    step: STEP,
    range: { min: 0, max: TOP },
    format: { to: function (v) { return Math.round(v); }, from: Number },
    pips: {
      mode: "values",
      values: [0, 10000, 20000, 30000, 40000, 50000],
      density: 5,
      format: { to: function (v) { return v === 0 ? "0" : v / 1000 + "k" + (v === TOP ? "+" : ""); }, from: Number },
    },
  });

  slider.on("update", function (values) {
    var lo = Number(values[0]);
    var hi = Number(values[1]);
    minInput.value = lo;
    maxInput.value = hi >= TOP ? "" : hi; // empty = no upper limit
    label.textContent = "Price: " + rupees(lo) + " – " + (hi >= TOP ? rupees(TOP) + "+" : rupees(hi));
  });
})();
