// YouTube reklam engelleme ve video biçimi. Yalnızca YouTube sayfasında çalışır ve sayfaya hiçbir köprü açmaz.
// YouTube sayfa yapısını değiştirirse bozulabilir; bakılacak ilk yer burasıdır.
const { webFrame } = require("electron");

/* Sayfanın kendi dünyasında, YouTube'un betiklerinden önce çalışır. */
function cleanPlayer() {
  // Oynatıcı, reklamları bu alanlardan okur
  const AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const clean = (data) => {
    if (!data || typeof data !== "object") return data;
    for (const part of Array.isArray(data) ? data : [data]) {
      for (const r of [part, part?.playerResponse]) if (r && typeof r === "object") for (const k of AD_KEYS) if (k in r) delete r[k];
    }
    return data;
  };

  // İlk açılan video: sayfanın içine yazılı gelir
  let initial;
  Object.defineProperty(window, "ytInitialPlayerResponse", { configurable: true, enumerable: true, get: () => initial, set: (v) => { initial = clean(v); } });
  // Sonraki videolar: sayfa yenilenmeden istenir
  const parse = JSON.parse;
  JSON.parse = function (...args) { return clean(parse.apply(this, args)); };
  const json = Response.prototype.json;
  Response.prototype.json = function () { return json.call(this).then(clean); };

  // YouTube yeni tarayıcıya AV1/VP9 gönderir; eski bilgisayarlar bunları işlemciyle çözmek zorunda kalır.
  // H.264 hemen hepsinde donanımla çözülür (en çok 1080p).
  const heavy = /av01|vp0?9/i;
  const supported = MediaSource.isTypeSupported;
  MediaSource.isTypeSupported = function (type) { return !heavy.test(type) && supported.call(this, type); };
  const canPlay = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (type) { return heavy.test(type) ? "" : canPlay.call(this, type); };

  // Yine de bir reklam başlarsa atla
  setInterval(() => {
    const player = document.querySelector(".html5-video-player.ad-showing");
    if (!player) return;
    const video = player.querySelector("video");
    if (video && isFinite(video.duration) && video.currentTime < video.duration - 0.1) video.currentTime = video.duration;
    player.querySelector(".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button")?.click();
  }, 250);
}

// Ana sayfa, arama ve video yanındaki reklam kutuları
const AD_BOXES = `
  ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-companion-slot-renderer, ytd-action-companion-ad-renderer,
  ytd-display-ad-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, ytd-banner-promo-renderer,
  ytd-statement-banner-renderer, ytd-player-legacy-desktop-watch-ads-renderer, ytd-merch-shelf-renderer,
  ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"],
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer), ytd-rich-section-renderer:has(ytd-statement-banner-renderer),
  ytd-reel-video-renderer:has(ytd-ad-slot-renderer), #masthead-ad, #player-ads, .ytp-ad-overlay-container, .ytp-ad-module
  { display: none !important; }`;

if (/(^|\.)youtube\.com$/.test(location.hostname)) {
  webFrame.executeJavaScript(`(${cleanPlayer})()`);
  webFrame.insertCSS(AD_BOXES);
}
