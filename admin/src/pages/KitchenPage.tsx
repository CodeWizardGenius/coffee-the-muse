import { useEffect, useRef, useState } from "react";
import { ChefHat, Clock, Settings2, Undo2 } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { Empty, Loading, Modal, Notice, PageHead, Pill, Toggle } from "../components/ui";
import { CategoryIcon } from "../components/ProductPhoto";
import { useAuth } from "../lib/auth";
import { useKitchen } from "../lib/kitchen";
import { ring, useNotifications } from "../lib/notifications";
import type { KitchenState, Ticket, TicketStatus } from "../api/types";

type Stage = Exclude<TicketStatus, "done">;
/** next: düğmesinin yazısı ve götürdüğü aşama, back: yanlış dokunuşta dönülen aşama */
const STAGES: { key: Stage; title: string; next: [string, TicketStatus]; back?: Stage; empty: string }[] = [
  { key: "new", title: "Gelen", next: ["Başla", "cooking"], empty: "Bekleyen sipariş yok." },
  { key: "cooking", title: "Hazırlanıyor", next: ["Hazır", "ready"], back: "new", empty: "Hazırlanan yemek yok." },
  { key: "ready", title: "Hazır", next: ["Teslim edildi", "done"], back: "cooking", empty: "Teslim bekleyen yemek yok." }
];
const LATE = 10, VERY_LATE = 20; // dakika
const GONE_MS = 30_000;

/** Ekran açıkken cihaz uykuya geçmesin; desteklemeyen cihazda etkisizdir. */
function useAwake() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, gone = false;
    const hold = async () => {
      if (document.hidden) return;
      try { const next = await (navigator as any).wakeLock.request("screen"); if (gone) next.release(); else lock = next; } catch { /* yok ya da pil az */ }
    };
    hold();
    document.addEventListener("visibilitychange", hold); // arka plana geçince sistem kendisi bırakır
    return () => { gone = true; document.removeEventListener("visibilitychange", hold); lock?.release().catch(() => {}); };
  }, []);
}

export function KitchenPage() {
  const admin = useAuth().user?.role === "admin";
  const { state, err: offline, skew, refresh, apply } = useKitchen();
  const { sound } = useNotifications();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [gone, setGone] = useState<{ ticket: Ticket; was: TicketStatus } | null>(null); // en son kaldırılan: yanlış dokunulduysa eski aşamasına döner
  useEffect(() => { if (!gone) return; const t = setTimeout(() => setGone(null), GONE_MS); return () => clearTimeout(t); }, [gone]);
  const [settings, setSettings] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  useAwake();

  // Yeni sipariş gelince ya da bekleyen bir ürün iptal olunca zil çalar; sayfa ilk açıldığında çalmaz
  const known = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    if (!state) return;
    const now = new Map(state.tickets.map((t) => [t.id, t.items.reduce((n, i) => n + i.cut, 0)]));
    const old = known.current;
    if (old && sound && state.tickets.some((t) => (old.has(t.id) ? now.get(t.id)! > old.get(t.id)! : t.status === "new"))) ring("order");
    known.current = now;
  }, [state, sound]);

  const move = async (t: Ticket, status: TicketStatus) => {
    if (busy) return;
    setBusy(t.id); setErr("");
    try {
      const r = await api.pos<{ ticket: Ticket; rev?: number }>("ticket", { id: t.id, status, from: t.status });
      apply(r.ticket, r.rev);
      setGone(status === "done" ? { ticket: r.ticket, was: t.status } : null);
    } catch (e) { setErr(errorText(e)); if (e instanceof ApiError) refresh(); }
    finally { setBusy(""); }
  };

  if (!state) return <div className="pt-6">{offline ? <Notice error>{offline}</Notice> : <Loading />}</div>;
  const now = Date.now() + skew;
  const tickets = state.tickets.filter((t) => t.status !== "ready" || t.readyAt > now - state.readyMs);
  const totals = new Map<string, number>();
  for (const t of tickets) if (t.status !== "ready") for (const i of t.items) if (i.qty > i.cut) totals.set(i.name, (totals.get(i.name) ?? 0) + i.qty - i.cut);
  return (
    <div className="space-y-4 pt-6">
      <PageHead title="Mutfak">
        {admin && <button className="btn-ghost" onClick={() => setSettings(true)}><Settings2 size={18} /> Mutfağa düşenler</button>}
      </PageHead>
      {(err || offline) && <Notice error>{err || offline}</Notice>}
      {gone && <div className="card flex flex-wrap items-center gap-2 !py-2"><span className="mr-auto"><b>{gone.ticket.tableName}</b> ekrandan kalktı.</span><button className="btn-ghost" disabled={!!busy} onClick={() => move(gone.ticket, gone.was)}><Undo2 size={18} /> Geri al</button></div>}
      {totals.size > 0 && <section aria-label="Yapılacakların toplamı" className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-caramel/20 px-4 py-2">
        <span className="opacity-80">Toplam</span>
        {[...totals].sort((a, b) => b[1] - a[1]).map(([name, n]) => <span key={name}><b className="tabular-nums">{n}×</b> {name}</span>)}
      </section>}
      {!tickets.length ? <Empty icon={ChefHat} title="Şu an sipariş yok" text="Masalardan ve hızlı satıştan girilen yemekler burada kendiliğinden görünür." />
        : <div className="grid items-start gap-4 lg:grid-cols-3">{STAGES.map((s) => { const list = tickets.filter((t) => t.status === s.key); return (
          <section key={s.key} className="space-y-2"><h2 className="text-2xl opacity-80">{s.title} <span className="tabular-nums">{list.length}</span></h2>
            {!list.length && <p className="opacity-60 max-lg:hidden">{s.empty}</p>}
            {list.map((t) => <Card key={t.id} ticket={t} stage={s} now={now} busy={busy === t.id} onMove={(to) => move(t, to)} />)}
          </section>); })}</div>}
      {settings && <CategoriesModal state={state} onClose={() => setSettings(false)} onSaved={() => { setSettings(false); refresh(); }} />}
    </div>
  );
}

function Card({ ticket: t, stage, now, busy, onMove }: { ticket: Ticket; stage: (typeof STAGES)[number]; now: number; busy: boolean; onMove: (to: TicketStatus) => void }) {
  const cancelled = t.items.every((i) => i.cut >= i.qty), ready = stage.key === "ready";
  const minutes = Math.max(0, Math.floor((now - (ready ? t.readyAt : t.createdAt)) / 60000));
  const look = cancelled ? "border-red-700 dark:border-red-500" : ready || minutes < LATE ? "border-espresso/15 dark:border-cream/15" : minutes < VERY_LATE ? "border-amber-500 bg-amber-200 text-amber-950 dark:border-amber-500" : "border-red-700 bg-red-700 text-white dark:border-red-500";
  const late = !cancelled && !ready && minutes >= LATE;
  return <article className={`space-y-2 rounded-2xl border-2 p-4 ${late ? "" : "bg-white/60 dark:bg-white/5"} ${look}`}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="mr-auto text-base font-semibold">{t.tableName}</h3>
      <span className="flex items-center gap-1 text-2xl font-bold tabular-nums"><Clock size={20} aria-hidden="true" /> {minutes} dk</span></div>
    {t.moved && <p className="font-semibold">Masa değişti, önce {t.moved} idi.</p>}
    {cancelled && <Pill tone="bad">İptal edildi</Pill>}
    <ul className="space-y-2 text-2xl font-semibold leading-snug">{t.items.map((i) => { const left = i.qty - i.cut; return (
      <li key={i.lineId}>{left > 0 && <span className="block"><b className="tabular-nums">{left}×</b> {i.name}</span>}
        {i.cut > 0 && <span className="block text-base font-normal opacity-80"><s>{i.cut}× {i.name}</s> iptal</span>}
        {i.note && left > 0 && <span className="block text-base font-semibold">→ {i.note}</span>}</li>); })}</ul>
    <p className="text-sm opacity-80">{new Date(t.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })} · {t.createdBy}</p>
    <div className="flex gap-2">
      {stage.back && !cancelled && <button className={`btn shrink-0 border btn-icon ${late ? "border-current" : "border-espresso/20 dark:border-cream/25"}`} disabled={busy} onClick={() => onMove(stage.back!)} aria-label={`${t.tableName}: önceki aşamaya al`} title="Önceki aşamaya al"><Undo2 size={20} /></button>}
      <button className={`flex-1 text-base ${late ? "btn bg-espresso text-cream" : "btn-primary"}`} disabled={busy} onClick={() => onMove(cancelled ? "done" : stage.next[1])}>{cancelled ? "Kaldır" : stage.next[0]}</button>
    </div>
  </article>;
}

/** Hangi kategoriler mutfağa düşsün (yalnızca yönetici) */
function CategoriesModal({ state, onClose, onSaved }: { state: KitchenState; onClose: () => void; onSaved: () => void }) {
  const [off, setOff] = useState(state.off);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    setBusy(true); setErr("");
    try { await api.pos("kitchen_cats", { off }); onSaved(); } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return <Modal title="Mutfağa hangi kategoriler düşsün?" onClose={onClose} footer={<button className="btn-primary ml-auto" disabled={busy} onClick={save}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>}>
    <p className="mb-2">Yeni girilen siparişlerde geçerlidir. Sonradan eklediğiniz kategori kendiliğinden açık gelir.</p>
    <div className="grid gap-x-6 md:grid-cols-2">{state.categories.map((c) => <div key={c} className="flex items-center gap-2"><CategoryIcon category={c} size={22} /><Toggle label={c} checked={!off.includes(c)} onChange={(on) => setOff(on ? off.filter((x) => x !== c) : [...off, c])} /></div>)}</div>
    {err && <div className="mt-4"><Notice error>{err}</Notice></div>}
  </Modal>;
}
