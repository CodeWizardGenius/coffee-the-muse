// Uygulama içindeki YouTube (src/components/YouTube.tsx > <webview>). Yönetim arayüzünden yalıtılmıştır: kendi oturumu vardır,
// Node'a ve window.muse köprüsüne erişemez, yalnızca YouTube ile Google giriş sayfalarına gidebilir.
const { session, shell } = require("electron");
const path = require("path");

const PARTITION = "persist:youtube"; // YouTube.tsx ile aynı

// Reklam ve reklam ölçüm sunucuları. YouTube'un kendi adresleri engellenmez; videoya eklenen reklamlar youtube-preload.cjs'te ayıklanır.
const AD_URLS = ["*://*.doubleclick.net/*", "*://*.googlesyndication.com/*", "*://*.googleadservices.com/*", "*://*.google.com/pagead/*", "*://*.google.com.tr/pagead/*"];

const parse = (url) => { try { return new URL(url); } catch { return null; } };

function allowed(url) {
  const u = parse(url);
  if (u?.protocol !== "https:") return false;
  return /^(.+\.)?youtube\.com$/.test(u.hostname) || u.hostname === "youtu.be" || u.hostname === "gds.google.com" ||
    /^(accounts|consent)\.google(\.[a-z]{2,3}){1,2}$/.test(u.hostname);
}
const openOutside = (url) => { if (/^https?:$/.test(parse(url)?.protocol)) shell.openExternal(url); };

let guest = null;

/** Uygulama hazır olunca bir kez. */
function setup() {
  const ses = session.fromPartition(PARTITION);
  // YouTube'a uygulama adı ve Electron sürümü gönderilmez
  ses.setUserAgent(ses.getUserAgent().replace(/ Electron\/\S+/, "").replace(/(like Gecko\)).*?(?= Chrome\/)/, "$1"), "tr-TR,tr,en-US,en");
  const permitted = (p) => p === "fullscreen" || p === "clipboard-sanitized-write";
  ses.setPermissionRequestHandler((_wc, p, done) => done(permitted(p)));
  ses.setPermissionCheckHandler((_wc, p) => permitted(p));
  ses.on("will-download", (e) => e.preventDefault());
  ses.webRequest.onBeforeRequest({ urls: AD_URLS }, (_d, done) => done({ cancel: true }));
}

/** Pencereye yalnızca YouTube gömülebilir; güvenlik ayarlarını sayfa değil burası belirler. */
function guard(win) {
  win.webContents.on("will-attach-webview", (e, prefs, params) => {
    if (params.partition !== PARTITION || !allowed(params.src)) { e.preventDefault(); return; }
    Object.assign(prefs, {
      preload: path.join(__dirname, "youtube-preload.cjs"), contextIsolation: true, sandbox: true, webSecurity: true,
      nodeIntegration: false, nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false, webviewTag: false,
      backgroundThrottling: false // başka sayfadayken ve tepside çalmaya devam etsin
    });
  });
  win.webContents.on("did-attach-webview", (_e, wc) => {
    guest = wc;
    wc.once("destroyed", () => { if (guest === wc) guest = null; });
    wc.setWindowOpenHandler(({ url }) => {
      // youtube.com/redirect: video açıklamalarındaki dış bağlantılar
      if (!allowed(url) || parse(url).pathname === "/redirect") openOutside(url);
      // Hemen yüklenirse, o sırada iptal olan bir gezinme Electron 22'yi çökertebiliyor
      else setImmediate(() => { if (!wc.isDestroyed()) wc.loadURL(url).catch(() => {}); });
      return { action: "deny" };
    });
    const stay = (e, url) => { if (!allowed(url)) { e.preventDefault(); openOutside(url); } };
    wc.on("will-navigate", stay);
    wc.on("will-redirect", (e, url, _inPlace, isMainFrame) => { if (isMainFrame) stay(e, url); });
  });
}

/** Sesli bir şey çalıyorsa (yükleniyor olsa da) kaldığı yerden açacak adres, çalmıyorsa null. */
async function playing() {
  if (!guest || guest.isDestroyed()) return null;
  const read = guest.executeJavaScript(`(() => {
    const v = [...document.querySelectorAll("video")].find((v) => !v.paused && !v.ended && !v.muted && v.currentSrc);
    if (!v) return null;
    const u = new URL(location.pathname === "/watch" ? location.href : document.querySelector("#movie_player")?.getVideoUrl?.() || location.href);
    if (u.pathname === "/watch" && isFinite(v.duration)) u.searchParams.set("t", Math.floor(v.currentTime) + "s"); else u.searchParams.delete("t");
    return u.href;
  })()`).catch(() => null);
  // Sayfa donduysa cevap hiç gelmez; güncellemeyi sonsuza kadar bekletmesin
  const url = await Promise.race([read, new Promise((r) => setTimeout(r, 3000, null))]);
  return typeof url === "string" && allowed(url) ? url : null;
}

module.exports = { setup, guard, playing, allowed };
