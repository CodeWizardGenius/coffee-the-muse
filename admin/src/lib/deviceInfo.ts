/* Cihazın tarayıcıdan okunabilen bilgileri. Telefon sürümü raporun tamamını buradan yollar; masaüstünde yalnızca ekran, pil ve gecikme eklenir.
   Tarayıcı işlemci modelini, kullanımını, diski, yerel IP'yi ve MAC adresini hiçbir sayfaya vermez; iPhone pili ve bağlantı türünü de vermez.
   Alınamayan her değer null gider, ekranda "Desteklenmiyor" yazar. */
import { API_URL } from "../api/client";
import type { DeviceInfo, DeviceReport } from "../api/types";

const nav = navigator as Navigator & {
  deviceMemory?: number; getBattery?: () => Promise<{ level: number; charging: boolean }>; connection?: { type?: string };
  userAgentData?: { mobile: boolean; brands: { brand: string; version: string }[]; getHighEntropyValues: (keys: string[]) => Promise<Record<string, string>> };
};
const safe = async <T,>(read: () => Promise<T> | T, wait = 5000): Promise<T | null> => {
  let timer = 0;
  try { return (await Promise.race([read(), new Promise<null>((r) => { timer = window.setTimeout(r, wait, null); })])) ?? null; } catch { return null; } finally { clearTimeout(timer); }
};

/** İlk istek bağlantıyı da kurar; gecikme ikinciden ölçülür. */
const latency = () => safe(async () => {
  const ping = () => fetch(`${API_URL}/admin/ping`, { cache: "no-store" });
  await ping();
  const t = performance.now(); await ping();
  return performance.now() - t;
}, 10000);

const battery = () => safe(async () => { const b = await nav.getBattery?.(); return b ? { battery: b.level * 100, charging: b.charging } : null; });
const screenSize = () => { const k = devicePixelRatio || 1; return `${Math.round(screen.width * k)} × ${Math.round(screen.height * k)}`; };

/** Masaüstü raporuna eklenir. Pili olmayan bilgisayarda tarayıcı "dolu" der: pil varlığını device.cjs söyler. */
export async function addScreenInfo(report: DeviceReport): Promise<DeviceReport> {
  const [ms, power] = await Promise.all([latency(), report.info?.battery === "none" ? null : battery()]);
  return { ...report, info: { ...report.info, ...power, latency: ms, screen: screenSize() } };
}

const ID = "muse-device-id";
function deviceId() {
  let id = localStorage.getItem(ID);
  if (!id) { // crypto.randomUUID eski iPhone'larda yok
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    id = [...b].map((x) => x.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
    localStorage.setItem(ID, id);
  }
  return id;
}

function browserName(ua: string) {
  const found = ([["Edge", /Edg(?:A|iOS)?\/(\d+)/], ["Samsung Internet", /SamsungBrowser\/(\d+)/], ["Opera", /OPR\/(\d+)/], ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["Chrome", /(?:Chrome|CriOS)\/(\d+)/], ["Safari", /Version\/([\d.]+).*Safari/]] as const)
    .map(([name, re]) => [name, ua.match(re)?.[1]] as const).find(([, v]) => v);
  return found ? found.join(" ") : null;
}

/** Telefon, tablet ya da tarayıcı */
export async function webReport(): Promise<DeviceReport> {
  const ua = navigator.userAgent, touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPad kendini Mac diye tanıtır
  const [hint, ms, power] = await Promise.all([safe(() => nav.userAgentData?.getHighEntropyValues(["model", "platform", "platformVersion", "architecture", "bitness"])), latency(), battery()]);
  const ios = /iPhone|iPod/.test(ua) ? "iPhone" : /iPad/.test(ua) || touchMac ? "iPad" : "", android = /Android/.test(ua);
  const kind: DeviceInfo["kind"] = ios === "iPhone" || (android && /Mobile/.test(ua)) ? "phone" : ios || android ? "tablet" : "desktop";
  const windows = hint?.platform === "Windows" ? (parseInt(hint.platformVersion) >= 13 ? "Windows 11" : "Windows 10") : null; // tarayıcı 11'i 13 ve üstü sayıyla bildirir
  const system = windows ?? (ios ? `${ios === "iPad" ? "iPadOS" : "iOS"} ${(ua.match(/OS (\d+(?:_\d+)*)/)?.[1] ?? ua.match(/Version\/([\d.]+)/)?.[1] ?? "").replace(/_/g, ".")}`.trim()
    : android ? `Android ${hint?.platformVersion?.replace(/(\.0)+$/, "") || ua.match(/Android ([\d.]+)/)?.[1] || ""}`.trim() : hint?.platform || ua.match(/\(([^;)]+)/)?.[1] || "");
  const model = hint?.model || (android ? ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1].replace(/^K$/, "") : ios) || null;
  const type = nav.connection?.type;
  return {
    id: deviceId(), name: model || { phone: "Telefon", tablet: "Tablet", desktop: "Tarayıcı", laptop: "" }[kind], os: system, version: __APP_VERSION__, bits: Number(hint?.bitness) || null,
    cpu: "", cores: navigator.hardwareConcurrency || null, ram: nav.deviceMemory ? nav.deviceMemory * 1024 : null, startedAgo: performance.now(), errors: [],
    info: {
      source: "web", kind, model, browser: browserName(ua), arch: hint?.architecture ? `${hint.architecture}${hint.bitness === "64" ? "64" : ""}`.replace("x8664", "x64") : null, screen: screenSize(),
      ramAbout: true, ...power, latency: ms, net: type === "wifi" || type === "ethernet" || type === "cellular" ? type : null
    }
  };
}
