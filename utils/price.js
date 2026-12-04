// The one price rule, shared by product cards, the product page, the cart and Buy Now:
// the category's % offer (while that category is active), then the product's flat offer
// (while the product offer is active). Whole rupees, never below zero.
function finalPrice(product, category = product.category) {
  let price = product.price;
  if (category && category.status === "active" && category.offerpercentage > 0) {
    price -= (product.price * category.offerpercentage) / 100;
  }
  if (product.status === "active" && product.offerprice > 0) price -= product.offerprice;
  return Math.max(0, Math.round(price));
}

module.exports = { finalPrice };
