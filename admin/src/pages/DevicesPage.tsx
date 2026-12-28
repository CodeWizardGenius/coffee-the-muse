import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, BatteryCharging, BatteryMedium, Bug, CheckCircle2, ClipboardCopy, Cpu, FileDown, HardDrive, Laptop, MemoryStick, Monitor, MonitorSmartphone, Network, Power, RefreshCw, Send, Settings2, Smartphone, Tablet, Trash2, type LucideIcon } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { copyText } from "../lib/copy";
import { deviceFields, devicesCsv, deviceText, gb, missing, usedRam, userRole, when, type Field, type FieldGroup } from "../lib/deviceFields";
import { ask } from "../lib/dialog";
import { isoDay } from "../lib/audit";
import { has } from "../lib/pos";
import { failReason } from "../lib/whatsapp";
import { RolePill } from "../components/RolePill";
import { roleName } from "../components/nav";
import { Empty, fmtDate, Loading, Notice, PageHead, Pill, SearchBox, Tabs } from "../components/ui";
import type { Device, DeviceErrorType } from "../api/types";

const ERRORS: Record<DeviceErrorType, string> = { crash: "Uygulama çöktü", hang: "Uygulama dondu", part: "Bir parçası kapandı", ui: "Ekranda hata" };
const ICONS = { desktop: Monitor, laptop: Laptop, tablet: Tablet, phone: Smartphone };
const GROUP_ICONS: Record<FieldGroup, LucideIcon> = { Donanım: Cpu, Ağ: Network, Sistem: Settings2 };
/** Başka yere yazılması gereken değerler; yanlarında kopyalama düğmesi çıkar */
const COPY = ["Yerel IP", "Genel IP", "Cihazın ağdaki adı", "MAC adresi", "Cihaz kimliği"];
const REFRESH = 15_000;
const NARROW = "(max-width: 1023px)"; // tailwind "lg" altı: liste ve ayrıntı sırayla görünür
type Filter = "all" | "on" | "off" | "bad";
const FILTERS: Record<Filter, { label: string; icon: LucideIcon; test: (d: Device) => boolean; none: string }> = {
  all: { label: "Tümü", icon: MonitorSmartphone, test: () => true, none: "" },
  on: { label: "Şimdi açık", icon: Activity, test: (d) => d.live, none: "Şu an açık cihaz yok" },
  off: { label: "Kapalı", icon: Power, test: (d) => !d.live, none: "Kapalı cihaz yok" },
  bad: { label: "Uyarı var", icon: AlertTriangle, test: (d) => d.problems.length > 0, none: "Hiçbir cihazda uyarı yok" }
};
type Tab = "info" | "week" | "errors";
const ago = (ts: number) => { const s = Math.max(0, Math.round((Date.now() - ts) / 1000)); return s < 60 ? `${s} saniye önce` : s < 3600 ? `${Math.floor(s / 60)} dakika önce` : when(ts); };
const iconOf = (d: Device) => ICONS[d.info?.kind ?? "desktop"];
/** Acil uyarı 2, diğer uyarı 1 */
const level = (d: Device) => (d.problems.some((p) => p.urgent) ? 2 : Math.min(d.problems.length, 1));
/** Uyarısı olan, sonra açık olan başta; geri kalanı ada göre. Yenilenince satırlar yer değiştirmez. */
const order = (a: Device, b: Device) => level(b) - level(a) || Number(b.live) - Number(a.live) || a.name.localeCompare(b.name, "tr") || a.id.localeCompare(b.id);

export function DevicesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all"); const [q, setQ] = useState("");
  const [picked, setPicked] = useState(""); const [tab, setTab] = useState<Tab>("info");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const top = useRef<HTMLDivElement>(null);
  const load = () => api.devices().then((r) => { setDevices(r.devices); });
  // Sayfa açıkken açık cihazlardan yarım dakikada bir taze bilgi istenir; yanıtlar 10-15 saniyede gelir
  useEffect(() => {
    let n = 0;
    const tick = () => { if (document.hidden && n) return Promise.resolve(); return Promise.all([load(), n++ % 2 ? null : api.askDevices()]); };
    tick().catch((e) => setErr(errorText(e)));
    const t = setInterval(() => tick().catch(() => {}), REFRESH);
    return () => clearInterval(t);
  }, []);
  const run = async (fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true); setErr(""); setMsg("");
    try { setMsg((await fn()) || ""); } catch (e) { setErr(e instanceof ApiError && e.code === "whatsapp_failed" ? `Özet gitmedi. ${failReason(e.info.reason)}` : errorText(e)); }
    setBusy(false);
  };
  const forget = async (d: Device) => {
    if (await ask(`${d.name} listeden çıkarılsın mı?\n\nÖlçümleri ve hata kayıtları silinir. Uygulama o cihazda yeniden açılırsa listeye geri gelir.`, "Çıkar")) run(async () => { await api.forgetDevice(d.id); await load(); });
  };
  const send = async () => { if (await ask("Cihaz özeti şimdi WhatsApp'tan gönderilsin mi?", "Gönder")) run(async () => { await api.sendDeviceSummary(); return "Meta mesajı kabul etti. Telefona geldiğini kontrol edin."; }); };

  const shown = useMemo(() => (devices ?? []).filter((d) => FILTERS[filter].test(d) && has(deviceText(d), q)).sort(order), [devices, filter, q]);
  const chosen = shown.find((d) => d.id === picked), current = chosen ?? shown[0];
  const pick = (id: string) => { setPicked(id); if (matchMedia(NARROW).matches) top.current?.closest("main")?.scrollTo(0, 0); };
  const save = () => {
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([devicesCsv(shown)], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = `muse-cihazlar-${isoDay(0)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return <div ref={top} className="space-y-5 pt-6">
    <div className={`space-y-5 ${chosen ? "max-lg:hidden" : ""}`}>
      <PageHead title="Cihazlar ve Sistem Bilgileri" sub="Açık bilgisayar, tablet ve telefonlar durumunu 5 dakikada bir bildirir; bu sayfa açıkken yarım dakikada bir."><div className="flex flex-wrap gap-3">
        <button className="btn-ghost" disabled={busy} onClick={() => run(async () => { await api.askDevices(); await load(); return "Açık cihazlardan yeni bilgi istendi. 15 saniye içinde burada görünür."; })}><RefreshCw size={18} className={busy ? "animate-spin" : ""} /> Yenile</button>
        <button className="btn-ghost" disabled={!shown.length} onClick={save}><FileDown size={18} /> Rapor indir (Excel)</button>
        <button className="btn-ghost" disabled={busy || !devices?.length} onClick={send}><Send size={18} /> WhatsApp'a gönder</button>
      </div></PageHead>
      {!devices && !err && <Loading />}
      {devices && !devices.length && <Empty icon={Monitor} title="Henüz haber gelmedi" text="Uygulamanın açıldığı her bilgisayar, tablet ve telefon burada görünür." />}
      {!!devices?.length && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{(Object.keys(FILTERS) as Filter[]).map((f) => <Tile key={f} f={f} n={devices.filter(FILTERS[f].test).length} on={filter === f} onClick={() => setFilter(f)} />)}</div>}
    </div>
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
    {!!devices?.length && <div className="grid items-start gap-5 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
      <div className={`space-y-3 lg:sticky lg:top-4 ${chosen ? "max-lg:hidden" : ""}`}>
        <div className="flex"><SearchBox value={q} onChange={setQ} placeholder="Ad, kişi, IP, model ara…" /></div>
        {shown.length > 0 && <ul aria-label="Cihazlar" className="card space-y-1 !p-2 lg:max-h-[calc(100vh-13rem)] lg:overflow-y-auto">{shown.map((d) => <li key={d.id}><ListRow d={d} on={d === current} onClick={() => pick(d.id)} /></li>)}</ul>}
        {!shown.length && <p className="card opacity-80">{q.trim() ? "Aramaya uyan cihaz yok." : FILTERS[filter].none}</p>}
      </div>
      {current ? <div className={`min-w-0 ${chosen ? "" : "max-lg:hidden"}`}>
        <button className="btn-ghost mb-4 lg:hidden" onClick={() => pick("")}><ArrowLeft size={18} /> Bütün cihazlar</button>
        <DeviceDetail key={current.id} d={current} tab={tab} setTab={setTab} busy={busy} forget={() => forget(current)} />
      </div> : <div className="max-lg:hidden"><Empty icon={MonitorSmartphone} title="Gösterilecek cihaz yok" text="Aramayı ya da üstteki seçimi değiştirin." /></div>}
    </div>}
  </div>;
}

/** Sayıyı gösterir, basınca listeyi süzer. */
function Tile({ f, n, on, onClick }: { f: Filter; n: number; on: boolean; onClick: () => void }) {
  const { label, icon: Icon } = FILTERS[f], warn = f === "bad" && n > 0;
  return <button aria-pressed={on} onClick={onClick} className={`card flex items-center gap-3 !p-4 text-left transition hover:border-caramel ${on ? "!border-caramel ring-1 ring-caramel" : ""}`}>
    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${warn ? "bg-amber-200 text-amber-950" : "bg-caramel/25"}`}><Icon size={22} aria-hidden="true" /></span>
    <span className="min-w-0"><span className="block font-serif text-2xl leading-tight tabular-nums">{n}</span><span className="block text-sm opacity-80">{label}</span></span>
  </button>;
}

const DeviceIcon = ({ d, big }: { d: Device; big?: boolean }) => { const Icon = iconOf(d); return (
  <span className={`relative flex shrink-0 items-center justify-center rounded-xl bg-caramel/25 ${big ? "h-14 w-14" : "h-11 w-11"}`} aria-hidden="true"><Icon size={big ? 28 : 22} />
    <span className={`absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full border-2 border-cream dark:border-espresso ${d.live ? "bg-green-600 dark:bg-green-500" : "bg-neutral-400"}`} /></span>); };

function ListRow({ d, on, onClick }: { d: Device; on: boolean; onClick: () => void }) {
  const role = roleName(userRole(d));
  return <button aria-current={on ? "true" : undefined} onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${on ? "border-transparent lg:border-caramel lg:bg-caramel/15" : "border-transparent"} hover:bg-espresso/5 dark:hover:bg-cream/10`}>
    <DeviceIcon d={d} />
    <span className="min-w-0 flex-1"><b className="block truncate">{d.name}</b><span className="block truncate text-sm opacity-80">{d.user_name}{role && `, ${role}`}</span><span className="block truncate text-sm opacity-70">{d.live ? "Şimdi açık" : `Kapalı, ${ago(d.last_seen)}`}</span></span>
    {d.problems.length > 0 && <Pill tone="wait"><AlertTriangle size={14} aria-hidden="true" /> {d.problems.length}<span className="sr-only"> uyarı</span></Pill>}
  </button>;
}

function DeviceDetail({ d, tab, setTab, busy, forget }: { d: Device; tab: Tab; setTab: (t: Tab) => void; busy: boolean; forget: () => void }) {
  const web = d.info?.source === "web", view = web ? "info" : tab; // telefon ölçüm ve hata göndermez
  const groups = Object.entries(deviceFields(d)) as [FieldGroup, Field[]][];
  const all = [d.name, ...groups.flatMap(([title, fields]) => ["", title, ...fields.map(([k, v]) => `${k}: ${v ?? missing(d)}`)])].join("\n");
  return <section className="space-y-4" aria-label={d.name}>
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center gap-4"><DeviceIcon d={d} big />
        <div className="mr-auto min-w-0 flex-1 basis-56"><div className="flex flex-wrap items-center gap-2"><h2 className="min-w-0 break-words text-2xl">{d.name}</h2><Pill tone={d.live ? "ok" : "plain"}>{d.live ? "Şimdi açık" : "Kapalı"}</Pill></div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"><span className="opacity-80">{d.user_name}</span><RolePill of={userRole(d)} /><span className="opacity-70">Son haber {ago(d.last_seen)}</span></div></div>
        <div className="flex gap-2"><CopyButton text={all} label="Bütün bilgileri kopyala" className="btn-ghost !px-3" />
          <button className="btn-ghost !px-3" disabled={busy} onClick={forget} aria-label={`${d.name} cihazını listeden çıkar`} title="Listeden çıkar"><Trash2 size={18} /></button></div></div>
      {d.problems.length > 0 && <ul className="space-y-1 rounded-xl bg-amber-200 px-4 py-3 text-amber-950">{d.problems.map((p) => <li key={p.key} className="flex gap-2 font-medium"><AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" /> {p.text}</li>)}</ul>}
      <Meters d={d} web={web} />
    </div>
    {!web && <Tabs value={tab} onChange={setTab} items={[["info", "Bilgiler"], ["week", "Son 7 gün"], ["errors", `Hatalar${d.errors.length ? ` (${d.errors.length})` : ""}`]]} />}
    {view === "info" && <div className="gap-4 md:columns-2 2xl:columns-3">{groups.map(([title, fields]) => <Group key={title} title={title} fields={fields} none={missing(d)} />)}</div>}
    {view === "week" && <Week d={d} />}
    {view === "errors" && (d.errors.length ? <ul className="card !py-1">{d.errors.map((e) => <li key={e.id} className="flex gap-3 border-b border-espresso/10 py-3 last:border-0 dark:border-cream/10"><Bug size={20} className="mt-0.5 shrink-0 opacity-60" aria-hidden="true" />
      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b>{ERRORS[e.type]}</b>{e.count > 1 && <Pill tone="plain">{e.count} kez</Pill>}<span className="ml-auto text-sm opacity-70">{fmtDate(e.ts)}</span></div><div className="break-words text-sm opacity-80">{e.message}</div></div></li>)}</ul>
      : <p className="card flex items-center gap-3"><CheckCircle2 size={20} className="shrink-0" aria-hidden="true" /> Son 30 günde hata kaydı yok.</p>)}
  </section>;
}

/** Yüzdesi olan değerler. Kırmızıyı sunucunun uyarıları belirler (worker/src/devices.js > problemsOf). */
function Meters({ d, web }: { d: Device; web: boolean }) {
  const i = d.info, used = usedRam(d), cores = i?.realCores ?? d.cores, bad = (key: string) => d.problems.some((p) => p.key === key);
  const disk = d.disk_free !== null && d.disk_total ? Math.round((1 - d.disk_free / d.disk_total) * 100) : null;
  const battery = typeof i?.battery === "number" ? i.battery : null;
  if (web && battery === null) return null;
  return <div className={`grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3 ${web ? "sm:max-w-xs" : ""}`}>
    {!web && <>
      <Meter icon={MemoryStick} label="Bellek" value={d.ram_pct} hint={used !== null ? `${gb(used)} kullanılıyor, ${gb(i!.ramFree!)} boş` : d.ram ? `toplam ${gb(d.ram)}` : ""} bad={bad("ram")} />
      <Meter icon={Cpu} label="İşlemci" value={i?.cpuNow ?? d.cpu_pct} hint={cores ? `${cores} çekirdek` : ""} bad={bad("cpu")} />
      <Meter icon={HardDrive} label="Disk" value={disk} hint={d.disk_free !== null ? `${gb(d.disk_free)} boş` : "okunamadı"} bad={bad("disk")} />
    </>}
    {battery !== null && <Meter icon={i?.charging ? BatteryCharging : BatteryMedium} label="Pil" value={battery} hint={i?.charging === null ? "" : i?.charging ? "şarjda" : "şarjda değil"} />}
  </div>;
}
const pct = (n: number | null) => (n === null ? "?" : `%${n}`);
const Bar = ({ value, bad }: { value: number | null; bad?: boolean }) => <div className={`mt-1.5 h-2 overflow-hidden rounded-full ${bad ? "bg-red-700/20 dark:bg-red-500/25" : "bg-caramel/25"}`}><div className={`h-full rounded-full ${bad ? "bg-red-700 dark:bg-red-500" : "bg-caramel"}`} style={{ width: `${value ?? 0}%` }} /></div>;
const Meter = ({ icon: Icon, label, value, hint, bad }: { icon: LucideIcon; label: string; value: number | null; hint: string; bad?: boolean }) => (
  <div className="rounded-xl bg-espresso/5 p-3 dark:bg-cream/5"><div className="flex items-center gap-2"><Icon size={18} className="shrink-0 opacity-60" aria-hidden="true" /><span className="mr-auto opacity-80">{label}</span>{bad && <AlertTriangle size={18} className="shrink-0 text-red-700 dark:text-red-400" aria-label="Uyarı" />}<b className="text-xl tabular-nums">{pct(value)}</b></div>
    <Bar value={value} bad={bad} /><div className="mt-1.5 text-sm opacity-70">{hint}</div></div>
);

/** Cihazın veremediği değerler tek tek satır tutmaz; altta nedeniyle birlikte sayılır. */
function Group({ title, fields, none }: { title: FieldGroup; fields: Field[]; none: string }) {
  const Icon = GROUP_ICONS[title], empty = fields.filter(([, v]) => !v).map(([k]) => k);
  return <div className="card mb-4 break-inside-avoid"><h3 className="mb-2 flex items-center gap-2 text-lg"><Icon size={20} className="text-caramel" aria-hidden="true" /> {title}</h3>
    <dl className="text-[0.95rem]">{fields.map(([k, v]) => v && <div key={k} className="flex min-h-[2.25rem] items-center justify-between gap-4 border-b border-espresso/10 py-1.5 last:border-0 dark:border-cream/10"><dt className="shrink-0 opacity-70">{k}</dt>
      <dd className="flex min-w-0 items-center gap-1 text-right font-medium"><span className="min-w-0 break-words">{v}</span>{COPY.includes(k) && <CopyButton text={v} label={`${k}: kopyala`} className="-my-1 -mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg opacity-60 hover:bg-espresso/5 hover:opacity-100 dark:hover:bg-cream/10" />}</dd></div>)}</dl>
    {empty.length > 0 && <p className="mt-2 text-sm opacity-70"><b className="font-semibold">{none}:</b> {empty.join(", ")}</p>}
  </div>;
}

function CopyButton({ text, label, className }: { text: string; label: string; className: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(false), 2000); return () => clearTimeout(t); }, [done]);
  return <button className={className} onClick={async () => setDone(await copyText(text))} aria-label={done ? "Kopyalandı" : label} title={done ? "Kopyalandı" : label}>{done ? <CheckCircle2 size={18} className="text-green-700 dark:text-green-400" /> : <ClipboardCopy size={18} />}</button>;
}

function Week({ d }: { d: Device }) {
  if (!d.days.length) return <p className="card opacity-80">Son 7 günde ölçüm yok.</p>;
  const cell = (n: number) => <td className="py-2.5 pr-4 md:pr-8"><span className="tabular-nums">%{n}</span><Bar value={n} /></td>;
  return <div className="card"><table className="w-full table-fixed text-left"><thead><tr className="text-sm opacity-70"><th className="pb-1 font-medium">Gün</th><th className="pb-1 font-medium">Bellek ort.</th><th className="pb-1 font-medium">İşlemci ort.</th><th className="pb-1 font-medium">Uygulama en çok</th></tr></thead>
    <tbody>{d.days.map((x) => <tr key={x.day} className="border-t border-espresso/10 dark:border-cream/10"><td className="py-2.5 pr-2">{new Date(`${x.day}T12:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" })}</td>{cell(x.ram)}{cell(x.cpu)}<td className="tabular-nums">{x.app} MB</td></tr>)}</tbody></table></div>;
}
