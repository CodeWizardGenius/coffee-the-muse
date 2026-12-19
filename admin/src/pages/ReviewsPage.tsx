import { useEffect, useState } from "react";
import { Star, Send, Trash2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { fmtDate } from "../components/ui";
import type { GReview } from "../api/types";

const QUICK = [
  "Güzel yorumunuz için çok teşekkür ederiz! Sizi tekrar aramızda görmekten mutluluk duyarız ☕",
  "Değerli geri bildiriminiz için teşekkür ederiz. Yaşadığınız olumsuzluk için özür dileriz; sizi tekrar ağırlamak isteriz.",
  "Teşekkür ederiz, afiyet olsun! Yine bekleriz."
];

export function ReviewsPage() {
  const [data, setData] = useState<{ rating: number | null; count: number | null; reviews: GReview[] } | null>(null);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState<"new" | "all">("new");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const load = () => api.reviews().then(setData).catch((e) => setErr(errorText(e)));
  useEffect(() => { load(); }, []);

  const send = async (r: GReview) => {
    const text = (drafts[r.id] || "").trim(); if (!text) return;
    if (!window.confirm(`Bu cevap Google'da HERKESE görünecek:\n\n"${text}"\n\nGönderilsin mi?`)) return;
    setErr(""); setMsg("");
    try { await api.reply(r.id, text); setMsg("Cevabınız Google'a gönderildi ✓"); setDrafts({ ...drafts, [r.id]: "" }); load(); }
    catch (e) { setErr(errorText(e)); }
  };
  const remove = async (r: GReview) => {
    if (!window.confirm("Cevabınız Google'dan silinsin mi?")) return;
    try { await api.deleteReply(r.id); load(); } catch (e) { setErr(errorText(e)); }
  };

  const list = (data?.reviews ?? []).filter((r) => filter === "all" || !r.reply);
  return (
    <div className="space-y-4 pt-6">
      <h1 className="text-3xl">Google yorumları</h1>
      {data?.rating && <p className="text-lg">Puan: <b>{data.rating.toFixed(1)}</b> · {data.count} yorum</p>}
      <div className="flex gap-3">
        <button className={filter === "new" ? "btn-primary" : "btn-ghost"} onClick={() => setFilter("new")}>Cevap bekleyenler ({data?.reviews.filter((r) => !r.reply).length ?? 0})</button>
        <button className={filter === "all" ? "btn-primary" : "btn-ghost"} onClick={() => setFilter("all")}>Hepsi</button>
      </div>
      {msg && <p className="font-semibold text-green-700 dark:text-green-300">{msg}</p>}
      {err && <p className="font-semibold text-red-600">{err}</p>}
      {list.map((r) => (
        <div key={r.id} className="card space-y-3">
          <div className="flex items-center gap-2"><b className="text-lg">{r.author}</b>
            <span className="flex text-caramel">{Array.from({ length: r.rating }, (_, n) => <Star key={n} size={18} fill="currentColor" />)}</span>
            <span className="ml-auto text-sm opacity-60">{r.time && fmtDate(Date.parse(r.time))}</span></div>
          {r.text ? <p>{r.text}</p> : <p className="italic opacity-60">(Yazısız puan)</p>}
          {r.reply ? (
            <div className="rounded-xl bg-caramel/15 p-3"><div className="mb-1 text-sm font-semibold">Sizin cevabınız</div><p>{r.reply.text}</p>
              <button className="btn-ghost mt-2" onClick={() => remove(r)}><Trash2 size={18} /> Cevabı sil</button></div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">{QUICK.map((t, n) => <button key={n} className="btn-ghost !py-2 text-sm" onClick={() => setDrafts({ ...drafts, [r.id]: t })}>Hazır cevap {n + 1}</button>)}</div>
              <textarea className="field" rows={3} placeholder="Cevabınızı yazın…" value={drafts[r.id] || ""} onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })} />
              <button className="btn-primary" disabled={!(drafts[r.id] || "").trim()} onClick={() => send(r)}><Send size={18} /> Google'a gönder</button>
            </div>
          )}
        </div>
      ))}
      {data && !list.length && <p className="text-lg">Cevap bekleyen yorum yok 🎉</p>}
    </div>
  );
}
