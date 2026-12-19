import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText, fetchSiteJson } from "../api/client";
import type { ContentStatus } from "../api/types";

/** Bir içerik koleksiyonu için taslak/yayın akışı, kaydedilmemiş değişiklik takibi. */
export function useContent<T>(key: string, fallback: T, siteImport?: string) {
  const [data, setData] = useState<T>(fallback);
  const [status, setStatus] = useState<ContentStatus | "new">("new");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const fb = useRef(fallback);
  // Eksik alanlar varsayılanla tamamlanır; bozuk/eksik kayıt ekranı çökertmez.
  const merge = (v: unknown) => ({ ...(fb.current as object), ...(v as object) }) as T;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data: r, stale } = await api.getContent<T>(key);
        if (!live) return;
        setStale(stale);
        const rec = r.content;
        if (rec) { setData(merge(rec.draft ?? rec.published ?? fb.current)); setStatus(rec.status); }
        else if (siteImport) {
          try { setData(merge(await fetchSiteJson<T>(siteImport))); setDirty(true); setMessage("Sitedeki mevcut veri yüklendi. Kaydedip yayınlayın."); } catch { /* boş */ }
        }
      } catch (e) { if (live) setError(errorText(e)); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [key, siteImport]);

  // Kaydedilmemiş değişiklikle pencereyi kapatmaya karşı uyarı
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const update = useCallback((next: T | ((p: T) => T)) => { setData(next); setDirty(true); setMessage(""); }, []);
  const run = async (fn: () => Promise<any>, ok: string, st: ContentStatus) => {
    setError("");
    try {
      const r = await fn();
      setDirty(false); setStatus(st);
      setMessage(r?.queued ? "Çevrimdışı – bağlantı gelince kaydedilecek." : ok);
    } catch (e) { setError(errorText(e)); }
  };
  const save = () => run(() => api.saveDraft(key, data), "Taslak kaydedildi.", status === "published" ? "modified" : "draft");
  const publish = () => run(() => api.publish(key, data), "Yayınlandı. Site güncellendi.", "published");
  return { data, update, status, dirty, loading, stale, message, error, save, publish };
}
