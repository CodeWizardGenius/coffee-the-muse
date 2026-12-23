const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("muse", {
  titleBar: process.argv.includes("--muse-title-bar"),
  showWindow: () => ipcRenderer.send("show-window"),
  attention: () => ipcRenderer.send("attention"),
  onUpdateReady: (cb) => {
    const h = (_e, version) => cb(version);
    ipcRenderer.on("update-ready", h);
    ipcRenderer.invoke("update-ready").then(cb);
    return () => ipcRenderer.removeListener("update-ready", h);
  },
  installUpdate: () => ipcRenderer.send("update-install"),
  onToggleMaintenance: (cb) => { ipcRenderer.on("toggle-maintenance", cb); return () => ipcRenderer.removeListener("toggle-maintenance", cb); }
});
