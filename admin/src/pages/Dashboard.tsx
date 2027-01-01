import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Armchair, CheckCircle2, ChevronRight, Coffee, HandPlatter, Image, Megaphone, MessageSquare, ReceiptText, type LucideIcon } from "lucide-react";
import { api, errorText, fetchSiteJson } from "../api/client";
import { useAuth } from "../lib/auth";
import { callText, useNotifications } from "../lib/notifications";
import { openState } from "../lib/hours";
import { tl } from "../lib/pos";
import { Notice, PageHead, Pill, fmtDate } from "../components/ui";
import { actionText, actorText, targetText } from "../lib/audit";
import { useTill } from "../lib/till";
import { EVENT_GROUPS, eventDetail, eventText } from "../lib/tillLog";
import { Bars, dayName, shift } from "./PosReportPage";
import { onSite, tillOf, withTill } from "../lib/menu";
import type { MenuDoc, PosReport, SiteDoc } from "../api/types";

const REFRESH_MS = 60000;
type LogRow = { key: string; ts: number; who: string; text: string; detail: string };
const TILL_TYPES = EVENT_GROUPS.filter((g) => g.key !== "g:cart").flatMap((g) => Object.keys(g.types));
/** Sitenin ve kasanın son işlemleri tek listede; sepetteki her dokunuş burada gösterilmez. */
const recent = async (): Promise<LogRow[]> => {
  const [office, till, { users }] = await Promise.all([api.audit({ limit: "30" }), api.tillEvents({ types: TILL_TYPES }), api.users()]);
  return [
    ...office.items.filter((r) => r.action !== "giriş").map((r) => ({ key: `a${r.id}`, ts: r.ts, who: actorText(r, users), text: actionText(r), detail: targetText(r) })),
    ...till.items.map((e) => ({ key: `t${e.id}`, ts: e.ts, who: e.userName, text: eventText(e), detail: eventDetail(e) }))
  ].sort((a, b) => b.ts - a.ts).slice(0, 7);
};
/** Yayındaki içerik; uygulamadan yayın yapılmadıysa sitenin kendi verisi. */
const live = async <T,>(key: string) => (await api.getContent<T>(key)).data.content?.published ?? fetchSiteJson<T>(key);

export function Dashboard() {
  const { user } = useAuth();
  const admin = user?.role === "admin";
  const { calls, waiting, closeCall } = useNotifications();
  const [menu, setMenu] = useState<MenuDoc | null>(null);
  const [site, setSite] = useState<SiteDoc | null>(null);
  const { state: till } = useTill();
  const [week, setWeek] = useState<PosReport | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [noBackup, setNoBackup] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState("");

  useEffect(() => {
    live<MenuDoc>("menu").then(setMenu).catch(() => {});
    if (!admin) return;
    live<SiteDoc>("site").then(setSite).catch(() => {});
    recent().then(setLog).catch(() => {});
    api.backups().then((b) => setNoBackup(b.late && (b.items.length > 0 || !!b.job?.error))).catch(() => {});
  }, [admin]);
  const day = till?.day;
  useEffect(() => {
    if (!admin || !day) return;
    // bağlantı uyarısı üstte görünür, kutular son bilgiyi gösterir
    const load = () => { if (document.hidden) return; api.pos<PosReport>("report", { from: shift(day, -6), to: day, brief: true }).then(setWeek).catch(() => {}); };
    load();
    const t = setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [admin, day]);

  const done = async (id: string) => {
    setBusy(id); setErr("");
    try { await closeCall(id); } catch (e) { setErr(errorText(e)); } finally { setBusy(""); }
  };
  const tables = till?.open.filter((o) => o.tableId) ?? [];
  const out = menu ? onSite(withTill(menu, tillOf(till?.products))).filter((i) => i.available === false) : [];
  const state = site && openState(site);
  /** İlki büyük kutuda durur: yöneticide bugünkü satış, diğerlerinde dolu masa. Kalanlar tek listededir. */
  const [main, ...rest]: StatProps[] = [
    ...(admin ? [{ to: "/rapor", value: week ? tl(week.days[week.to] ?? 0) : "…", label: "Bugünkü satış", sub: week ? `7 günde ${tl(week.total)}` : "" }] : []),
    { to: "/masalar", value: till ? String(tables.length) : "…", label: "Dolu masa", sub: tables.length ? `Kalan ${tl(tables.reduce((n, o) => n + o.due, 0))}` : till ? "Bütün masalar boş" : "" },
    { to: "/yorumlar", value: waiting === null ? "…" : String(waiting), label: "Cevap bekleyen yorum", sub: waiting === 0 ? "Hepsi cevaplandı" : "" },
    { to: "/stok", value: menu ? String(out.length) : "…", label: "Sitede tükenen ürün", sub: out.length ? out.slice(0, 3).map((i) => i.name).join(", ") : menu ? "Hepsi var" : "" }
  ];

  return (
    <div className="space-y-6 pt-6">
      <PageHead title={`Merhaba${user?.name ? ` ${user.name}` : ""} ☕`} sub={new Date().toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" })}>
        {state && <div className="flex items-center gap-3"><Pill tone={state.open ? "ok" : "bad"}>{state.open ? "Şu an açık" : "Şu an kapalı"}</Pill><span className="font-semibold">{state.label}</span></div>}
      </PageHead>
      {err && <Notice error>{err}</Notice>}
      {noBackup && <Notice error>Yedek alınamıyor: 36 saattir yeni yedek yok. <Link to="/yedekler" className="font-bold underline underline-offset-4">Yedekleri aç</Link></Notice>}

      {calls.length > 0 && <section aria-label="Masa çağrıları" className="grid gap-3 md:grid-cols-2">
        {calls.map((c) => <div key={c.id} className="flex items-center gap-4 rounded-2xl bg-caramel p-4 text-espresso">
          {c.type === "bill" ? <ReceiptText size={28} className="shrink-0" /> : <HandPlatter size={28} className="shrink-0" />}
          <div className="min-w-0 flex-1"><b className="text-xl">Masa {c.masa}</b><div>{callText(c)}</div></div>
          <button className="btn bg-espresso text-cream hover:brightness-125" disabled={busy === c.id} onClick={() => done(c.id)}>Tamam</button>
        </div>)}
      </section>}

      <div className="grid gap-4 md:grid-cols-2">
        <Link to={main.to} className="card flex flex-col justify-center transition hover:border-caramel hover:bg-white dark:hover:bg-white/10">
          <span className="font-semibold">{main.label}</span><span className={`whitespace-nowrap font-serif leading-tight ${main.value.length > 9 ? "text-4xl" : "text-5xl"}`}>{main.value}</span><span className="min-h-[1.25rem] text-sm opacity-70">{main.sub}</span>
        </Link>
        <div className="card flex flex-col justify-center divide-y divide-espresso/10 !py-1 dark:divide-cream/10">{rest.map((s) => <Stat key={s.to} {...s} />)}</div>
      </div>

      <section><h2 className="mb-3 text-xl">Hızlı işlemler</h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(17rem,1fr))] gap-3">
          <Action to="/masalar" icon={Armchair} title="Sipariş al" text="Masalar ve hızlı satış" />
          <Action to="/stok" icon={CheckCircle2} title="Ürün tükendi" text="Sitede Tükendi yap" />
          <Action to="/menu" icon={Coffee} title="Site menüsünü düzenle" text="Ürünler ve kategoriler" />
          <Action to="/yorumlar" icon={MessageSquare} title="Yorumlara cevap ver" text="Google yorumları" />
          <Action to="/galeri" icon={Image} title="Fotoğraf ekle" text="Sitedeki galeri" />
          <Action to="/duyurular?yeni=1" icon={Megaphone} title="Duyuru yaz" text="Kampanya, tatil, etkinlik" />
        </div></section>

      {admin && <div className="grid gap-4 lg:grid-cols-2">
        <section className="card"><h2 className="mb-3 text-xl">Son 7 günün satışı</h2>
          {week ? <Bars rows={Array.from({ length: 7 }, (_, i) => shift(week.to, i - 6)).map((d) => [dayName(d), week.days[d] ?? 0])} /> : <p className="opacity-70">Yükleniyor…</p>}</section>
        <section className="card"><div className="mb-1 flex items-baseline justify-between gap-3"><h2 className="text-xl">Son işlemler</h2><Link className="text-sm font-semibold underline underline-offset-4" to="/gecmis">Tümü</Link></div>
          {log.map((r) => <div key={r.key} className="flex gap-3 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><div className="min-w-0 flex-1"><b>{r.who}</b> · {r.text}{r.detail && <div className="truncate text-sm opacity-70">{r.detail}</div>}</div><span className="shrink-0 text-sm opacity-60">{fmtDate(r.ts)}</span></div>)}
          {!log.length && <p className="opacity-70">Henüz kayıt yok.</p>}</section>
      </div>}
    </div>
  );
}

interface StatProps { to: string; value: string; label: string; sub: string }
const Stat = ({ to, value, label, sub }: StatProps) => (
  <Link to={to} className="flex min-h-[48px] items-center gap-3 py-1.5 underline-offset-4 hover:underline">
    <span className="min-w-0 flex-1"><span className="block opacity-80">{label}</span>{sub && <span className="block truncate text-sm opacity-70">{sub}</span>}</span>
    <span className="text-xl font-semibold tabular-nums">{value}</span><ChevronRight size={18} className="shrink-0 opacity-50" />
  </Link>
);
const Action = ({ to, icon: Icon, title, text }: { to: string; icon: LucideIcon; title: string; text: string }) => (
  <Link to={to} className="card flex items-center gap-3 !p-3 transition hover:border-caramel hover:bg-white dark:hover:bg-white/10">
    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-caramel/25"><Icon size={24} /></span>
    <span className="min-w-0 flex-1"><span className="block font-semibold">{title}</span><span className="block truncate text-sm opacity-70">{text}</span></span><ChevronRight size={18} className="opacity-50" />
  </Link>
);
