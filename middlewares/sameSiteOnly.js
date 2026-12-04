/*
  Guards actions that are plain links (GET), like /add-to-cart/:id or /product/delete/:id.
  SameSite=Lax cookies still go along when someone follows a link from another site, so a
  booby-trapped link could change a shopper's cart or make a signed-in admin delete data.
  Browsers say where a request came from (Sec-Fetch-Site); one started on another site is
  refused. Browsers that don't send the header are let through (SameSite=Lax still applies).
*/
module.exports = function sameSiteOnly(req, res, next) {
  if (req.get("sec-fetch-site") === "cross-site") {
    return res.status(403).render("error", { error: "Please use the button on the site.", request: req, title: "Not allowed" });
  }
  next();
};
