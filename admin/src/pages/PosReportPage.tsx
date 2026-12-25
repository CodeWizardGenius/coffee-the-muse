import { useCallback, useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { Field, fmtDate } from "../components/ui";
import { ask } from "../lib/dialog";
import { METHODS, tl } from "../lib/pos";
import type { PosReport } from "../api/types";

export const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });

export function PosReportPage() {
  const [today, setToday] = useState("");
  const [range, setRange] = useState({ from: "", to: "" }); // boş: sunucudaki bugün
  const [r, setR] = useState<PosReport | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { const x = await api.pos<PosReport>("report", range); setR(x); setErr(""); if (!range.from) setToday(x.to); }
    catch (e) { setErr(errorText(e)); }
  }, [range]);
  useEffect(() => { load(); }, [load]);

  const undo = async (o: PosReport["orders"][number]) => {
    const table = o.tableName !== "Hızlı satış";
    if (!(await ask(`${o.tableName} · ${tl(o.total)}\n\n${table ? "Adisyon masada yeniden açılsın mı? Alınan ödemeler silinir, yeniden girilmesi gerekir." : "Bu satış iptal edilsin mi? Rapordan çıkar ve geri alınamaz."}`, table ? "Yeniden aç" : "İptal et"))) return;
    try { await api.pos("undo", { id: o.id }); await load(); } catch (e) { setErr(errorText(e)); }
  };

  const preset = (label: string, from: string, to: string) => <button className={r?.from === from && r?.to === to ? "btn-primary" : "btn-ghost"} disabled={!today} onClick={() => setRange({ from, to })}>{label}</button>;
  return (
    <div className="space-y-6 pt-6">
      <div><h1 className="text-3xl">Satış Raporu</h1><p className="mt-2 opacity-80">Gün 04.00'te değişir; gece yarısından sonraki satış önceki güne yazılır.</p></div>
      <div className="flex flex-wrap items-end gap-3">
        {preset("Bugün", today, today)}{preset("Dün", today && shift(today, -1), today && shift(today, -1))}{preset("Son 7 gün", today && shift(today, -6), today)}{preset("Son 30 gün", today && shift(today, -29), today)}
        <Field label="Başlangıç"><input type="date" className="field" value={r?.from ?? ""} max={r?.to} onChange={(e) => e.target.value && setRange({ from: e.target.value, to: r!.to })} /></Field>
        <Field label="Bitiş"><input type="date" className="field" value={r?.to ?? ""} min={r?.from} onChange={(e) => e.target.value && setRange({ from: r!.from, to: e.target.value })} /></Field>
      </div>
      {err && <p role="alert" className="font-semibold text-red-600">{err}</p>}
      {!r ? !err && <p>Yükleniyor…</p> : <>
        <div className="grid gap-4 md:grid-cols-4">
          <Stat value={tl(r.total)} label="Satış" /><Stat value={String(r.count)} label="Adisyon" />
          <Stat value={tl(r.count ? Math.round(r.total / r.count) : 0)} label="Ortalama adisyon" /><Stat value={tl(r.discount + (r.reward ?? 0))} label="İndirim ve ikram" />
        </div>
        {r.openCount > 0 && <p className="card">Şu an <b>{r.openCount}</b> açık adisyon var, kalan <b>{tl(r.openDue)}</b>. Kapanınca rapora girer.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card"><h2 className="mb-3 text-xl">Ödeme türü</h2><Table rows={r.methods.map((m) => [`${METHODS[m.method]} (${m.n})`, tl(m.amount)])} /></div>
          <div className="card"><h2 className="mb-3 text-xl">{r.from === r.to ? "Saatlere göre" : "Günlere göre"}</h2>
            <Bars rows={r.from === r.to ? Array.from({ length: 24 }, (_, i) => (i + 4) % 24).filter((h) => r.hours[h]).map((h) => [`${String(h).padStart(2, "0")}.00`, r.hours[h]]) : Object.entries(r.days).sort().map(([d, v]) => [dayName(d), v])} /></div>
        </div>
        <div className="card"><h2 className="mb-3 text-xl">Ürünler</h2><p className="mb-2 text-sm opacity-70">Tutarlar indirimden öncedir.</p>
          <div className="max-h-96 overflow-auto"><Table rows={r.products.map((p) => [`${p.qty}× ${p.name}`, tl(p.amount)])} /></div></div>
        <div className="card"><h2 className="mb-3 text-xl">Kapanan adisyonlar</h2>
          {r.count > r.orders.length && <p className="mb-2 text-sm opacity-70">En yeni {r.orders.length} adisyon gösteriliyor.</p>}
          {r.orders.map((o) => <div key={o.id} className="flex flex-wrap items-center gap-3 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10">
            <div className="min-w-0 flex-1"><b>{o.tableName}</b> · {o.methods.map((m) => METHODS[m]).join(" + ") || "İkram"}<div className="text-sm opacity-70">{o.items}</div><div className="text-xs opacity-60">{fmtDate(o.closedAt)} · {o.closedBy}</div></div>
            <b>{tl(o.total)}</b>
            <button className="btn-ghost !px-3" onClick={() => undo(o)}><Undo2 size={18} /> Geri al</button></div>)}
          {!r.orders.length && <p className="opacity-70">Bu tarihlerde kapanan adisyon yok.</p>}
        </div>
      </>}
    </div>
  );
}

const Stat = ({ value, label }: { value: string; label: string }) => <div className="card"><div className="font-serif text-3xl">{value}</div>{label}</div>;
const Table = ({ rows }: { rows: [string, string][] }) => rows.length ? <>{rows.map(([a, b]) => <div key={a} className="flex justify-between gap-3 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><span className="min-w-0">{a}</span><b className="whitespace-nowrap">{b}</b></div>)}</> : <p className="opacity-70">Satış yok.</p>;
export function Bars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map(([, v]) => v));
  if (!rows.length) return <p className="opacity-70">Satış yok.</p>;
  return <div className="max-h-80 space-y-2 overflow-auto">{rows.map(([label, v]) => <div key={label} className="flex items-center gap-3 text-sm"><span className="w-24 shrink-0">{label}</span><div className="flex-1"><div className="h-5 rounded-r bg-caramel" style={{ width: `${(v / max) * 100}%` }} /></div><span className="w-20 shrink-0 text-right">{tl(v)}</span></div>)}</div>;
}
