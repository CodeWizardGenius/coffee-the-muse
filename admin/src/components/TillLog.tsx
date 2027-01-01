import { useEffect, useMemo, useRef, useState } from "react";
import { History } from "lucide-react";
import { api, errorText } from "../api/client";
import { dayTitle, isoDay } from "../lib/audit";
import { clock } from "../lib/pos";
import { EVENT_GROUPS, eventDetail, eventIcon, eventText, typesOf } from "../lib/tillLog";
import { useTill } from "../lib/till";
import type { Person, TillEvent } from "../api/types";
import { nameWithRole } from "./nav";
import { Chip, Empty, Field, Loading, Notice, fmtDate } from "./ui";

const RESET_HOUR = 4; // kasa günü 04.00'te değişir (worker/src/pos.js)
const dayStart = (d: string, plus = 0) => { const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() + plus); t.setHours(RESET_HOUR); return t.getTime(); };
const EVERY_MS = 30_000;
/** Gece yarısından sonraki işlem önceki kasa gününe aittir */
const today = (ago = 0) => isoDay(ago, RESET_HOUR);

/** Kasadaki her hareket: sepet, adisyon, ödeme, ürün ve masa listesi. Süzme sunucuda yapılır. */
export function TillLog({ users }: { users: Person[] }) {
  const { state } = useTill();
  const [from, setFrom] = useState(today()); const [to, setTo] = useState(today());
  const [userId, setUserId] = useState(""); const [tableId, setTableId] = useState(""); const [productId, setProductId] = useState(""); const [kind, setKind] = useState("");
  const [rows, setRows] = useState<TillEvent[] | null>(null);
  const [next, setNext] = useState<{ ts: number; id: number } | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");

  const filter = useMemo(() => ({ from: from ? dayStart(from) : undefined, to: to ? dayStart(to, 1) - 1 : undefined, userId, tableId, productId, types: typesOf(kind) }), [from, to, userId, tableId, productId, kind]);
  useEffect(() => {
    let live = true;
    setBusy(true); setErr("");
    api.tillEvents(filter).then((r) => { if (live) { setRows(r.items); setNext(r.next); } }).catch((e) => { if (live) setErr(errorText(e)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [filter]);
  // Bugünün kayıtları açık kaldıkça kendiliğinden yenilenir; "Daha eskileri göster" kullanıldıysa liste yerinde kalır
  const paged = useRef(false);
  useEffect(() => {
    paged.current = false;
    if (to && to < today()) return;
    let live = true;
    const t = setInterval(() => { if (!document.hidden && !paged.current) api.tillEvents(filter).then((r) => { if (live && !paged.current) { setRows(r.items); setNext(r.next); } }).catch(() => {}); }, EVERY_MS);
    return () => { live = false; clearInterval(t); };
  }, [filter, to]);
  const more = async () => {
    paged.current = true;
    setBusy(true); setErr("");
    try { const r = await api.tillEvents({ ...filter, before: next }); setRows((old) => [...(old ?? []), ...r.items]); setNext(r.next); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  const days = useMemo(() => {
    const m = new Map<string, TillEvent[]>();
    for (const r of rows ?? []) { const d = dayTitle(r.ts); m.set(d, [...(m.get(d) ?? []), r]); }
    return [...m];
  }, [rows]);
  const categories = [...new Set(state?.products.map((p) => p.category))];
  const range = (label: string, a: string, b: string) => <Chip on={from === a && to === b} onClick={() => { setFrom(a); setTo(b); }}>{label}</Chip>;
  const pick = "field md:!w-52";

  return <div className="space-y-6">
    <div className="flex flex-wrap items-end gap-2">
      {range("Bugün", today(), today())}{range("Dün", today(1), today(1))}{range("Son 7 gün", today(6), today())}{range("Bu ay", `${today().slice(0, 8)}01`, today())}{range("Tüm zamanlar", "", "")}
      <Field label="Başlangıç"><input className="field !w-36 md:!w-44" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
      <Field label="Bitiş"><input className="field !w-36 md:!w-44" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
    </div>
    <div className="flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2">
      <select className={pick} aria-label="Kişi" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Herkes</option>{users.map((u) => <option key={u.id} value={u.id}>{nameWithRole(u)}</option>)}</select>
      <select className={pick} aria-label="Masa" value={tableId} onChange={(e) => setTableId(e.target.value)}><option value="">Bütün masalar</option><option value="quick">Hızlı satış</option>{state?.tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
      <select className={pick} aria-label="Ürün" value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">Bütün ürünler</option>{categories.map((c) => <optgroup key={c} label={c}>{state!.products.filter((p) => p.category === c).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select>
      <select className={pick} aria-label="İşlem türü" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Bütün işlemler</option>
        {EVENT_GROUPS.map((g) => <optgroup key={g.key} label={g.title}><option value={g.key}>{g.title}: hepsi</option>{Object.entries(g.types).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</optgroup>)}</select>
      {(userId || tableId || productId || kind) && <button className="btn-ghost" onClick={() => { setUserId(""); setTableId(""); setProductId(""); setKind(""); }}>Süzgeçleri temizle</button>}
    </div>
    {err && <Notice error>{err}</Notice>}
    {!rows && !err && <Loading />}
    <div className={`space-y-6 ${busy ? "opacity-60" : ""}`}>
      {days.map(([d, list]) => <section key={d}><h2 className="mb-2 text-base font-semibold">{d}</h2><div className="card !py-1">
        {list.map((r) => { const Icon = eventIcon(r.type), value = r.from && r.to ? `${r.from} → ${r.to}` : r.to || r.from; return (
          <div key={r.id} className="flex items-center gap-4 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10">
            <Icon size={20} className="shrink-0 opacity-60 max-md:hidden" aria-hidden="true" />
            <div className="min-w-0 flex-1"><b>{r.userName}</b> · {eventText(r)}<div className="text-sm opacity-70">{eventDetail(r)}</div></div>
            {value && <span className="max-w-[40%] rounded-lg bg-caramel/20 px-2 py-1 text-right font-semibold tabular-nums">{value}</span>}
            <span className="w-12 shrink-0 text-right text-sm tabular-nums opacity-70 md:w-14 md:text-base" title={`${fmtDate(r.ts)} · ${r.device}${r.account ? ` · ${r.account} hesabı açıkken` : ""}`}>{clock(r.ts)}</span>
          </div>); })}</div></section>)}
    </div>
    {rows && !rows.length && !busy && <Empty icon={History} title={next ? "Bu aralıkta henüz bulunamadı" : "Kayıt bulunamadı"} text={next ? "Daha eski kayıtlara bakmayı sürdürebilirsiniz." : "Tarihi ya da süzgeçleri değiştirip yeniden bakın."} />}
    {next && <button className="btn-ghost" disabled={busy} onClick={more}>{busy ? "Aranıyor…" : `Daha eskileri göster (${fmtDate(next.ts)} öncesi)`}</button>}
  </div>;
}
