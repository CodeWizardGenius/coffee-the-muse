const { contextBridge, ipcRenderer } = require("electron");
// Otomatik güncellemeden önce açık olan geçici oturum (updater.cjs > takeSession)
const session = ipcRenderer.sendSync("update-session");
if (session) sessionStorage.setItem("muse-admin-token", session);

contextBridge.exposeInMainWorld("muse", {
  youtube: ipcRenderer.sendSync("update-youtube"),
  /** YouTube geçmişi (youtube.cjs): şimdiki listeyi ve her değişikliği verir. */
  onYoutubeHistory: (cb) => {
    const h = (_e, list) => cb(list);
    ipcRenderer.on("youtube-history", h);
    ipcRenderer.invoke("youtube-history").then(cb);
    return () => ipcRenderer.removeListener("youtube-history", h);
  },
  /** Kimlik verilmezse bütün geçmiş silinir. */
  youtubeForget: (id) => ipcRenderer.invoke("youtube-forget", id),
  titleBar: process.argv.includes("--muse-title-bar"),
  /** Bilgisayarın adı; kasa kayıtlarında hangi bilgisayardan yapıldığı görünsün */
  device: decodeURIComponent((process.argv.find((a) => a.startsWith("--muse-device=")) || "").slice(14)),
  /** Cihaz raporu (device.cjs): durumu verir; sunucu alınca deviceSent ile gönderilen hatalar silinir. */
  deviceReport: (fresh) => ipcRenderer.invoke("device-report", fresh),
  deviceSent: (errors) => ipcRenderer.send("device-sent", errors),
  deviceError: (message) => ipcRenderer.send("device-error", String(message)),
  flushStorage: () => ipcRenderer.send("flush-storage"),
  /** Oturumdaki kişi uygulamayı kapatabilir mi (main.cjs > before-quit) */
  mayQuit: (on) => ipcRenderer.send("may-quit", on),
  showWindow: () => ipcRenderer.send("show-window"),
  attention: () => ipcRenderer.send("attention"),
  onUpdateReady: (cb) => {
    const h = (_e, version) => cb(version);
    ipcRenderer.on("update-ready", h);
    ipcRenderer.invoke("update-ready").then(cb);
    return () => ipcRenderer.removeListener("update-ready", h);
  },
  /** Değer verilirse açar/kapatır; şimdiki durumu döner. Kurulu uygulama değilse null. */
  autostart: (on) => ipcRenderer.invoke("autostart", on),
  installUpdate: () => ipcRenderer.send("update-install"),
  onToggleMaintenance: (cb) => { ipcRenderer.on("toggle-maintenance", cb); return () => ipcRenderer.removeListener("toggle-maintenance", cb); }
});
