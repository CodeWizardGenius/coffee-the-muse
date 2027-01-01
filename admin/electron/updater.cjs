// Otomatik güncelleme: GitHub Releases'teki sürüm daha yeniyse arka planda indirir ve kurulum ekranı göstermeden kurar.
// Kurulum kendiliğinden yapılır: bilgisayar ya da pencere 1 dakikadır kullanılmıyorsa ve yarım iş yoksa.
// YouTube çalıyorsa durması beklenir, ama en çok 12 saat; kurulunca kaldığı yerden devam eder.
// Beklemek istemeyen "Şimdi güncelle"ye basar; süper yönetici tepsi > Çıkış ile kapatınca da kurulur.
const { app, dialog, ipcMain, powerMonitor, safeStorage } = require("electron");
const fs = require("fs");
const path = require("path");

const CHECK_EVERY = 30 * 60 * 1000;
const AWAY_SECONDS = 60;
const RETRY_AFTER = 24 * 60 * 60 * 1000; // kurulamayan sürüm bu kadar sonra yeniden denenir
const PLAYING_WAIT = 12 * 60 * 60 * 1000;
const PLAYING_GAP = 60 * 1000; // iki şarkı arasındaki boşluk "durdu" sayılmasın
const RESTORE_VALID = 10 * 60 * 1000;
// { version: denenen sürüm, at: ne zaman, view: pencere "hidden" / "minimized" miydi, session: şifreli geçici oturum, youtube: çalan videonun adresi }
const MARK = () => path.join(app.getPath("userData"), "update.json");

const readMark = () => { try { return JSON.parse(fs.readFileSync(MARK(), "utf8")); } catch { return {}; } };

let updater = null, ready = null, installing = false, busy = false;
let awaySince = 0; // pencere tepsiye indiğinden ya da küçültüldüğünden beri
let readyAt = 0, playedAt = 0;
let window = () => null, playing = async () => null;

const writeMark = (mark) => { try { fs.writeFileSync(MARK(), JSON.stringify(mark)); return true; } catch { return false; } };

/** Güncelleme pencere tepsideyken ya da küçültülmüşken kurulduysa yeni sürüm de öyle açılsın. Bir kez geçerlidir. */
function startView() {
  const { view, ...mark } = readMark();
  if (!view) return "normal";
  writeMark(mark);
  return mark.version === app.getVersion() ? view : "normal";
}

/** Güncellemeden önce saklanan bilgiyi bir kereliğine geri verir. */
function take(key) {
  const { [key]: value, ...mark } = readMark();
  return value && writeMark(mark) && Date.now() - mark.at <= RESTORE_VALID ? value : null;
}

/** "Beni hatırla" seçilmemiş oturum pencere kapanınca silinir; güncelleme yüzünden düşmesin diye geri verilir. */
function takeSession() {
  const session = take("session");
  if (!session) return null;
  try { return safeStorage.decryptString(Buffer.from(session, "base64")); } catch { return null; }
}

async function install(automatic) {
  if (!ready || installing) return;
  installing = true;
  const win = window();
  const mark = { version: ready, at: Date.now() };
  if (win && !win.isVisible()) mark.view = "hidden";
  else if (win?.isMinimized()) mark.view = "minimized";
  const video = await playing();
  if (video) mark.youtube = video;
  let kept = true;
  try {
    const token = await win?.webContents.executeJavaScript('sessionStorage.getItem("muse-admin-token")');
    if (token) mark.session = safeStorage.encryptString(token).toString("base64");
  } catch { kept = false; }
  // Kimse başında değilken oturumu düşürme; kayıt yazılamıyorsa da kurulamayan sürüm sürekli denenmesin
  if ((!writeMark(mark) || !kept) && automatic) { installing = false; return; }
  updater.quitAndInstall(true, true); // sessiz kur, bitince uygulamayı aç
}

async function installWhenAway() {
  const win = window();
  if (!win) return;
  if (win.isVisible() && !win.isMinimized()) awaySince = 0; else awaySince ||= Date.now();
  if (await playing()) playedAt = Date.now();
  if (!ready || installing) return;
  const away = awaySince && Date.now() - awaySince >= AWAY_SECONDS * 1000;
  if (!away && powerMonitor.getSystemIdleTime() < AWAY_SECONDS) return;
  const mark = readMark();
  if (mark.version === ready && Date.now() - mark.at < RETRY_AFTER) return; // az önce denendi ve kurulamadı
  // Yarım iş varsa bekle (src/lib/update.tsx)
  const canRestart = await win.webContents.executeJavaScript("window.__museCanRestart?.() === true").catch(() => false);
  if (!canRestart) return;
  if (Date.now() - playedAt < PLAYING_GAP && Date.now() - readyAt < PLAYING_WAIT) return;
  install(true);
}

async function check() {
  if (ready || busy) return;
  busy = true;
  try {
    const result = await updater.checkForUpdates();
    await result?.downloadPromise;
  } finally { busy = false; }
}

function start(windowGetter, playingGetter) {
  window = windowGetter; playing = playingGetter;
  // Yalnızca yönetim penceresi; gömülü YouTube sayfası bu kanalları kullanamaz
  const own = (e) => e.sender === window()?.webContents;
  ipcMain.handle("update-ready", () => ready);
  ipcMain.on("update-install", (e) => { if (own(e)) install(false); });
  ipcMain.on("update-session", (e) => { e.returnValue = own(e) ? takeSession() : null; });
  ipcMain.on("update-youtube", (e) => { e.returnValue = own(e) ? take("youtube") : null; });
  if (!app.isPackaged) return;
  updater = require("electron-updater").autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("update-downloaded", ({ version }) => { ready = version; readyAt = Date.now(); window()?.webContents.send("update-ready", version); });
  updater.on("error", (e) => { installing = false; console.error("Güncelleme:", e?.message); });
  const quiet = () => check().catch(() => {}); // internet yoksa sonraki denetimde yeniden denenir
  quiet();
  setInterval(quiet, CHECK_EVERY);
  powerMonitor.on("resume", () => setTimeout(quiet, 30 * 1000)); // uykudan uyanınca ağın gelmesini bekle
  setInterval(installWhenAway, 10 * 1000);
}

/** Tepsi > Güncellemeleri denetle */
async function checkNow() {
  const tell = (message) => dialog.showMessageBox({ type: "info", title: "The Muse Yönetim", message, buttons: ["Tamam"], noLink: true });
  if (!updater) return tell("Güncelleme yalnızca kurulu uygulamada çalışır.");
  if (busy) return tell("Yeni sürüm denetleniyor ya da indiriliyor. Hazır olunca kendiliğinden kurulur.");
  try { await check(); } catch { return tell("Güncelleme denetlenemedi. İnternet bağlantısını kontrol edip tekrar deneyin."); }
  tell(ready ? `Yeni sürüm (${ready}) hazır. Uygulama kullanılmadığında kendiliğinden kurulur; beklemek istemezseniz üstteki "Şimdi güncelle" düğmesine basın.` : `En güncel sürümü kullanıyorsunuz (${app.getVersion()}).`);
}

module.exports = { start, startView, checkNow, isInstalling: () => installing };
