/* =========================================================
   Coffee The Muse — service worker
   HTML sayfaları + data/*.json: network-first (çevrimdışıysa önbellek)
   CSS/JS/görseller: cache-first (arka planda güncelleme)
   Tüm yollar göreli: /coffee-the-muse/ alt dizininde de çalışır.
   ========================================================= */
"use strict";

const VERSION = "muse-v48";
const CORE_CACHE = `${VERSION}-core`;
const DATA_CACHE = `${VERSION}-data`;
const IMAGE_CACHE = `${VERSION}-img`;

// masa.html bu üç dosyayı "?v=" ile ister: sayfa ağdan, stil önbellekten geldiği için eski stil yeni
// sayfayla karışmasın. masa.html'in yapısı değişince sayıyı iki yerde birlikte artır.
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./menu.html",
  "./masa.html",
  "./loyalty.html",
  "./panel.html",
  "./offline.html",
  "./manifest.webmanifest",
  "./panel.webmanifest",
  "./llms.txt",
  "./robots.txt",
  "./sitemap.xml",
  "./assets/css/style.css",
  "./assets/css/style.css?v=48",
  "./assets/css/menu.css",
  "./assets/css/masa.css?v=48",
  "./assets/css/loyalty.css",
  "./assets/css/panel.css",
  "./assets/js/config.js",
  "./assets/js/content.js",
  "./assets/js/site-data.js",
  "./assets/js/menu-data.js",
  "./assets/js/menu-page.js",
  "./assets/js/masa.js?v=48",
  "./assets/js/loyalty.js",
  "./assets/js/panel.js",
  "./assets/js/analytics.js",
  "./assets/js/pwa.js",
  "./assets/js/main.js",
  "./assets/js/gsap.min.js",
  "./assets/js/ScrollTrigger.min.js",
  "./assets/js/lenis.min.js",
  "./assets/js/vendor/qrcode.min.js",
  "./assets/img/logo.webp",
  "./assets/img/logo-mark.webp",
  "./assets/icons/apple-touch-icon.png",
  "./assets/favicon.svg",
  "./assets/icons/favicon-32.png",
  "./assets/icons/favicon-96.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/maskable-512.png",
  "./assets/img/hero-poster.webp",
  "./assets/img/800/menu-espresso.webp",
  "./assets/img/800/menu-flatwhite.webp",
  "./assets/img/800/menu-iced.webp",
  "./assets/img/800/menu-filter.webp",
  "./assets/img/800/menu-cheesecake.webp",
  "./assets/img/800/menu-croissant.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CORE_CACHE)
      // cache: "reload" → tarayıcının HTTP önbelleğindeki eski kopyalar yeni sürüme taşınmaz.
      .then((cache) => cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("muse-") && !key.startsWith(VERSION))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

// Yalnızca 200 OK yanıtları önbelleğe yazılabilir. 206 Partial Content
// (video/range istekleri) ve opak yanıtlar Cache API tarafından reddedilir.
const cacheable = (response) =>
  Boolean(response) && response.status === 200 && !response.headers.has("Content-Range");

const cacheFirst = async (request, cacheName) => {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    fetch(request)
      .then((response) => (cacheable(response) ? cache.put(request, response.clone()) : undefined))
      .catch(() => {});
    return cached;
  }

  const response = await fetch(request);
  if (cacheable(response)) {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      /* önbelleğe yazılamazsa yanıtı yine de döndür */
    }
  }
  return response;
};

const networkFirstData = async (request) => {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (cacheable(response)) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
};

// Sayfalar: önce ağ. Yavaş bağlantıda kullanıcıyı bekletmemek için
// NAV_TIMEOUT sonunda önbellekteki kopya gösterilir; ağ yanıtı yine önbelleğe yazılır.
const NAV_TIMEOUT = 3500;

const networkFirstPage = async (event) => {
  const request = event.request;
  const cache = await caches.open(CORE_CACHE);
  const network = fetch(request, { cache: "no-store" }).then(async (response) => {
    if (cacheable(response)) await cache.put(request, response.clone());
    return response;
  });
  // Zaman aşımıyla önbellekten yanıt verilse de ağ isteği tamamlanıp önbelleği tazelesin.
  event.waitUntil(network.catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, NAV_TIMEOUT));
  const fromCache = () => cache.match(request, { ignoreSearch: true });

  try {
    const first = await Promise.race([network, timeout.then(fromCache)]);
    if (first) return first;
    return await network;
  } catch (error) {
    return (await fromCache()) || (await cache.match("./offline.html")) || Response.error();
  }
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/worker/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(event));
    return;
  }

  if (url.pathname.endsWith(".json") && url.pathname.includes("/data/")) {
    event.respondWith(networkFirstData(request));
    return;
  }

  // Video ve Range (206) istekleri doğrudan ağa gitsin, önbelleğe alınmasın.
  if (request.headers.has("range") || url.pathname.endsWith(".mp4")) return;

  if (/\.(?:css|js|webp|png|jpe?g|svg|woff2?)$/i.test(url.pathname)) {
    const cacheName = /\.(?:webp|png|jpe?g|svg)$/i.test(url.pathname) ? IMAGE_CACHE : CORE_CACHE;
    event.respondWith(cacheFirst(request, cacheName));
  }
});
