import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Undo2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { CashCount } from "../components/CashCount";
import { Chip, Field, fmtDate } from "../components/ui";
import { ask } from "../lib/dialog";
import { METHODS, tl } from "../lib/pos";
import { useTill } from "../lib/till";
import type { PosLoss, PosReport } from "../api/types";

export const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });

const monthStart = (day: string, ago = 0) => { const d = new Date(`${day.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - ago); return d.toISOString().slice(0, 10); };
const LIVE_MS = 2000, MANY_DAYS = 62;
/** Uzun aralıkta çubuklar günlere değil aylara göredir. */
const byMonth = (days: Record<string, number>) => {
  const months: Record<string, number> = {};
  for (const [d, v] of Object.entries(days)) months[d.slice(0, 7)] = (months[d.slice(0, 7)] || 0) + v;
  return Object.entries(months).sort().map(([m, v]): [string, number] => [new Date(`${m}-01T12:00:00`).toLocaleDateString("tr-TR", { month: "long", year: "numeric" }), v]);
};

export function PosReportPage() {
  const [today, setToday] = useState("");
  const [range, setRange] = useState({ from: "", to: "" }); // boş: sunucudaki bugün
  const [r, setR] = useState<PosReport | null>(null);
  const [err, setErr] = useState("");
  const last = useRef(0); // geç gelen eski yanıt, yeni seçilen tarihlerin üzerine yazılmasın
  const load = useCallback(async () => {
    const n = ++last.current;
    try { const x = await api.pos<PosReport>("report", range); if (n === last.current) { setR(x); setErr(""); setToday(x.today); } }
    catch (e) { if (n === last.current) setErr(errorText(e)); }
  }, [range]);
  useEffect(() => { load(); }, [load]);
  // Bugünü içeren rapor kasayla birlikte ilerler
  const { state } = useTill();
  const live = !!r && r.to >= today, shown = useRef(state);
  useEffect(() => {
    if (!live) return;
    const again = () => { if (!document.hidden) load(); };
    const t = shown.current && shown.current !== state ? window.setTimeout(again, LIVE_MS) : 0;
    shown.current = state;
    document.addEventListener("visibilitychange", again);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", again); };
  }, [state, live, load]);

  const undo = async (o: PosReport["orders"][number]) => {
    const table = o.tableName !== "Hızlı satış";
    if (!(await ask(`${o.tableName} · ${tl(o.total)}\n\n${table ? "Adisyon masada yeniden açılsın mı? Alınan ödemeler silinir, yeniden girilmesi gerekir." : "Bu satış iptal edilsin mi? Rapordan çıkar ve geri alınamaz."}`, table ? "Yeniden aç" : "İptal et"))) return;
    try { await api.pos("undo", { id: o.id }); await load(); } catch (e) { setErr(errorText(e)); }
  };

  const preset = (label: string, from: string, to: string) => <Chip on={r?.from === from && r?.to === to} onClick={() => setRange({ from, to })}>{label}</Chip>;
  const months = !!r && shift(r.from, MANY_DAYS) < r.to;
  return (
    <div className="space-y-6 pt-6">
      <div><h1 className="text-4xl">Satış Raporu</h1><p className="mt-2 opacity-80">Gün 04.00'te değişir; gece yarısından sonraki satış önceki güne yazılır.</p></div>
      <div className="flex flex-wrap items-end gap-2">
        {today && <>
          {preset("Bugün", today, today)}{preset("Dün", shift(today, -1), shift(today, -1))}{preset("Son 7 gün", shift(today, -6), today)}{preset("Son 30 gün", shift(today, -29), today)}
          {preset("Bu ay", monthStart(today), today)}{preset("Geçen ay", monthStart(today, 1), shift(monthStart(today), -1))}
          {preset("Bu yıl", `${today.slice(0, 4)}-01-01`, today)}{preset("Geçen yıl", `${Number(today.slice(0, 4)) - 1}-01-01`, `${Number(today.slice(0, 4)) - 1}-12-31`)}
        </>}
        <Field label="Başlangıç"><input type="date" className="field" value={r?.from ?? ""} max={r?.to} onChange={(e) => e.target.value && setRange({ from: e.target.value, to: r!.to })} /></Field>
        <Field label="Bitiş"><input type="date" className="field" value={r?.to ?? ""} min={r?.from} onChange={(e) => e.target.value && setRange({ from: r!.from, to: e.target.value })} /></Field>
      </div>
      {err && <p role="alert" className="font-semibold text-red-600">{err}</p>}
      {!r ? !err && <p>Yükleniyor…</p> : <>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4 [&>:first-child]:max-md:col-span-2 [&>:last-child]:max-md:col-span-2">
          <Stat value={tl(r.total)} label="Satış" /><Stat value={r.count.toLocaleString("tr-TR")} label="Adisyon" />
          <Stat value={tl(r.count ? Math.round(r.total / r.count) : 0)} label="Ortalama adisyon" /><Stat value={tl(r.discount + r.reward + r.gift)} label="İndirim ve ikram" />
        </div>
        {r.openCount > 0 && <p className="card">Şu an <b>{r.openCount}</b> açık adisyon var, kalan <b>{tl(r.openDue)}</b>. Kapanınca rapora girer.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card"><h2 className="mb-4 text-2xl">Ödeme türü</h2><Table rows={r.methods.map((m) => [`${METHODS[m.method]} (${m.n})`, tl(m.amount)])} /></div>
          <div className="card"><h2 className="mb-4 text-2xl">{r.from === r.to ? "Saatlere göre" : months ? "Aylara göre" : "Günlere göre"}</h2>
            <Bars rows={r.from === r.to ? Array.from({ length: 24 }, (_, i) => (i + 4) % 24).filter((h) => r.hours[h]).map((h) => [`${String(h).padStart(2, "0")}.00`, r.hours[h]]) : months ? byMonth(r.days) : Object.entries(r.days).sort().map(([d, v]) => [dayName(d), v])} /></div>
        </div>
        <CashCount report={r} onSaved={load} onDay={(day) => setRange({ from: day, to: day })} />
        <div className="card"><h2 className="mb-4 text-2xl">Silme, indirim ve ikram</h2><p className="mb-2 text-sm opacity-70">Kaydedildikten sonra silinen ürünler, verilen indirimler, ikram edilen ürünler ve %100 indirimle kapanan adisyonlar. Muse Kart ikramları burada yoktur.</p>
          <Losses rows={r.losses ?? []} /></div>
        <div className="card"><h2 className="mb-4 text-2xl">Ürünler</h2><p className="mb-2 text-sm opacity-70">Tutarlar indirimden öncedir.</p>
          <div className="max-h-96 overflow-auto"><Table rows={r.products.map((p) => [`${p.qty}× ${p.name}`, tl(p.amount)])} /></div></div>
        <div className="card"><h2 className="mb-4 text-2xl">Kapanan adisyonlar</h2>
          {r.count > r.orders.length && <p className="mb-2 text-sm opacity-70">En yeni {r.orders.length} adisyon gösteriliyor.</p>}
          {r.orders.map((o) => <div key={o.id} className="flex flex-wrap items-center gap-2 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10">
            <div className="min-w-0 flex-1"><b>{o.tableName}</b> · {o.methods.map((m) => METHODS[m]).join(" + ") || "İkram"}<div className="text-sm opacity-70">{o.items}</div><div className="text-sm opacity-60">{fmtDate(o.closedAt)} · {o.closedBy}</div></div>
            <b>{tl(o.total)}</b>
            <button className="btn-ghost" onClick={() => undo(o)}><Undo2 size={18} /> Geri al</button></div>)}
          {!r.orders.length && <p className="opacity-70">Bu tarihlerde kapanan adisyon yok.</p>}
        </div>
      </>}
    </div>
  );
}

const Stat = ({ value, label }: { value: string; label: string }) => <div className="card"><div className="text-2xl font-semibold">{value}</div>{label}</div>;
const Table = ({ rows }: { rows: [string, string][] }) => rows.length ? <>{rows.map(([a, b]) => <div key={a} className="flex justify-between gap-4 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><span className="min-w-0">{a}</span><b className="whitespace-nowrap">{b}</b></div>)}</> : <p className="opacity-70">Satış yok.</p>;
/** Sütun → içindeki türler ve sayıldıkları birim */
const KINDS: Record<string, [string, Partial<Record<PosLoss["kind"], string>>]> = { remove: ["Silinen", { remove: "adet" }], discount: ["İndirim", { discount: "adisyon" }], free: ["İkram", { free: "adisyon", gift: "ürün" }] };
/** Çalışan başına bir satır, altında nedenleri */
function Losses({ rows }: { rows: PosLoss[] }) {
  if (!rows.length) return <p className="opacity-70">Bu tarihlerde silme, indirim ya da ikram yok.</p>;
  const kinds = Object.keys(KINDS);
  const sum = (list: PosLoss[]) => list.reduce((s, l) => s + l.amount, 0);
  const inKind = (list: PosLoss[], k: string) => list.filter((l) => l.kind in KINDS[k][1]);
  const units = (list: PosLoss[], k: string) => Object.entries(KINDS[k][1]).map(([kind, unit]) => [list.reduce((n, l) => n + (l.kind === kind ? l.n : 0), 0), unit] as const).filter(([n]) => n).map(([n, unit]) => `${n} ${unit}`).join(", ");
  const reasons = (list: PosLoss[]) => { const m: Record<string, number> = {}; for (const l of list) { const why = l.reason || "neden yazılmadı"; m[why] = (m[why] || 0) + l.n; } return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([why, n]) => `${why} (${n})`).join(", "); };
  const people = [...new Set(rows.map((l) => l.uid))].map((uid) => { const list = rows.filter((l) => l.uid === uid); return { uid, name: list[0].name || "Kim yaptığı bilinmiyor", list, total: sum(list) }; }).sort((a, b) => b.total - a.total);
  return <table className="w-full text-left"><thead><tr className="text-sm opacity-70"><th className="py-1 font-semibold">Çalışan</th>{kinds.map((k) => <th key={k} className="py-1 pl-2 text-right font-semibold">{KINDS[k][0]}</th>)}</tr></thead>
    <tbody>{people.map((p) => <Fragment key={p.uid}>
      <tr className="border-t border-espresso/10 align-top dark:border-cream/10"><th className="break-words pt-2 font-semibold">{p.name}</th>
        {kinds.map((k) => { const list = inKind(p.list, k); return <td key={k} className="pl-2 pt-2 text-right">{list.length ? <><b className="whitespace-nowrap">{tl(sum(list))}</b><span className="block text-sm opacity-60">{units(list, k)}</span></> : <span className="opacity-40">–</span>}</td>; })}</tr>
      <tr><td colSpan={4} className="pb-2 pt-1 text-sm opacity-70">{kinds.map((k) => { const list = inKind(p.list, k); return list.length > 0 && <div key={k}>{KINDS[k][0]}: {reasons(list)}</div>; })}</td></tr>
    </Fragment>)}</tbody></table>;
}
export function Bars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map(([, v]) => v));
  if (!rows.length) return <p className="opacity-70">Satış yok.</p>;
  return <div className="max-h-80 space-y-2 overflow-auto">{rows.map(([label, v]) => <div key={label} className="flex items-center gap-4 text-sm"><span className="w-24 shrink-0">{label}</span><div className="flex-1"><div className="h-6 rounded-r bg-caramel" style={{ width: `${(v / max) * 100}%` }} /></div><span className="w-20 shrink-0 text-right">{tl(v)}</span></div>)}</div>;
}
