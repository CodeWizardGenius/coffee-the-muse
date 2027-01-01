import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, History, Home, RotateCw, Trash2, X, Youtube } from "lucide-react";
import { dayTitle } from "../lib/audit";
import { ask, tell } from "../lib/dialog";
import { Thumb } from "./Thumb";
import { SearchBox } from "./ui";

const HOME = "https://www.youtube.com/";
type Video = { id: string; title: string; channel: string; at: number };
const bridge = (window as any).muse as {
  youtube?: string | null;
  onYoutubeHistory: (cb: (list: Video[]) => void) => () => void;
  youtubeForget: (id?: string) => Promise<void>;
} | undefined;
// Otomatik güncelleme çalan videoyu kestiyse kaldığı yer (electron/updater.cjs). Bir kez kullanılır.
let resume = bridge?.youtube || null;
export const hasResume = () => !!resume;

const RING_MS = 1800; // masa çağrısı zili bu sürede biter
const STEP = 100; // geçmişte bir kerede gösterilen video
/** Aramada büyük-küçük harf, aksan ve ı/i ayrımı olmasın (şarkı adları her dilde). */
const fold = (s: string) => s.toLocaleLowerCase("tr").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Bu bilgisayarda çalınan videolar; kaydı electron/youtube.cjs tutar. */
function HistoryPanel({ play, close }: { play: (id: string) => void; close: () => void }) {
  const [list, setList] = useState<Video[] | null>(null);
  const [q, setQ] = useState("");
  const [count, setCount] = useState(STEP);
  useEffect(() => bridge!.onYoutubeHistory(setList), []);
  const found = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return (list ?? []).filter((v) => { const text = fold(`${v.title} ${v.channel}`); return words.every((w) => text.includes(w)); });
  }, [list, q]);
  const days = useMemo(() => {
    const m = new Map<string, Video[]>();
    for (const v of found.slice(0, count)) { const d = dayTitle(v.at); m.set(d, [...(m.get(d) ?? []), v]); }
    return [...m];
  }, [found, count]);
  const forget = (id?: string) => { bridge!.youtubeForget(id).catch(() => tell("Geçmişten silinemedi. Tekrar deneyin.")); };
  const icon = "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg opacity-60 hover:bg-espresso/5 hover:opacity-100 dark:hover:bg-cream/10";
  return (
    <aside aria-label="YouTube geçmişi" className="flex w-96 max-w-[50%] shrink-0 flex-col border-l border-t border-espresso/10 dark:border-cream/15">
      <div className="flex items-center gap-1 py-2 pl-4 pr-2">
        <h2 className="mr-auto text-xl">Geçmiş</h2>
        {!!list?.length && <button className={icon} onClick={async () => { if (await ask("YouTube geçmişinin tamamı silinsin mi?\n\nGeri alınamaz.", "Sil")) forget(); }} aria-label="Geçmişin tamamını sil" title="Geçmişin tamamını sil"><Trash2 size={18} /></button>}
        <button className={icon} onClick={close} aria-label="Geçmişi kapat" title="Kapat"><X size={20} /></button>
      </div>
      {!!list?.length && <div className="flex px-4 pb-2"><SearchBox value={q} onChange={(v) => { setQ(v); setCount(STEP); }} placeholder="Geçmişte ara" /></div>}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {list && !found.length && <p className="px-2 py-4 opacity-80">{list.length ? "Aramaya uyan video yok." : "Henüz video yok. Çalınan videolar burada görünür."}</p>}
        {days.map(([day, videos]) => <section key={day}>
          <h3 className="px-2 pb-1 pt-3 font-sans text-sm font-semibold opacity-70">{day}</h3>
          <ul>{videos.map((v) => <li key={v.id} className="flex items-center">
            <button className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-espresso/5 dark:hover:bg-cream/10" onClick={() => play(v.id)} title={v.title}>
              <Thumb src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} icon={Youtube} className="h-[54px] w-24" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words font-medium leading-snug">{v.title}</span>
                <span className="block truncate text-sm opacity-70">{new Date(v.at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}{v.channel && ` · ${v.channel}`}</span>
              </span>
            </button>
            <button className={icon} onClick={() => forget(v.id)} aria-label={`Geçmişten sil: ${v.title}`} title="Geçmişten sil"><X size={18} /></button>
          </li>)}</ul>
        </section>)}
        {found.length > count && <button className="btn-ghost mx-2 mt-3" onClick={() => setCount(count + STEP)}>Daha eskileri göster</button>}
      </div>
    </aside>
  );
}

/** Bir kez açıldıktan sonra başka sayfaya geçilse de kapanmaz, yalnızca gizlenir; böylece müzik sürer.
    Güvenlik ayarları ve gidilebilecek adresler electron/youtube.cjs, reklam engelleme electron/youtube-preload.cjs içindedir. */
export function YouTube({ visible }: { visible: boolean }) {
  const view = useRef<any>(null);
  const [src] = useState(resume ?? HOME);
  const [nav, setNav] = useState({ back: false, forward: false });
  const [failed, setFailed] = useState(false);
  const [history, setHistory] = useState(false);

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
          <button className={`${btn} ml-auto ${history ? "bg-espresso/10 dark:bg-cream/15" : ""}`} aria-expanded={history} onClick={() => setHistory(!history)}><History size={20} /> Geçmiş</button>
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="relative min-w-0 flex-1">
            <webview ref={view} src={src} partition="persist:youtube" className="absolute inset-0 flex" {...({ allowpopups: "true" } as object)} />
            {failed && (
              <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-cream dark:bg-espresso">
                <p className="text-lg">YouTube açılamadı. İnternet bağlantısını kontrol edin.</p>
                <button className="btn-primary" onClick={() => go(HOME)}>Tekrar dene</button>
              </div>
            )}
          </div>
          {history && <HistoryPanel play={(id) => go(`https://www.youtube.com/watch?v=${id}`)} close={() => setHistory(false)} />}
        </div>
      </>}
    </div>
  );
}
