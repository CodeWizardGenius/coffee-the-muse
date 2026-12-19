const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("muse", {
  onToggleMaintenance: (cb) => { ipcRenderer.on("toggle-maintenance", cb); return () => ipcRenderer.removeListener("toggle-maintenance", cb); }
});
