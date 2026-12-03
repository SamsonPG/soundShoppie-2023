const Order = require("../models/order");

/*
  Ownership checks. Handlers below take a user id or order id from the URL (and checkout
  takes userId from the form) and used to trust it, so any signed-in shopper could read or
  change another shopper's profile, password, addresses and orders.
*/
const forbid = (req, res) =>
  res.status(403).render("error", { error: "Not allowed", request: req, title: "Not allowed" });
// The :id / :Id in the URL must be the signed-in user; a userId in the body is replaced by it.
const ownAccount = (req, res, next) => {
  const me = String(req.session.user._id);
  const claimed = req.params.id ?? req.params.Id;
  if (claimed !== undefined && String(claimed) !== me) return forbid(req, res);
  if (req.body && typeof req.body === "object") req.body.userId = me;
  next();
};
// The order in the URL must belong to the signed-in user.
const ownOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id ?? req.params.orderId).select("user");
    if (!order || String(order.user) !== String(req.session.user._id)) return forbid(req, res);
    next();
  } catch (error) {
    forbid(req, res);
  }
};

module.exports = { ownAccount, ownOrder, forbid };
