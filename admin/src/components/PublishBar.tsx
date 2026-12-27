import { useEffect, type ReactNode } from "react";
import { CheckCircle2, Clock, Loader2, RefreshCw, Save, Send, WifiOff } from "lucide-react";
import { Loading, Notice, Pill } from "./ui";
import type { ContentStatus } from "../api/types";

export interface ContentState {
  status: ContentStatus | "new"; dirty: boolean; busy: boolean; loading: boolean; failed: boolean; stale: boolean;
  message: string; error: string; save: () => void; publish: () => void; reload: () => void;
}

/** İki kaydı tek "Yayınla" ile yönetir; yalnızca değişen gönderilir. */
export function combine(...list: ContentState[]): ContentState {
  const waiting = list.filter((x) => x.dirty || x.status === "draft" || x.status === "modified");
  const any = (k: "dirty" | "busy" | "loading" | "failed" | "stale") => list.some((x) => x[k]);
  const text = (k: "message" | "error") => [...new Set(list.map((x) => x[k]).filter(Boolean))].join(" ");
  const live = list.some((x) => x.status === "published" || x.status === "modified");
  return {
    status: waiting.length ? (live ? "modified" : "draft") : live ? "published" : "new",
    dirty: any("dirty"), busy: any("busy"), loading: any("loading"), failed: any("failed"), stale: any("stale"), message: text("message"), error: text("error"),
    save: () => list.filter((x) => x.dirty).forEach((x) => x.save()),
    publish: () => (waiting.length ? waiting : list).forEach((x) => x.publish()),
    reload: () => list.filter((x) => x.failed).forEach((x) => x.reload())
  };
}

/** Sitede yayınlanan bir içeriğin sayfası: başlık, durum ve Yayınla hep üsttedir. İçerik okunamadıysa düzenleme ve yayın kapalıdır. */
export function ContentPage({ title, sub, c, onPublish = c.publish, children }: { title: string; sub?: ReactNode; c: ContentState; onPublish?: () => void; children: ReactNode }) {
  const { dirty, busy, save } = c;
  const ready = !c.loading && !c.failed;
  useEffect(() => {
    (window as any).__museDirty = dirty;
    const h = () => { if (dirty && !busy) save(); };
    window.addEventListener("muse-save", h); // Ctrl+S
    return () => { (window as any).__museDirty = false; window.removeEventListener("muse-save", h); };
  }, [dirty, busy, save]);

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-4 mb-5 border-b border-espresso/10 bg-cream/95 px-4 py-3 md:-mx-6 md:px-6 backdrop-blur dark:border-cream/15 dark:bg-espresso/95">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-3xl">{title}</h1>
          {ready && (dirty ? <Pill tone="wait"><Clock size={14} /> Kaydedilmedi</Pill>
            : c.status === "published" ? <Pill tone="ok"><CheckCircle2 size={14} /> Sitede yayında</Pill>
            : c.status === "new" ? <Pill tone="plain">Buradan henüz yayınlanmadı</Pill>
            : <Pill tone="wait"><Clock size={14} /> Taslak kayıtlı, sitede değil</Pill>)}
          {c.stale && <span className="flex items-center gap-1 text-sm"><WifiOff size={16} /> Son kaydedilen bilgi gösteriliyor</span>}
          <span role="status" className="text-sm font-semibold text-green-700 dark:text-green-300">{c.message}</span>
          <div className="ml-auto flex gap-3">
            <button className="btn-ghost" disabled={!ready || busy || !dirty} onClick={save} title="Siteye çıkmaz, sonra devam edersiniz (Ctrl+S)"><Save size={18} /> Taslak kaydet</button>
            <button className="btn-primary" disabled={!ready || busy || (!dirty && c.status === "published")} onClick={onPublish}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />} Yayınla</button>
          </div>
        </div>
        {c.error && !c.failed && <div className="mt-3"><Notice error>{c.error}</Notice></div>}
      </div>
      {c.loading ? <Loading /> : c.failed ? (
        <div className="card space-y-4"><p className="text-lg"><b>Bilgiler okunamadı.</b> {c.error}</p><p className="opacity-80">Sitedeki içerik yanlışlıkla silinmesin diye düzenleme kapalı.</p>
          <button className="btn-primary" onClick={c.reload}><RefreshCw size={18} /> Yeniden dene</button></div>
      ) : <>{sub && <p className="mb-5 opacity-80">{sub}</p>}{children}</>}
    </div>
  );
}
