// Bilgisayar açılınca başlatma: Windows'un kullanıcıya ait "Run" listesine kayıt yazar (Windows 7 dahil). Yalnızca kurulu uygulamada çalışır.
// İlk çalışmada bir kez açılır; sonra yalnızca Ayarlar'dan değişir. Görev Yöneticisi'nden kapatıldıysa yeniden açılmaz.
// Uygulama kaldırılınca kayıt ve MARK silinir (build/installer.nsh).
const { app, ipcMain } = require("electron");
const fs = require("fs");
const path = require("path");

const NAME = "tr.coffeethemuse.admin"; // build/installer.nsh ile aynı
const MARK = () => path.join(app.getPath("userData"), "autostart.json"); // { exe: kaydın yazıldığı uygulama yolu }
const supported = () => app.isPackaged && process.platform === "win32";
const quoted = (exe) => `"${exe}"`; // yolda boşluk var, Electron tırnak eklemez

const entry = (exe = process.execPath) => app.getLoginItemSettings({ path: quoted(exe) }).launchItems.find((i) => i.name === NAME && i.scope === "user");
const isOn = () => entry()?.enabled === true;
const write = (on, enabled = true) => app.setLoginItemSettings({ openAtLogin: on, enabled, path: quoted(process.execPath), name: NAME });

function start(windowGetter) {
  const own = (e) => e.sender === windowGetter()?.webContents; // gömülü YouTube sayfası kullanamaz
  ipcMain.handle("autostart", (e, on) => {
    if (!own(e) || !supported()) return null;
    if (typeof on === "boolean") write(on);
    return isOn();
  });
  if (!supported()) return;
  let mark = null;
  try { mark = JSON.parse(fs.readFileSync(MARK(), "utf8")); } catch { /* ilk çalışma */ }
  if (mark?.exe === process.execPath) return;
  // Önce işaret: yazılamazsa kullanıcının kapatması her açılışta geri alınmasın
  try { fs.writeFileSync(MARK(), JSON.stringify({ exe: process.execPath })); } catch { return; }
  if (!mark) { write(true); return; }
  const old = entry(mark.exe); // başka klasöre yeniden kurulmuş: seçim korunur, yol düzeltilir
  if (old) write(true, old.enabled);
}

module.exports = { start };
