// Bilgisayarın durumunu (electron/device.cjs) açılışta ve 15 dakikada bir sunucuya yollar. Tarayıcıda çalışmaz.
import { api, ApiError } from "../api/client";
import type { DeviceReport } from "../api/types";

const FIRST = 30_000, EVERY = 15 * 60_000;
const bridge = () => (window as any).muse as { deviceReport?: () => Promise<DeviceReport | null>; deviceSent?: (errors: DeviceReport["errors"]) => void; deviceError?: (message: string) => void } | undefined;

// İnternet kesintisi ve sunucunun bilinen yanıtları program hatası değildir
const expected = (e: unknown) => e instanceof ApiError || (e instanceof TypeError && /fetch/i.test(e.message)) || (e instanceof DOMException && e.name === "AbortError");
window.addEventListener("error", (e) => { if (e.message && !e.message.startsWith("ResizeObserver") && !expected(e.error)) bridge()?.deviceError?.(`${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`); });
window.addEventListener("unhandledrejection", (e) => { if (!expected(e.reason)) bridge()?.deviceError?.(e.reason?.message || String(e.reason)); });

async function send() {
  try {
    const report = await bridge()?.deviceReport?.();
    if (!report) return;
    await api.sendDevice(report);
    bridge()?.deviceSent?.(report.errors);
  } catch { /* sonraki turda gider; hatalar bilgisayarda bekler */ }
}

export function startDeviceReports() {
  if (!bridge()?.deviceReport) return;
  const first = setTimeout(send, FIRST), every = setInterval(send, EVERY);
  return () => { clearTimeout(first); clearInterval(every); };
}
