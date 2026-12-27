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
const SLOW_EVERY = 3600000, SLOW_FRESH = 5 * 60000;
const CRASHED = ["crashed", "oom", "abnormal-exit", "launch-failed", "integrity-failure"];
const WINDOWS_ENDING = 0x40010004; // Windows kapanıyor (main.cjs): çökme değildir

const startedAt = process.getCreationTime?.() || Date.now();
let state = { id: "", errors: [] }, startMs = null, cpuBefore = null;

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

/** Electron 22'nin Node'unun vermedikleri (disk, etkin ağ kartı, pil, model) Windows 7'de de bulunan PowerShell'e sorulur.
    Her satır tek başına okunur: biri alınamazsa ötekiler yine gelir. Tek tırnak kullanılır, çift tırnak komut satırında bozulur. */
const ASK = `
try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch {}
try { $d = New-Object IO.DriveInfo $env:SystemDrive; 'disk|' + $d.AvailableFreeSpace + '|' + $d.TotalSize } catch {}
try { foreach ($n in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
  if ($n.OperationalStatus -ne 'Up') { continue }
  $p = $n.GetIPProperties()
  if (-not @($p.GatewayAddresses | Where-Object { $_.Address.ToString() -ne '0.0.0.0' }).Count) { continue }
  $a = @($p.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })
  if ($a.Count) { 'net|' + $n.NetworkInterfaceType + '|' + $a[0].Address + '|' + $n.GetPhysicalAddress() + '|' + $n.Speed + '|' + $n.Description }
} } catch {}
try { $k = 0; foreach ($x in @(Get-WmiObject Win32_Processor -ErrorAction Stop)) { $k += $x.NumberOfCores }; 'cores|' + $k } catch {}
try { 'battery|' + @(Get-WmiObject Win32_Battery -ErrorAction Stop).Count } catch {}
try { $c = Get-WmiObject Win32_ComputerSystem -ErrorAction Stop; 'model|' + $c.PCSystemType + '|' + $c.Manufacturer + '|' + $c.Model } catch {}
`;
const askWindows = () => new Promise((resolve) => {
  if (process.platform !== "win32") return resolve({});
  const shell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const child = execFile(shell, ["-NoProfile", "-NonInteractive", "-Command", ASK], { windowsHide: true, timeout: 30000 }, (_error, out) => {
    const lines = {};
    for (const line of String(out || "").split(/\r?\n/)) { const [key, ...rest] = line.trim().split("|"); if (rest.length) lines[key] ??= rest; }
    resolve(lines);
  });
  child.stdin?.end(); // Windows 7'deki PowerShell 2 girdinin kapanmasını bekler
});

const NET = { Wireless80211: "wifi", Ethernet: "ethernet", GigabitEthernet: "ethernet", FastEthernetT: "ethernet", Wwanpp: "cellular", Wwanpp2: "cellular" };
const JUNK = /to be filled|system (manufacturer|product name)|default string|^o\.?e\.?m\.?$/i; // toplama bilgisayarlarda boş bırakılan alanlar
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([name, list]) => list.filter((a) => !a.internal && a.family === "IPv4").map((a) => ({ ...a, name })));

/** Yavaş okunanlar: saatte bir, ağ değişince ya da Cihazlar sayfası açıkken (fresh) en çok 5 dakikada bir */
let slow = {}, slowAt = 0, slowNet = "";
async function readSlow(fresh) {
  const net = JSON.stringify(addresses().map((a) => [a.name, a.address])), age = Date.now() - slowAt;
  if (slowAt && net === slowNet && age < (fresh ? SLOW_FRESH : SLOW_EVERY)) return;
  const { disk, net: card, cores, battery, model } = await askWindows();
  slowAt = Date.now(); slowNet = net;
  const [free, total] = (disk || []).map(Number), first = addresses()[0];
  slow = {
    disk: total > 0 ? { free, total } : slow.disk ?? null,
    localIp: card?.[1] || first?.address || null, mac: (card?.[2]?.match(/../g)?.join(":") || first?.mac) ?? null, net: NET[card?.[0]] ?? null,
    speed: Number(card?.[3]) > 0 ? Number(card[3]) / 1e6 : null, adapter: card?.[4] || null, realCores: Number(cores?.[0]) || null,
    battery: battery ? Number(battery[0]) > 0 : null, laptop: battery ? Number(battery[0]) > 0 || model?.[0] === "2" : null,
    model: (model || []).slice(1).filter((x) => x && !JUNK.test(x)).join(" ") || null
  };
}

/** Son 1 saniyedeki işlemci kullanımı */
async function cpuNow() {
  const a = cpuTotals();
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpuTotals();
  return b.all > a.all ? Math.min(100, Math.max(0, 100 - ((b.idle - a.idle) / (b.all - a.all)) * 100)) : null;
}

function osName() {
  const release = os.release(), build = Number(release.split(".")[2]);
  const name = os.version?.() || os.type();
  return `${build >= 22000 ? name.replace("Windows 10", "Windows 11") : name} (${release})`;
}

async function snapshot(fresh) {
  const [now1s] = await Promise.all([cpuNow(), readSlow(fresh)]);
  const { disk, laptop, battery, ...net } = slow;
  const wide = process.arch === "x64" || process.arch === "arm64" || !!process.env.PROCESSOR_ARCHITEW6432; // 32 bit uygulama 64 bit Windows'ta da çalışır
  const MB = 1048576, cpus = os.cpus(), now = Date.now();
  const appKb = app.getAppMetrics().reduce((sum, p) => sum + (p.memory?.privateBytes || p.memory?.workingSetSize || 0), 0);
  return {
    id: state.id, name: os.hostname(), os: osName(), version: app.getVersion(),
    bits: wide ? 64 : 32, cpu: (cpus[0]?.model || "").trim(), cores: cpus.length, ram: Math.round(os.totalmem() / MB),
    startedAgo: Math.max(0, now - startedAt), startMs, pcHours: os.uptime() / 3600,
    diskFree: disk && disk.free / MB, diskTotal: disk && disk.total / MB,
    ramPct: (1 - os.freemem() / os.totalmem()) * 100, cpuPct: cpuPct(), appMb: appKb / 1024,
    info: { ...net, source: "app", kind: laptop ? "laptop" : "desktop", arch: (process.env.PROCESSOR_ARCHITEW6432 || process.env.PROCESSOR_ARCHITECTURE || process.arch).replace(/^AMD64$/i, "x64"),
      upMin: os.uptime() / 60, ramFree: os.freemem() / MB, cpuNow: now1s, battery: battery === false ? "none" : null }, // pilin doluluğunu ekran ekler (src/lib/deviceReport.ts)
    errors: state.errors.map(({ ts, ...e }) => ({ ...e, ago: Math.max(0, now - ts) }))
  };
}

function start(windowGetter) {
  cpuBefore = cpuTotals();
  try { const old = JSON.parse(fs.readFileSync(FILE(), "utf8")); if (old.id) state = { id: old.id, errors: Array.isArray(old.errors) ? old.errors : [] }; } catch { /* ilk çalışma */ }
  if (!state.id) { state.id = randomUUID(); save(); }

  const own = (e) => e.sender === windowGetter()?.webContents; // gömülü YouTube sayfası kullanamaz
  ipcMain.handle("device-report", (e, fresh) => (own(e) ? snapshot(fresh === true) : null));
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
