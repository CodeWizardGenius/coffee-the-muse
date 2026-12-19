// Windows 7 uyumlu masaüstü kabuğu (Electron 22 = Windows 7'yi destekleyen son sürüm).
const { app, BrowserWindow, Tray, Menu, protocol, shell, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");

const SITE = process.env.MUSE_SITE_URL || "https://codewizardgenius.github.io/coffee-the-muse/";
const DEV_URL = process.env.MUSE_DEV_URL; // geliştirmede vite adresi
const DIST = path.join(__dirname, "..", "dist");

// Arayüz file:// yerine app://muse üzerinden açılır; böylece Worker'a giden isteklerin Origin'i sabit olur
// (Worker ALLOWED_ORIGINS içine "app://muse" eklenir).
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let win, tray;
if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, title: "The Muse Yönetim",
    backgroundColor: "#1E1410",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("app://muse") && !(DEV_URL && url.startsWith(DEV_URL))) { e.preventDefault(); shell.openExternal(url); }
  });
  win.loadURL(DEV_URL || "app://muse/index.html");
}

function showWindow() { if (!win) createWindow(); win.show(); win.focus(); }

function createTray() {
  const icon = path.join(__dirname, "icon.png");
  tray = new Tray(fs.existsSync(icon) ? icon : nativeImage.createEmpty());
  tray.setToolTip("The Muse Yönetim");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Siteyi aç", click: () => shell.openExternal(SITE) },
    { label: "Uygulamayı aç", click: showWindow },
    { label: "Bakım modunu aç/kapat", click: () => { showWindow(); win.webContents.send("toggle-maintenance"); } },
    { type: "separator" },
    { label: "Çıkış", click: () => { app.isQuitting = true; app.quit(); } }
  ]));
  tray.on("double-click", showWindow);
}

app.on("second-instance", showWindow);

app.whenReady().then(() => {
  protocol.registerFileProtocol("app", (request, callback) => {
    const rel = decodeURIComponent(new URL(request.url).pathname);
    const file = path.normalize(path.join(DIST, rel === "/" ? "index.html" : rel));
    callback(file.startsWith(DIST) ? { path: file } : { error: -6 }); // dist dışına çıkışı engelle
  });
  createWindow();
  createTray();
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require("electron-updater");
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    } catch { /* güncelleyici yapılandırılmamış */ }
  }
});

app.on("window-all-closed", () => { if (process.platform !== "darwin" && app.isQuitting) app.quit(); });
