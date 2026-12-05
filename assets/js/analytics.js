/* =========================================================
   Coffee The Muse — çerezsiz ölçüm
   - Cloudflare Web Analytics: genel trafik (token girilince)
   - Worker /scan: masa bazlı QR sayaçları
   - Worker /event: arama, WhatsApp, yol tarifi, yorum, sadakat
   ========================================================= */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG || {};
  const worker = String(config.workerUrl || "").replace(/\/$/, "");
  const masa = Number(new URLSearchParams(window.location.search).get("masa"));
  const validMasa = Number.isInteger(masa) && masa >= 1 && masa <= 99 ? masa : null;

  if (config.analyticsToken) {
    const beacon = document.createElement("script");
    beacon.defer = true;
    beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
    beacon.setAttribute("data-cf-beacon", JSON.stringify({ token: config.analyticsToken }));
    document.head.appendChild(beacon);
  }

  const post = (path, payload) => {
    if (!worker) return Promise.resolve();
    return fetch(`${worker}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
      mode: "cors",
      credentials: "omit"
    }).catch(() => {
      /* Ölçüm hatası kullanıcı deneyimini etkilemez. */
    });
  };

  // Not: Bu liste worker/src/index.js'teki /event izin listesiyle aynı kalmalı.
  // Olay adları yalnızca küçük harf ve alt çizgi içerir (durable.js regex'i).
  const ALLOWED_EVENTS = new Set([
    "search",
    "whatsapp",
    "call",
    "directions",
    "review",
    "menu_hero",
    "menu_nav",
    "menu_chip",
    "menu_card",
    "menu_quickbar",
    "menu_section",
    "loyalty_register"
  ]);

  const track = (event, details = {}) => {
    if (!ALLOWED_EVENTS.has(event)) return;
    const payload = { event, ...details };
    if (validMasa) payload.masa = validMasa;
    post("/event", payload);
  };

  window.MuseTrack = track;

  if (validMasa) {
    const sendScan = () => post("/scan", { masa: validMasa });
    if (document.readyState === "complete") sendScan();
    else window.addEventListener("load", sendScan, { once: true });
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest(
      "[data-site-whatsapp], [data-site-whatsapp-feedback], [data-site-phone], [data-site-maps], [data-site-review]"
    );

    if (link) {
      if (link.matches("[data-site-whatsapp], [data-site-whatsapp-feedback]")) track("whatsapp");
      else if (link.matches("[data-site-phone]")) track("call");
      else if (link.matches("[data-site-maps]")) track("directions");
      else if (link.matches("[data-site-review]")) track("review");
    }

    // Menü gibi özel olarak işaretlenmiş butonlar (data-track="menu_*").
    const tracked = event.target.closest("[data-track]");
    if (tracked) {
      const name = tracked.getAttribute("data-track");
      if (name) track(name);
    }
  });
})();
