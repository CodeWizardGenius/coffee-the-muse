/* Telefon sürümü: aynı uygulama, tarayıcıda sunucunun /yonetim/ adresinden açılır (npm run phone, worker/public).
   Dar ekran düzeni genişliğe bağlıdır; buradaki ayrım yalnızca masaüstüne özgü işler içindir (PIN ayarı, yazdırma, YouTube, Windows bildirimi). */
export const PHONE = import.meta.env.MODE === "phone";

const CHECK_MS = 60_000, EVERY_MS = 30 * 60_000;

/** Ana ekrandaki uygulama günlerce kapanmayabilir: öne geldiğinde yeni sürüme bakılır, yarım iş yoksa sayfa yenilenir. */
export function watchPhoneUpdates() {
  if (!PHONE) return;
  let last = Date.now();
  const check = async () => {
    if (document.hidden || Date.now() - last < CHECK_MS) return;
    last = Date.now();
    try {
      const next = (await (await fetch("./", { cache: "no-cache" })).text()).match(/assets\/index-[\w-]+\.js/)?.[0];
      const now = document.querySelector('script[type="module"]')?.getAttribute("src");
      if (next && now && !now.endsWith(next) && !(window as any).__museDirty && (window as any).__museCanRestart()) location.reload();
    } catch { /* internet yok; sonra yeniden bakılır */ }
  };
  document.addEventListener("visibilitychange", check);
  setInterval(check, EVERY_MS);
}
