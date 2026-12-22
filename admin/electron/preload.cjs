const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("muse", {
  titleBar: process.argv.includes("--muse-title-bar"),
  showWindow: () => ipcRenderer.send("show-window"),
  attention: () => ipcRenderer.send("attention"),
  onToggleMaintenance: (cb) => { ipcRenderer.on("toggle-maintenance", cb); return () => ipcRenderer.removeListener("toggle-maintenance", cb); }
});
