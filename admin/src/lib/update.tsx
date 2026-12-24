import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { ask } from "./dialog";

/* Kurulum electron/updater.cjs içindedir. Burada yeni sürüm haberi gösterilir ve yeniden başlatmanın güvenli olup olmadığı söylenir. */
const bridge = () => (window as any).muse as { onUpdateReady?: (cb: (version: string | null) => void) => () => void; installUpdate?: () => void } | undefined;

/** Yeniden başlatınca kaybolacak yazı var mı? (kaydedilmemiş sayfa, Google menüsü düzenlemesi, yarım yorum cevabı) */
const unsaved = () => {
  if (!window.dispatchEvent(new Event("beforeunload", { cancelable: true })) || (window as any).__museGoogleMenuKept) return true;
  try { return Object.keys(JSON.parse(sessionStorage.getItem("muse-review-drafts") || "{}")).length > 0; } catch { return false; }
};

// Her form "kaydedilmedi" diye haber vermez; yakın zamanda bir şey yazıldıysa yarım kalmış olabilir.
const TYPING_WAIT = 10 * 60 * 1000;
let lastTyped = -Infinity;
window.addEventListener("input", () => { lastTyped = performance.now(); }, true);

/** Kimse başında değilken kendiliğinden yeniden başlatılabilir mi? */
(window as any).__museCanRestart = () => !unsaved() && !document.querySelector('[aria-modal="true"]') && performance.now() - lastTyped > TYPING_WAIT;

export function UpdateBar() {
  const [version, setVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => bridge()?.onUpdateReady?.(setVersion), []);
  if (!version) return null;
  const install = async () => {
    if (unsaved() && !(await ask("Kaydedilmemiş değişiklikler var; güncellerseniz kaybolur. Yine de güncellensin mi?", "Güncelle"))) return;
    setBusy(true);
    bridge()?.installUpdate?.();
    setTimeout(() => setBusy(false), 20000); // kurulum başlayamadıysa düğme geri gelsin
  };
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-caramel px-6 py-2 font-medium text-espresso">
      <span className="flex items-center gap-2"><Download size={18} /> {busy ? "Güncelleniyor, uygulama birazdan yeniden açılacak…" : `Yeni sürüm hazır (${version}). Uygulama kullanılmadığında kendiliğinden kurulur.`}</span>
      {!busy && <button className="rounded-lg bg-espresso px-4 py-2 font-semibold text-cream hover:brightness-125" onClick={install}>Şimdi güncelle</button>}
    </div>
  );
}
