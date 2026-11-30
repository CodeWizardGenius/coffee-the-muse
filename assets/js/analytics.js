/* =========================================================
   Coffee The Muse — çerezsiz ölçüm
   - Cloudflare Web Analytics: genel trafik (token girilince)
   - Worker /scan: masa bazlı QR sayaçları
   ========================================================= */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG || {};

  if (config.analyticsToken) {
    const beacon = document.createElement("script");
    beacon.defer = true;
    beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
    beacon.setAttribute("data-cf-beacon", JSON.stringify({ token: config.analyticsToken }));
    document.head.appendChild(beacon);
  }

  if (!config.workerUrl) return;

  const masa = Number(new URLSearchParams(window.location.search).get("masa"));
  if (!Number.isInteger(masa) || masa < 1 || masa > 99) return;

  const url = `${config.workerUrl.replace(/\/$/, "")}/scan`;
  const payload = JSON.stringify({ masa });

  const send = () => {
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      mode: "cors",
      credentials: "omit"
    }).catch(() => {
      /* Ölçüm hatası kullanıcı deneyimini etkilemez. */
    });
  };

  if (document.readyState === "complete") send();
  else window.addEventListener("load", send, { once: true });
})();
