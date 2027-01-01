import { useState } from "react";
import { Calculator } from "lucide-react";
import { api, errorText } from "../api/client";
import { parseTl, tl } from "../lib/pos";
import type { PosCount, PosReport } from "../api/types";
import { Field, fmtDate, Modal, Notice, Pill } from "./ui";

const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" });
const write = (kurus: number | null) => (kurus === null ? "" : String(kurus / 100).replace(".", ","));
/** Sayılan − beklenen */
const Gap = ({ value }: { value: number }) => <Pill tone={!value ? "ok" : value < 0 ? "bad" : "wait"}>{!value ? "Tutuyor" : `${tl(Math.abs(value))} ${value < 0 ? "eksik" : "fazla"}`}</Pill>;
/** Ad, sayılan, beklenen; yazılmayan alan listede yoktur */
const parts = (c: PosCount) => ([["Nakit", c.cash, c.opening + c.sysCash], ["Kart", c.card, c.sysCard], ["Z raporu", c.z, c.sysTotal]] as [string, number | null, number][])
  .filter((p): p is [string, number, number] => p[1] !== null);

/** Gün sonu: kasada, POS cihazında ve Z raporunda çıkan tutar ile satışların karşılaştırması. Günü kilitlemez, düzeltilebilir. */
export function CashCount({ report: r, onSaved, onDay }: { report: PosReport; onSaved: () => void; onDay: (day: string) => void }) {
  const [open, setOpen] = useState(false);
  const one = r.from === r.to, count = one ? r.counts[0] : undefined;
  const now = { cash: r.methods.find((m) => m.method === "cash")?.amount ?? 0, card: r.methods.find((m) => m.method === "card")?.amount ?? 0 };
  const moved = count && (count.sysCash !== now.cash || count.sysCard !== now.card || count.sysTotal !== r.total);
  return <div className="card">
    <div className="mb-4 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-2xl">Gün sonu kasa sayımı</h2>
      {one && <button className={count ? "btn-ghost" : "btn-primary"} onClick={() => setOpen(true)}><Calculator size={18} /> {count ? "Düzelt" : "Kasayı say"}</button>}</div>
    {one && !count && <p>Bu gün henüz sayılmadı. Beklenen satış: nakit <b>{tl(now.cash)}</b>, kart <b>{tl(now.card)}</b>.</p>}
    {count && <>
      <div className="divide-y divide-espresso/10 dark:divide-cream/10">{parts(count).map(([name, value, expected]) => <div key={name} className="flex items-center gap-4 py-2">
        <b className="w-14 shrink-0 md:w-24">{name}</b><span className="min-w-0 flex-1">{tl(value)}<span className="block text-sm opacity-70">Beklenen {tl(expected)}{name === "Nakit" && count.opening > 0 && ` (${tl(count.opening)} güne başlarken vardı)`}</span></span><Gap value={value - expected} />
      </div>)}</div>
      {count.note && <p className="mt-2">Not: {count.note}</p>}
      <p className="mt-2 text-sm opacity-70">{fmtDate(count.ts)} · {count.userName}</p>
      {moved && <div className="mt-4"><Notice error>Sayımdan sonra bu günün satışları değişti: şimdi nakit {tl(now.cash)}, kart {tl(now.card)}, toplam {tl(r.total)}. "Düzelt" ile yeniden kaydedin.</Notice></div>}
    </>}
    {!one && (r.counts.length ? <>
      <p className="mb-2 text-sm opacity-70">Satış olan {Object.keys(r.days).length} günün {r.counts.filter((c) => c.day in r.days).length} tanesi sayıldı. Ayrıntısı için güne dokunun.</p>
      <div className="max-h-80 divide-y divide-espresso/10 overflow-auto dark:divide-cream/10">{r.counts.map((c) => <button key={c.day} className="flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-espresso/5 dark:hover:bg-cream/5" onClick={() => onDay(c.day)}>
        <span className="mr-auto min-w-[9rem]">{dayName(c.day)}</span>{parts(c).map(([name, value, expected]) => <span key={name} className="flex items-center gap-1 text-sm">{name} <Gap value={value - expected} /></span>)}</button>)}</div>
    </> : <p className="opacity-70">Bu tarihlerde sayım yok. Saymak için tek bir gün seçin.</p>)}
    {open && <CountModal report={r} old={count} now={now} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />}
  </div>;
}

function CountModal({ report: r, old, now, onClose, onSaved }: { report: PosReport; old?: PosCount; now: { cash: number; card: number }; onClose: () => void; onSaved: () => void }) {
  const [opening, setOpening] = useState(write(old ? old.opening : r.lastOpening || null));
  const [cash, setCash] = useState(write(old?.cash ?? null));
  const [card, setCard] = useState(write(old?.card ?? null));
  const [z, setZ] = useState(write(old?.z ?? null));
  const [note, setNote] = useState(old?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  /** Boş alan sayılmamıştır; yazılıp okunamayan tutar undefined */
  const read = (text: string) => (text.trim() ? parseTl(text) ?? undefined : null);
  const start = read(opening), fields = { cash: read(cash), card: read(card), z: read(z) };
  const wrong = start === undefined || Object.values(fields).includes(undefined);
  const empty = Object.values(fields).every((v) => v === null);
  const save = async () => {
    setBusy(true); setErr("");
    try { await api.pos("count", { day: r.from, opening: start ?? 0, ...fields, note: note.trim() }); onSaved(); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  const box = (label: string, text: string, set: (v: string) => void, value: number | null | undefined, expected: number, focus = false) => (
    <div className="space-y-1"><Field label={label}><input className="field" inputMode="decimal" autoFocus={focus} value={text} onChange={(e) => set(e.target.value)} /></Field>
      <div className="flex min-h-[1.75rem] flex-wrap items-center gap-2 text-sm"><span className="opacity-70">Beklenen {tl(expected)}</span>{value === undefined ? <b className="text-red-600 dark:text-red-400">Tutar okunamadı</b> : value !== null && <Gap value={value - expected} />}</div></div>);
  return <Modal title={`${dayName(r.from)} · Kasa sayımı`} onClose={onClose} footer={<button form="count" className="btn-primary ml-auto" disabled={busy || wrong || empty}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>}>
    <form id="count" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!wrong && !empty) save(); }}>
      {r.from === r.today && r.openCount > 0 && <Notice error>{r.openCount} adisyon hâlâ açık. Açık adisyondan alınan ödeme, adisyon kapanana kadar beklenen tutara girmez.</Notice>}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Güne başlarken kasadaki para" hint={start === undefined ? "Tutar okunamadı." : "Bozuk para olarak bırakılan tutar. Yoksa boş bırakın."}><input className="field" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
        {box("Kasada sayılan nakit", cash, setCash, fields.cash, (start ?? 0) + now.cash, true)}
        {box("POS cihazının gün sonu toplamı", card, setCard, fields.card, now.card)}
        {box("Z raporu toplamı", z, setZ, fields.z, r.total)}
      </div>
      <Field label="Not (isteğe bağlı)"><input className="field" maxLength={200} placeholder="Örneğin: 200 ₺ ile su alındı" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <p className="text-sm opacity-70">Bilmediğiniz tutarı boş bırakabilirsiniz. Sayım günü kapatmaz, sonradan düzeltebilirsiniz; her sayım İşlem Geçmişi'ne yazılır.</p>
      {err && <Notice error>{err}</Notice>}
    </form>
  </Modal>;
}
