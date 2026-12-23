// Otomatik güncelleme: GitHub Releases'teki sürüm daha yeniyse arka planda indirir ve kurulum ekranı göstermeden kurar.
// Kurulum anı: "Şimdi güncelle" düğmesi, tepsi > Çıkış ya da bilgisayar 10 dakika boşta kaldığında (yarım iş yoksa).
const { app, dialog, ipcMain, powerMonitor } = require("electron");
const fs = require("fs");
const path = require("path");

const CHECK_EVERY = 2 * 60 * 60 * 1000;
const IDLE_SECONDS = 10 * 60;
const MARK = () => path.join(app.getPath("userData"), "update.json"); // { version: denenen sürüm, hidden: pencere tepside miydi }

const readMark = () => { try { return JSON.parse(fs.readFileSync(MARK(), "utf8")); } catch { return {}; } };

let updater = null, ready = null, installing = false, busy = false;
let window = () => null;

/** Güncelleme pencere tepsideyken kurulduysa yeni sürüm de tepside açılsın. Bir kez geçerlidir. */
function startHidden() {
  const mark = readMark();
  if (!mark.hidden) return false;
  try { fs.writeFileSync(MARK(), JSON.stringify({ version: mark.version })); } catch { /* önemsiz */ }
  return mark.version === app.getVersion();
}

function install() {
  if (!ready || installing) return;
  const win = window();
  try { fs.writeFileSync(MARK(), JSON.stringify({ version: ready, hidden: !!win && !win.isVisible() })); } catch { /* önemsiz */ }
  installing = true;
  updater.quitAndInstall(true, true); // sessiz kur, bitince uygulamayı aç
}

async function installWhenIdle() {
  if (!ready || installing || powerMonitor.getSystemIdleTime() < IDLE_SECONDS) return;
  if (readMark().version === ready) return; // bu sürüm denendi ve kurulamadı; sürekli yeniden başlatma
  const win = window();
  if (!win) return;
  // Yarım iş ya da yeniden başlatınca düşecek oturum varsa bekle (src/lib/update.tsx)
  const canRestart = await win.webContents.executeJavaScript("window.__museCanRestart?.() === true").catch(() => false);
  if (canRestart) install();
}

async function check() {
  if (ready || busy) return;
  busy = true;
  try {
    const result = await updater.checkForUpdates();
    await result?.downloadPromise;
  } finally { busy = false; }
}

function start(windowGetter) {
  window = windowGetter;
  ipcMain.handle("update-ready", () => ready);
  ipcMain.on("update-install", install);
  if (!app.isPackaged) return;
  updater = require("electron-updater").autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on("update-downloaded", ({ version }) => { ready = version; window()?.webContents.send("update-ready", version); });
  updater.on("error", (e) => { installing = false; console.error("Güncelleme:", e?.message); });
  const quiet = () => check().catch(() => {}); // internet yoksa sonraki denetimde yeniden denenir
  quiet();
  setInterval(quiet, CHECK_EVERY);
  setInterval(installWhenIdle, 60 * 1000);
}

/** Tepsi > Güncellemeleri denetle */
async function checkNow() {
  const tell = (message) => dialog.showMessageBox({ type: "info", title: "The Muse Yönetim", message, buttons: ["Tamam"], noLink: true });
  if (!updater) return tell("Güncelleme yalnızca kurulu uygulamada çalışır.");
  if (busy) return tell("Yeni sürüm denetleniyor ya da indiriliyor. Hazır olunca uygulamanın üstünde haber verilir.");
  try { await check(); } catch { return tell("Güncelleme denetlenemedi. İnternet bağlantısını kontrol edip tekrar deneyin."); }
  tell(ready ? `Yeni sürüm (${ready}) hazır. Uygulamanın üstündeki "Şimdi güncelle" düğmesine basın.` : `En güncel sürümü kullanıyorsunuz (${app.getVersion()}).`);
}

module.exports = { start, startHidden, checkNow, isInstalling: () => installing };
