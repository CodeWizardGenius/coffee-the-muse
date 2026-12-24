import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Home, RotateCw } from "lucide-react";

const HOME = "https://www.youtube.com/";
const bridge = (window as any).muse as { youtube?: string | null } | undefined;
// Otomatik güncelleme çalan videoyu kestiyse kaldığı yer (electron/updater.cjs). Bir kez kullanılır.
let resume = bridge?.youtube || null;
export const hasResume = () => !!resume;

const RING_MS = 1800; // masa çağrısı zili bu sürede biter

/** Bir kez açıldıktan sonra başka sayfaya geçilse de kapanmaz, yalnızca gizlenir; böylece müzik sürer.
    Güvenlik ayarları ve gidilebilecek adresler electron/youtube.cjs, reklam engelleme electron/youtube-preload.cjs içindedir. */
export function YouTube({ visible }: { visible: boolean }) {
  const view = useRef<any>(null);
  const [src] = useState(resume ?? HOME);
  const [nav, setNav] = useState({ back: false, forward: false });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    resume = null;
    const el = view.current;
    if (!el || !bridge) return;
    let ready = false, timer = 0;
    const onReady = () => { ready = true; };
    const moved = () => setNav({ back: el.canGoBack(), forward: el.canGoForward() });
    const loaded = () => { setFailed(false); moved(); };
    const fail = (e: any) => { if (e.isMainFrame && e.errorCode !== -3) setFailed(true); }; // -3: yeni sayfaya geçildi
    const gone = () => setFailed(true);
    // Masa çağrısı çalarken video kısa süre susar
    const ring = () => {
      if (!ready) return;
      el.setAudioMuted(true);
      clearTimeout(timer);
      timer = window.setTimeout(() => el.setAudioMuted(false), RING_MS);
    };
    el.addEventListener("dom-ready", onReady);
    el.addEventListener("did-navigate", loaded);
    el.addEventListener("did-navigate-in-page", moved);
    el.addEventListener("did-fail-load", fail);
    el.addEventListener("render-process-gone", gone);
    window.addEventListener("muse-ring", ring);
    return () => { clearTimeout(timer); window.removeEventListener("muse-ring", ring); };
  }, []);

  const go = (url: string) => { setFailed(false); view.current.loadURL(url).catch(() => {}); };
  const btn = "btn-ghost !min-h-[40px] !px-3 !py-2";
  return (
    <div className={`absolute inset-0 flex flex-col bg-cream dark:bg-espresso ${visible ? "" : "invisible"}`}>
      {!bridge ? <p className="p-6">YouTube yalnızca masaüstü uygulamasında açılır.</p> : <>
        <div className="flex shrink-0 items-center gap-2 px-6 py-2">
          <button className={btn} disabled={!nav.back} onClick={() => view.current.goBack()} aria-label="Geri" title="Geri"><ArrowLeft size={20} /></button>
          <button className={btn} disabled={!nav.forward} onClick={() => view.current.goForward()} aria-label="İleri" title="İleri"><ArrowRight size={20} /></button>
          <button className={btn} onClick={() => (failed ? go(HOME) : view.current.reload())} aria-label="Yenile" title="Yenile"><RotateCw size={20} /></button>
          <button className={btn} onClick={() => go(HOME)}><Home size={20} /> YouTube ana sayfası</button>
        </div>
        <div className="relative min-h-0 flex-1">
          <webview ref={view} src={src} partition="persist:youtube" className="absolute inset-0 flex" {...({ allowpopups: "true" } as object)} />
          {failed && (
            <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-cream dark:bg-espresso">
              <p className="text-lg">YouTube açılamadı. İnternet bağlantısını kontrol edin.</p>
              <button className="btn-primary" onClick={() => go(HOME)}>Tekrar dene</button>
            </div>
          )}
        </div>
      </>}
    </div>
  );
}
