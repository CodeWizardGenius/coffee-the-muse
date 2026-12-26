// Cihaz raporu: bilgisayarın durumu ve uygulama hataları. Burada toplanır, arayüz oturumuyla sunucuya yollar (src/lib/deviceReport.ts).
// Hatalar sunucu aldığını söyleyene dek diskte durur: çöken uygulamanın hatası sonraki açılışta gider.
const { app, ipcMain } = require("electron");
const { execFile } = require("child_process");
const { randomUUID } = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const FILE = () => path.join(app.getPath("userData"), "device.json"); // { id, errors: [{ id, type, message, count, ts }] }
const MAX_ERRORS = 20;
const DISK_EVERY = 6 * 3600000;
const CRASHED = ["crashed", "oom", "abnormal-exit", "launch-failed", "integrity-failure"];
const WINDOWS_ENDING = 0x40010004; // Windows kapanıyor (main.cjs): çökme değildir

const startedAt = process.getCreationTime?.() || Date.now();
let state = { id: "", errors: [] }, startMs = null, disk = null, diskAt = 0, cpuBefore = null;

const save = () => { try { fs.writeFileSync(FILE(), JSON.stringify(state)); } catch { /* disk dolu olabilir */ } };

/** Kişisel olabilecek parçalar (kullanıcı klasörü, e-posta, telefon, adres soruları) kayda girmez. */
const clean = (value) => String(value || "").replace(/([A-Z]:\\Users\\)[^\\/:]+/gi, "$1…").replace(/\?\S+/g, "").replace(/\S+@\S+/g, "…").replace(/\d{7,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 200);

function addError(type, raw) {
  const message = clean(raw) || "Bilinmeyen hata";
  const same = state.errors.find((e) => e.type === type && e.message === message);
  if (same) { same.count += 1; same.ts = Date.now(); }
  else state.errors = [...state.errors, { id: randomUUID(), type, message, count: 1, ts: Date.now() }].slice(-MAX_ERRORS);
  save();
}

const cpuTotals = () => os.cpus().reduce((t, { times: c }) => ({ idle: t.idle + c.idle, all: t.all + c.user + c.nice + c.sys + c.idle + c.irq }), { idle: 0, all: 0 });
/** Önceki rapordan beri ortalama işlemci kullanımı */
function cpuPct() {
  const now = cpuTotals(), all = now.all - cpuBefore.all, idle = now.idle - cpuBefore.idle;
  cpuBefore = now;
  return all > 0 ? Math.min(100, Math.max(0, 100 - (idle / all) * 100)) : null;
}

/** Electron 22'nin Node'unda disk boşluğunu veren işlev yok; Windows 7'de de bulunan PowerShell'e sorulur. */
const readDisk = () => new Promise((resolve) => {
  if (process.platform !== "win32") return resolve(null);
  const shell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const ask = "$d = New-Object IO.DriveInfo $env:SystemDrive; [string]$d.AvailableFreeSpace + ' ' + [string]$d.TotalSize";
  const child = execFile(shell, ["-NoProfile", "-NonInteractive", "-Command", ask], { windowsHide: true, timeout: 30000 }, (error, out) => {
    const [free, total] = String(out || "").trim().split(" ").map(Number);
    resolve(!error && total > 0 ? { free, total } : null);
  });
  child.stdin?.end(); // Windows 7'deki PowerShell 2 girdinin kapanmasını bekler
});

function osName() {
  const release = os.release(), build = Number(release.split(".")[2]);
  const name = os.version?.() || os.type();
  return `${build >= 22000 ? name.replace("Windows 10", "Windows 11") : name} (${release})`;
}

async function snapshot() {
  if (Date.now() - diskAt > DISK_EVERY) { const read = await readDisk(); if (read) { disk = read; diskAt = Date.now(); } }
  const MB = 1048576, cpus = os.cpus(), now = Date.now();
  const appKb = app.getAppMetrics().reduce((sum, p) => sum + (p.memory?.privateBytes || p.memory?.workingSetSize || 0), 0);
  return {
    id: state.id, name: os.hostname(), os: osName(), version: app.getVersion(),
    bits: process.arch === "x64" || process.env.PROCESSOR_ARCHITEW6432 ? 64 : 32, cpu: (cpus[0]?.model || "").trim(), cores: cpus.length, ram: Math.round(os.totalmem() / MB),
    startedAgo: Math.max(0, now - startedAt), startMs, pcHours: os.uptime() / 3600,
    diskFree: disk && disk.free / MB, diskTotal: disk && disk.total / MB,
    ramPct: (1 - os.freemem() / os.totalmem()) * 100, cpuPct: cpuPct(), appMb: appKb / 1024,
    errors: state.errors.map(({ ts, ...e }) => ({ ...e, ago: Math.max(0, now - ts) }))
  };
}

function start(windowGetter) {
  cpuBefore = cpuTotals();
  try { const old = JSON.parse(fs.readFileSync(FILE(), "utf8")); if (old.id) state = { id: old.id, errors: Array.isArray(old.errors) ? old.errors : [] }; } catch { /* ilk çalışma */ }
  if (!state.id) { state.id = randomUUID(); save(); }

  const own = (e) => e.sender === windowGetter()?.webContents; // gömülü YouTube sayfası kullanamaz
  ipcMain.handle("device-report", (e) => (own(e) ? snapshot() : null));
  // Yalnızca sunucunun aldığı hâliyle duranlar silinir; o arada sayısı artan bir sonraki raporda yeniden gider
  ipcMain.on("device-sent", (e, sent) => {
    if (!own(e) || !Array.isArray(sent)) return;
    const left = state.errors.filter((x) => !sent.some((s) => s?.id === x.id && s.count === x.count));
    if (left.length !== state.errors.length) { state.errors = left; save(); }
  });
  ipcMain.on("device-error", (e, message) => { if (own(e)) addError("ui", message); });

  app.on("render-process-gone", (_e, contents, d) => {
    if (d.exitCode === WINDOWS_ENDING || !CRASHED.includes(d.reason)) return;
    if (contents.getType() === "webview") addError("part", `YouTube: ${d.reason}`); else addError("crash", `Ekran: ${d.reason}`);
  });
  app.on("child-process-gone", (_e, d) => { if (d.exitCode !== WINDOWS_ENDING && CRASHED.includes(d.reason)) addError("part", `${d.name || d.type}: ${d.reason}`); });
  process.on("uncaughtExceptionMonitor", (error) => addError("crash", error?.stack?.split("\n").slice(0, 2).join(" ") || error)); // Electron'un kendi hata penceresi yine çıkar
}

/** Açılış süresi ve donma: pencere oluşturulurken çağrılır. */
function watch(win) {
  if (startMs === null) win.webContents.once("did-finish-load", () => { startMs ??= Date.now() - startedAt; });
  win.on("unresponsive", () => addError("hang", "Ekran yanıt vermedi"));
}

module.exports = { start, watch };
