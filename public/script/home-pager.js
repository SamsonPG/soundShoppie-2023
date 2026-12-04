// Home page product pages: swap only the product grid and the pager instead of reloading,
// so the page doesn't jump back to the top. Without JS the links still work as normal pages.
(function () {
  if (!document.getElementById("home-pager") || !window.fetch || !window.DOMParser) return;

  async function show(url, push) {
    const grid = document.getElementById("home-products");
    grid.setAttribute("aria-busy", "true");
    try {
      const res = await fetch(url, { credentials: "same-origin" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const nextGrid = doc.getElementById("home-products");
      const nextPager = doc.getElementById("home-pager");
      if (!nextGrid || !nextPager) throw new Error("unexpected page");
      grid.replaceWith(nextGrid);
      document.getElementById("home-pager").replaceWith(nextPager);
      if (push) history.pushState({ homePager: true }, "", url);
      // Show the new page from its "Our Products" heading, just below the fixed top bar.
      const heading = document.getElementById("home-products-heading") || nextGrid;
      const bar = document.querySelector(".navbar.fixed-top");
      const barBottom = bar ? bar.getBoundingClientRect().bottom : 0;
      window.scrollBy({ top: heading.getBoundingClientRect().top - barBottom - 8, behavior: "smooth" });
    } catch (e) {
      location.href = url; // anything unexpected: a normal page load
    }
  }

  document.addEventListener("click", (e) => {
    const link = e.target.closest("#home-pager a.page-link");
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!link.closest(".disabled, .active")) show(link.href, true);
  });
  // Back/forward: show the products for whatever page the address bar now says.
  window.addEventListener("popstate", () => show(location.href, false));
})();
