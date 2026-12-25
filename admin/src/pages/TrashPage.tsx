import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Coffee, Image, Megaphone, Trash2, Undo2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { Empty, Loading, Notice, PageHead } from "../components/ui";
import { Thumb } from "../components/Thumb";
import { CONTENT_NAMES } from "../lib/audit";
import { fmtDay } from "../lib/pos";
import type { TrashRow } from "../api/types";

const KEEP_DAYS = 30; // worker/src/admin.js > TRASH_DAYS
const PAGES: Record<string, string> = { menu: "/menu", "menu-category": "/menu", gallery: "/galeri", announcements: "/duyurular" };
const ICONS = { gallery: Image, announcements: Megaphone } as Record<string, typeof Image>;

export function TrashPage() {
  const nav = useNavigate();
  const [rows, setRows] = useState<TrashRow[] | null>(null);
  const [done, setDone] = useState<{ text: string; page?: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState("");
  const load = () => api.trashList().then((r) => setRows(r.items));
  useEffect(() => { load().catch((e) => setErr(errorText(e))); }, []);

  // Geri alınan kayıt, ilgili koleksiyonun taslağına eklenir; yayınlamak için ilgili ekrandan Yayınla'ya basılır.
  const restore = async (row: TrashRow) => {
    if (busy) return;
    setBusy(row.id); setErr(""); setDone(null);
    try { await (api as any).restoreAndMerge(row); setDone({ text: `${row.label || "Kayıt"} taslağa geri alındı. Sitede görünmesi için sayfasında Yayınla'ya basın.`, page: PAGES[row.collection] }); await load(); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(""); }
  };
  return (
    <div className="space-y-5 pt-6">
      <PageHead title="Çöp Kutusu" sub={`Silinen ürün, fotoğraf ve duyurular ${KEEP_DAYS} gün burada durur, sonra kalıcı silinir.`} />
      {err && <Notice error>{err}</Notice>}
      {done && <Notice><span className="flex flex-wrap items-center gap-3">{done.text}{done.page && <button className="font-bold underline underline-offset-4" onClick={() => nav(done.page!)}>Sayfayı aç</button>}</span></Notice>}
      {!rows && !err && <Loading />}
      {rows && rows.length > 0 && <div className="card !py-1">{rows.map((r) => {
        const p = r.payload as { src?: string; image?: string } | null, left = Math.max(0, Math.ceil((r.deleted_at + KEEP_DAYS * 86400000 - Date.now()) / 86400000));
        return <div key={r.id} className="flex items-center gap-3 border-b border-espresso/10 py-3 last:border-0 dark:border-cream/10">
          <Thumb src={p?.src || p?.image} icon={ICONS[r.collection] ?? Coffee} />
          <div className="min-w-0 flex-1"><b className="text-lg">{r.label || "(adsız)"}</b><div className="text-sm opacity-70">{CONTENT_NAMES[r.collection] ?? r.collection} · {r.deleted_by}, {fmtDay(r.deleted_at)} sildi · {left} gün sonra kalıcı silinir</div></div>
          <button className="btn-ghost" disabled={!!busy} onClick={() => restore(r)}><Undo2 size={18} /> {busy === r.id ? "Alınıyor…" : "Geri al"}</button></div>;
      })}</div>}
      {rows && !rows.length && <Empty icon={Trash2} title="Çöp kutusu boş" text="Yanlışlıkla sildiğiniz bir şey olursa buradan geri alırsınız." />}
    </div>
  );
}
