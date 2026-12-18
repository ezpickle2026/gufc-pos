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

// Practice (DEMO_MODE) system: a banner on the customer order form and
// portal too, so nobody mistakes it for the real thing. The main app shows
// its own banner (app.js).
(function () {
  if (document.getElementById("appShell")) return;
  fetch("/api/demo-info").then(r => r.json()).then(info => {
    if (!info.demo) return;
    const bar = document.createElement("div");
    bar.textContent = "\u{1F9EA} DEMO / PRACTICE SYSTEM — pang-practice lang ito. Hindi ito ang totoong order form / portal.";
    bar.style.cssText = "position:sticky;top:0;z-index:9999;background:#fff3cd;color:#6b4e00;border-bottom:1px solid #f0d27a;padding:7px 14px;font:13px/1.4 Arial,sans-serif;text-align:center";
    document.body.prepend(bar);
    document.title = "[DEMO] " + document.title;
  }).catch(() => {});
})();
