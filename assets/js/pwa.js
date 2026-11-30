/* =========================================================
   Coffee The Muse — service worker kaydı
   ========================================================= */
(() => {
  "use strict";

  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (!("serviceWorker" in navigator) || (location.protocol !== "https:" && !isLocal)) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) => {
      if (window.console) console.warn("[Muse] Service worker kaydı başarısız:", error);
    });
  });
})();
