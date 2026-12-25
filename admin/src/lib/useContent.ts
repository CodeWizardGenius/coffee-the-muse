import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText, fetchSiteJson } from "../api/client";
import type { ContentStatus } from "../api/types";

/** Bir içerik koleksiyonu için taslak/yayın akışı, kaydedilmemiş değişiklik takibi. */
export function useContent<T>(key: string, fallback: T, siteImport?: string) {
  const [data, setData] = useState<T>(fallback);
  const [status, setStatus] = useState<ContentStatus | "new">("new");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false); // okunamadı: boş ekran yayınlanıp sitedekini silmesin
  const [stale, setStale] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const fb = useRef(fallback);
  const edits = useRef(0);
  // Eksik alanlar varsayılanla tamamlanır; bozuk/eksik kayıt ekranı çökertmez.
  const merge = (v: unknown) => ({ ...(fb.current as object), ...(v as object) }) as T;

  useEffect(() => {
    let live = true;
    setLoading(true); setFailed(false); setError("");
    (async () => {
      try {
        const { data: r, stale } = await api.getContent<T>(key);
        const rec = r.content;
        // Uygulamadan henüz yayın yapılmadıysa sitenin kendi verisi
        const value = rec ? rec.draft ?? rec.published ?? fb.current : siteImport ? await fetchSiteJson<T>(siteImport) : fb.current;
        if (!live) return;
        setStale(stale); setData(merge(value)); setStatus(rec?.status ?? "new");
      } catch (e) { if (live) { setError(errorText(e)); setFailed(true); } }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [key, siteImport, attempt]);

  // Kaydedilmemiş değişiklikle pencereyi kapatmaya karşı uyarı
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const update = useCallback((next: T | ((p: T) => T)) => { edits.current++; setData(next); setDirty(true); setMessage(""); }, []);
  const run = async (fn: () => Promise<any>, ok: string, st: ContentStatus) => {
    if (busy) return;
    const at = edits.current;
    setBusy(true); setError(""); setMessage("");
    try {
      const r = await fn();
      if (edits.current === at) setDirty(false); // kaydedilirken yazılanlar kaydedilmiş sayılmaz
      setStatus(st);
      setMessage(r?.queued ? "Çevrimdışı – bağlantı gelince kaydedilecek." : ok);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  };
  const save = () => run(() => api.saveDraft(key, data), "Taslak kaydedildi.", status === "published" || status === "modified" ? "modified" : "draft");
  const publish = () => run(() => api.publish(key, data), "Yayınlandı, sitede güncel ✓", "published");
  return { data, update, status, dirty, busy, loading, failed, stale, message, error, save, publish, reload: () => setAttempt((n) => n + 1) };
}
