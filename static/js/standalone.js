// When launched from the home screen (full-screen app mode) there is no
// browser back button, so file downloads/previews (Excel, PDF, attachments)
// would trap the user. Open those in a separate viewer instead.
(function () {
  const standalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  if (!standalone) return;
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    if (!href || !href.startsWith("/api/")) return;
    e.preventDefault();
    window.open(a.href, "_blank");
  }, true);
})();
