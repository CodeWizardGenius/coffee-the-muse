// Uygulama içindeki YouTube (src/components/YouTube.tsx > <webview>). Yönetim arayüzünden yalıtılmıştır: kendi oturumu vardır,
// Node'a ve window.muse köprüsüne erişemez, yalnızca YouTube ile Google giriş sayfalarına gidebilir.
const { app, dialog, net, session, shell } = require("electron");
const fs = require("fs");
const os = require("os");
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
  // Tarayıcı kimliğine dokunulmaz, yalnızca dil eklenir: uygulama adı gizlenince YouTube, Windows 7'de videoyu yaklaşık 45 saniyede bir kesiyordu.
  ses.setUserAgent(ses.getUserAgent(), "tr-TR,tr,en-US,en");
  const permitted = (p) => p === "fullscreen" || p === "clipboard-sanitized-write";
  ses.setPermissionRequestHandler((_wc, p, done) => done(permitted(p)));
  ses.setPermissionCheckHandler((_wc, p) => permitted(p));
  ses.on("will-download", (e) => e.preventDefault());
  ses.webRequest.onBeforeRequest({ urls: AD_URLS }, (_d, done) => done({ cancel: true }));
  // Hata kaydı için: YouTube'un tarayıcı doğrulaması yanıt aldı mı, bilgisayarın saati doğru mu?
  const CHECK_URLS = { urls: ["*://www.google.com/js/*", "*://*.youtube.com/youtubei/v1/att/*"] };
  const note = (text) => { checks = [...checks, text].slice(-6); };
  ses.webRequest.onCompleted(CHECK_URLS, (d) => {
    const date = !d.fromCache && Date.parse(Object.entries(d.responseHeaders ?? {}).find(([k]) => k.toLowerCase() === "date")?.[1]?.[0]);
    note(`${parse(d.url).pathname.slice(0, 20)} ${d.statusCode}${date ? ` (saat farkı ${Math.round((Date.now() - date) / 1000)} sn)` : ""}`);
  });
  ses.webRequest.onErrorOccurred(CHECK_URLS, (d) => note(`${parse(d.url).pathname.slice(0, 20)} ${d.error}`));
  setInterval(watch, 5000);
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
    guest = wc; last = null; since = 0; tries = 0; checks = []; cancelRetry();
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

/** Oynatıcının durumu. url: sesli bir şey çalıyorsa (yükleniyor olsa da) kaldığı yerden açacak adres.
    broken: YouTube'un geçici oynatıcı hatası; silinmiş ya da engellenmiş videolarda status "OK" olmaz. */
async function read() {
  if (!guest || guest.isDestroyed()) return null;
  const state = guest.executeJavaScript(`(() => {
    const player = document.querySelector("#movie_player");
    const box = [...document.querySelectorAll(".ytp-error")].find((e) => e.offsetHeight > 0);
    const v = [...document.querySelectorAll("video")].find((v) => !v.paused && !v.ended && !v.muted && v.currentSrc);
    let url = null, info = "";
    if (v) {
      const u = new URL(location.pathname === "/watch" ? location.href : player?.getVideoUrl?.() || location.href);
      if (u.pathname === "/watch" && isFinite(v.duration)) u.searchParams.set("t", Math.floor(v.currentTime) + "s"); else u.searchParams.delete("t");
      url = u.href;
    }
    if (box) try { const n = player.getStatsForNerds(); info = [n.codecs, n.resolution, n.debug_info].join(" | "); } catch {}
    return { url, error: box ? box.innerText.trim() : "", info, page: location.href,
      broken: !!box && location.pathname === "/watch" && player?.getPlayerResponse?.()?.playabilityStatus?.status === "OK" };
  })()`).catch(() => null);
  // Sayfa donduysa cevap hiç gelmez; bekleyen işler (güncelleme) sonsuza kadar durmasın
  const s = await Promise.race([state, new Promise((r) => setTimeout(r, 3000, null))]);
  if (s?.url && !allowed(s.url)) s.url = null;
  return s;
}

/* YouTube bazen çalan videoyu "Bir hata oluştu. Yenileyin…" diyerek keser (tarayıcı doğrulaması tamamlanmazsa yaklaşık 45 saniye sonra).
   Video kaldığı yerden yeniden açılır; düzelmiyorsa ısrar edilmez. */
const RETRY_DELAYS = [0, 30 * 1000, 2 * 60 * 1000];
const HEALTHY_AFTER = 5 * 60 * 1000; // bu kadar sorunsuz çalınca deneme hakkı yenilenir
let last = null, since = 0, tries = 0, pending = null, watching = false;
let checks = []; // YouTube doğrulama isteklerinin sonuçları, hata kaydı için

const videoId = (url) => parse(url)?.searchParams.get("v");
const cancelRetry = () => { clearTimeout(pending); pending = null; };

async function watch() {
  if (watching) return;
  watching = true;
  try {
    const s = await read();
    if (!s) return;
    if (pending && videoId(s.page) !== videoId(last)) cancelRetry(); // kullanıcı başka videoya geçti
    if (s.url) {
      if (videoId(s.url) !== videoId(last)) tries = 0;
      since ||= Date.now();
      if (Date.now() - since > HEALTHY_AFTER) tries = 0;
      last = s.url;
      return;
    }
    const played = since ? Math.round((Date.now() - since) / 1000) : 0;
    if (!s.error) { if (!pending) since = 0; return; }
    if (pending || !since) return; // çalarken kesilmediyse karışma
    since = 0;
    const retry = s.broken && videoId(s.page) === videoId(last) && tries < RETRY_DELAYS.length && net.isOnline();
    log(s, played, retry);
    if (!retry) return;
    const wc = guest;
    pending = setTimeout(() => {
      pending = null;
      if (wc !== guest || wc.isDestroyed()) return;
      checks = [];
      wc.loadURL(last).catch(() => {});
    }, RETRY_DELAYS[tries++]);
  } finally { watching = false; }
}

/** Kaldığı yerden açacak adres; hatadan sonra yeniden açılmayı bekleyen video da çalıyor sayılır. */
const playing = async () => (pending ? last : (await read())?.url ?? null);

const LOG = () => path.join(app.getPath("userData"), "youtube-hata.txt");

/** Yalnızca bu bilgisayarda durur, hiçbir yere gönderilmez. */
function log(s, played, retry) {
  const gpu = app.getGPUFeatureStatus();
  const entry = [
    `${new Date().toLocaleString("tr-TR")} | sürüm ${app.getVersion()} | Windows ${os.release()} ${process.arch}`,
    `  hata: ${s.error.replace(/\s+/g, " ")}`,
    `  video: ${videoId(s.page)} | ${played} sn çaldı | deneme ${tries + 1}: ${retry ? "yeniden açılacak" : "yeniden açılmadı"}`,
    `  oynatıcı: ${s.info}`,
    `  bilgisayar: ${os.cpus()[0]?.model.trim()} x${os.cpus().length} | boş bellek ${Math.round(os.freemem() / 1e6)} MB | video çözme ${gpu.video_decode} | çizim ${gpu.gpu_compositing}`,
    `  doğrulama: ${checks.join(", ") || "istek yok"}`
  ].join("\r\n");
  try {
    let old = ""; try { old = fs.readFileSync(LOG(), "utf8"); } catch { /* ilk kayıt */ }
    fs.writeFileSync(LOG(), [entry, ...old.split("\r\n\r\n").filter(Boolean)].slice(0, 50).join("\r\n\r\n"));
  } catch { /* kayıt tutulamasa da oynatma sürsün */ }
}

/** Tepsi > YouTube hata kaydı */
function showLog() {
  if (fs.existsSync(LOG())) shell.showItemInFolder(LOG());
  else dialog.showMessageBox({ type: "info", title: "The Muse Yönetim", message: "Kayıtlı YouTube hatası yok.", buttons: ["Tamam"], noLink: true });
}

module.exports = { setup, guard, playing, showLog };
