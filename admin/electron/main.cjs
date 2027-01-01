// Windows 7 uyumlu masaüstü kabuğu (Electron 22 = Windows 7'yi destekleyen son sürüm).
const { app, BrowserWindow, Tray, Menu, powerMonitor, protocol, shell, ipcMain, dialog } = require("electron");
const path = require("path");
const os = require("os");
const updates = require("./updater.cjs");
const youtube = require("./youtube.cjs");
const autostart = require("./autostart.cjs");
const device = require("./device.cjs");

const SITE = process.env.MUSE_SITE_URL || "https://codewizardgenius.github.io/coffee-the-muse/";
const DEV_URL = process.env.MUSE_DEV_URL; // geliştirmede vite adresi
const DIST = path.join(__dirname, "..", "dist");

// Arayüz file:// yerine app://muse üzerinden açılır; böylece Worker'a giden isteklerin Origin'i sabit olur
// (Worker ALLOWED_ORIGINS içine "app://muse" eklenir).
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// Windows, .ico içinden ekran ölçeğine uyan boyu seçer; macOS tray@2x.png dosyasını kendisi bulur
const ICON = path.join(__dirname, process.platform === "win32" ? "icon.ico" : "tray.png");

// Windows bildirimleri bu kimlikle gösterilir (package.json > build.appId ile aynı olmalı)
app.setAppUserModelId("tr.coffeethemuse.admin");
// Zil, pencereye hiç tıklanmamışken de çalabilsin
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
// Güncellemesiz Windows 7 sunucunun sertifika kökünü (ISRG Root X1) tanımaz, kök listesini de yenileyemez: uygulama hiç bağlanamaz.
// Bu yüzden Windows 10 öncesinde Chromium'un içindeki kök listesi kullanılır; Windows 10/11 kendi güncel listesinde kalır.
if (process.platform === "win32" && Number(os.release().split(".")[0]) < 10) app.commandLine.appendSwitch("enable-features", "ChromeRootStoreUsed");

// Başlık çubuğunu uygulama çizer, pencere düğmeleri aynı renkte üstüne gelir (Windows 7 dahil).
const CUSTOM_BAR = process.platform === "win32";
const BAR_HEIGHT = 36; // src/index.css > .title-bar ile aynı

let win, tray;
let mayQuit = false; // oturumdaki kişi uygulamayı kapatabilir mi (src/lib/auth.tsx bildirir)
const second = !app.requestSingleInstanceLock(); // uygulama zaten açık: bu kopya kapanır
if (second) app.quit();

function createWindow() {
  const view = updates.startView();
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, title: "The Muse Yönetim", show: view === "normal",
    backgroundColor: "#1E1410", icon: ICON,
    ...(CUSTOM_BAR ? { titleBarStyle: "hidden", titleBarOverlay: { color: "#1E1410", symbolColor: "#F3EBDD", height: BAR_HEIGHT } } : {}),
    webPreferences: { additionalArguments: [`--muse-device=${encodeURIComponent(os.hostname())}`, ...(CUSTOM_BAR ? ["--muse-title-bar"] : [])], backgroundThrottling: false, preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: true }
  });
  win.setMenuBarVisibility(false);
  youtube.guard(win);
  device.watch(win);
  if (view === "minimized") win.minimize();
  // Çarpıya basınca tepsiye iner; masa çağrıları duyulmaya devam eder. Kapatmak için tepsi > Çıkış (yalnızca süper yönetici).
  win.on("close", (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
  // Kaydedilmemiş değişiklik varken Çıkış sessizce iptal olmasın, sorulsun
  win.webContents.on("will-prevent-unload", (e) => {
    if (updates.isInstalling()) { e.preventDefault(); return; } // güncelleme zaten sordu
    win.show();
    const leave = dialog.showMessageBoxSync(win, {
      type: "question", title: "The Muse Yönetim", message: "Kaydedilmemiş değişiklikler var. Yine de çıkılsın mı?",
      buttons: ["Çık", "Vazgeç"], defaultId: 1, cancelId: 1, noLink: true
    }) === 0;
    if (leave) e.preventDefault(); else app.isQuitting = false;
  });
  win.on("closed", () => { win = null; });
  win.on("focus", () => win.flashFrame(false));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://muse") && !(DEV_URL && url.startsWith(DEV_URL))) { e.preventDefault(); shell.openExternal(url); }
  });
  win.loadURL(DEV_URL || "app://muse/index.html");
}

function showWindow() { if (!win) createWindow(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

ipcMain.on("show-window", showWindow);
/** Chromium localStorage'ı diske bir dakikaya kadar geç yazabiliyor; elektrik kesilirse kaybolmasın (src/lib/cartLog.ts). Bekleme: yazılan değer ana sürece ulaşsın. */
ipcMain.on("flush-storage", (e) => { const { session } = e.sender; setTimeout(() => session.flushStorageData(), 300); });
ipcMain.on("attention", () => { if (win && !win.isFocused()) { if (!win.isVisible()) win.showInactive(); win.flashFrame(true); } });
// Uygulamayı yalnızca süper yönetici kapatabilir; her çıkış yolu buradan geçer. Güncelleme kurulurken yeniden açılacağı için serbesttir.
// Windows kapanırken bu olay gelmez, bilgisayarın kapanması engellenmez. macOS'ta gelir; orada önce powerMonitor > shutdown izin verir.
app.on("before-quit", (e) => {
  if (!mayQuit && !second && !updates.isInstalling()) { e.preventDefault(); return; }
  app.isQuitting = true;
});
ipcMain.on("may-quit", (e, on) => {
  if (e.sender !== win?.webContents) return; // gömülü YouTube sayfası kullanamaz
  mayQuit = on === true;
  setTrayMenu();
});

// Windows kapanırken önce yardımcı süreçleri (ses, çizim, sayfa) bu kodla kapatır, ana sürece en son haber verir. Ana süreç o arada
// çizim sürecini yeniden açmaya çalışıp çöküyor, hata penceresi de Windows 7'nin kapanmasını bekletiyordu. Bu yüzden ilk işarette çıkılır.
// Çıkış kodu 1: electron-updater, inmiş güncellemeyi bilgisayar kapanırken kurmaya başlamasın.
const WINDOWS_ENDING = 0x40010004;
const leaveWithWindows = ({ exitCode }) => { if (process.platform === "win32" && exitCode === WINDOWS_ENDING) app.exit(1); };
app.on("child-process-gone", (_e, d) => leaveWithWindows(d));
app.on("render-process-gone", (_e, _wc, d) => leaveWithWindows(d));

function setTrayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: "Siteyi aç", click: () => shell.openExternal(SITE) },
    { label: "Uygulamayı aç", click: showWindow },
    { label: "Bakım modunu aç/kapat", click: () => { showWindow(); win.webContents.send("toggle-maintenance"); } },
    { label: `Güncellemeleri denetle (sürüm ${app.getVersion()})`, click: updates.checkNow },
    { label: "YouTube hata kaydı", click: youtube.showLog },
    ...(mayQuit ? [{ type: "separator" }, { label: "Çıkış", click: () => app.quit() }] : [])
  ]));
}

function createTray() {
  tray = new Tray(ICON);
  tray.setToolTip("The Muse Yönetim");
  setTrayMenu();
  tray.on("double-click", showWindow);
}

app.on("second-instance", showWindow);

app.whenReady().then(() => {
  protocol.registerFileProtocol("app", (request, callback) => {
    const rel = decodeURIComponent(new URL(request.url).pathname);
    const file = path.normalize(path.join(DIST, rel === "/" ? "index.html" : rel));
    callback(file.startsWith(DIST) ? { path: file } : { error: -6 }); // dist dışına çıkışı engelle
  });
  powerMonitor.on("shutdown", () => { mayQuit = true; }); // yalnızca macOS ve Linux
  youtube.setup(() => win);
  autostart.start(() => win);
  device.start(() => win);
  updates.start(() => win, youtube.playing); // preload.cjs bunun kanallarını kullanır, pencereden önce başlar
  createWindow();
  createTray();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin" && app.isQuitting) app.quit(); });
