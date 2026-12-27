// Cihazın durumunu açılışta ve 5 dakikada bir sunucuya yollar: bilgisayarda electron/device.cjs, telefon sürümünde deviceInfo.ts toplar.
// Cihazlar sayfası açıkken sunucu taze bilgi ister (reportNow, notifications.tsx'ten çağrılır).
import { api, ApiError } from "../api/client";
import type { DeviceReport } from "../api/types";
import { addScreenInfo, webReport } from "./deviceInfo";
import { PHONE } from "./phone";

const FIRST = 15_000, EVERY = 5 * 60_000, AGAIN = 25_000;
const bridge = () => (window as any).muse as { deviceReport?: (fresh: boolean) => Promise<DeviceReport | null>; deviceSent?: (errors: DeviceReport["errors"]) => void; deviceError?: (message: string) => void } | undefined;

// İnternet kesintisi ve sunucunun bilinen yanıtları program hatası değildir
const expected = (e: unknown) => e instanceof ApiError || (e instanceof TypeError && /fetch/i.test(e.message)) || (e instanceof DOMException && e.name === "AbortError");
window.addEventListener("error", (e) => { if (e.message && !e.message.startsWith("ResizeObserver") && !expected(e.error)) bridge()?.deviceError?.(`${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`); });
window.addEventListener("unhandledrejection", (e) => { if (!expected(e.reason)) bridge()?.deviceError?.(e.reason?.message || String(e.reason)); });

let last = 0, busy = false;
async function send(fresh = false) {
  if (busy) return;
  busy = true;
  try {
    const report = bridge()?.deviceReport ? await bridge()!.deviceReport!(fresh).then((r) => r && addScreenInfo(r)) : PHONE ? await webReport() : null;
    if (!report) return;
    await api.sendDevice(report);
    last = Date.now();
    bridge()?.deviceSent?.(report.errors);
  } catch { /* sonraki turda gider; hatalar bilgisayarda bekler */ } finally { busy = false; }
}

/** Sunucu istedi. Aynı istek birkaç yoklamada görünür, bir kez yollanır. */
export const reportNow = () => { if (Date.now() - last > AGAIN) send(true); };

export function startDeviceReports() {
  if (!bridge()?.deviceReport && !PHONE) return;
  // Telefonda uygulama arka plandayken çalışmaz: öne gelince süresi geçtiyse hemen yollanır
  const wake = () => { if (!document.hidden && last && Date.now() - last > EVERY) send(); };
  const first = setTimeout(send, FIRST), every = setInterval(() => { if (!PHONE || !document.hidden) send(); }, EVERY);
  document.addEventListener("visibilitychange", wake);
  return () => { clearTimeout(first); clearInterval(every); document.removeEventListener("visibilitychange", wake); };
}
