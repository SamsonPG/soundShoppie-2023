// Site dialogs: SweetAlert2 popups instead of the browser's alert / confirm / prompt boxes.
// Each helper returns a promise; if the SweetAlert2 script failed to load, it falls back to
// the browser box so validation and "are you sure?" checks never silently disappear.
(function () {
  const look = { confirmButtonColor: "#c9bc43", cancelButtonColor: "#6c757d", reverseButtons: true };

  /** A message with an OK button. icon: "success" | "error" | "warning" | "info" (optional). */
  window.showAlert = (text, icon) =>
    window.Swal ? Swal.fire({ ...look, text: String(text), icon }) : Promise.resolve(alert(text));

  /** Resolves true when the person presses Yes. */
  window.askConfirm = (text) =>
    window.Swal
      ? Swal.fire({ ...look, text, icon: "warning", showCancelButton: true, confirmButtonText: "Yes", cancelButtonText: "No" })
          .then((r) => r.isConfirmed)
      : Promise.resolve(confirm(text));

  /** Resolves to the typed text, or null when cancelled. */
  window.askText = (title) =>
    window.Swal
      ? Swal.fire({
          ...look, title, input: "text", showCancelButton: true,
          inputValidator: (v) => (!v.trim() ? "Please type something" : undefined),
        }).then((r) => (r.isConfirmed ? r.value.trim() : null))
      : Promise.resolve(prompt(title));

  // <a href="/x/delete/1" data-confirm="Delete this?"> asks first, then follows the link.
  document.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-confirm]");
    if (!link) return;
    e.preventDefault();
    askConfirm(link.dataset.confirm).then((ok) => {
      if (ok) location.href = link.href;
    });
  });
})();
