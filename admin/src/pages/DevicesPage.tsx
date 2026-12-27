import { useEffect, useState } from "react";
import { AlertTriangle, FileDown, Laptop, Monitor, RefreshCw, Send, Smartphone, Tablet, Trash2 } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { deviceFields, devicesCsv, gb, missing, usedRam, when, type Field } from "../lib/deviceFields";
import { ask } from "../lib/dialog";
import { isoDay } from "../lib/audit";
import { failReason } from "../lib/whatsapp";
import { Chip, Empty, fmtDate, Loading, Notice, PageHead, Pill } from "../components/ui";
import type { Device, DeviceErrorType } from "../api/types";

const ERRORS: Record<DeviceErrorType, string> = { crash: "Uygulama çöktü", hang: "Uygulama dondu", part: "Bir parçası kapandı", ui: "Ekranda hata" };
const ICONS = { desktop: Monitor, laptop: Laptop, tablet: Tablet, phone: Smartphone };
const REFRESH = 15_000;
type Filter = "all" | "on" | "off";
const FILTERS: Record<Filter, [string, (d: Device) => boolean]> = { all: ["Tümü", () => true], on: ["Açık", (d) => d.live], off: ["Kapalı", (d) => !d.live] };
const ago = (ts: number) => { const s = Math.max(0, Math.round((Date.now() - ts) / 1000)); return s < 60 ? `${s} saniye önce` : s < 3600 ? `${Math.floor(s / 60)} dakika önce` : when(ts); };

export function DevicesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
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

  const shown = devices?.filter(FILTERS[filter][1]) ?? [];
  const save = () => {
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([devicesCsv(shown)], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = `muse-cihazlar-${isoDay(0)}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return <div className="space-y-5 pt-6">
    <PageHead title="Cihazlar ve Sistem Bilgileri" sub="Açık bilgisayar, tablet ve telefonlar durumunu 5 dakikada bir bildirir; bu sayfa açıkken yarım dakikada bir."><div className="flex flex-wrap gap-3">
      <button className="btn-ghost" disabled={busy} onClick={() => run(async () => { await api.askDevices(); await load(); return "Açık cihazlardan yeni bilgi istendi. 15 saniye içinde burada görünür."; })}><RefreshCw size={18} /> Yenile</button>
      <button className="btn-ghost" disabled={!shown.length} onClick={save}><FileDown size={18} /> Rapor indir (Excel)</button>
      <button className="btn-ghost" disabled={busy || !devices?.length} onClick={send}><Send size={18} /> WhatsApp'a gönder</button>
    </div></PageHead>
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
    {!devices && !err && <Loading />}
    {devices && !devices.length && <Empty icon={Monitor} title="Henüz haber gelmedi" text="Uygulamanın açıldığı her bilgisayar, tablet ve telefon burada görünür." />}
    {!!devices?.length && <div className="flex flex-wrap gap-2">{(Object.keys(FILTERS) as Filter[]).map((f) => <Chip key={f} on={filter === f} onClick={() => setFilter(f)} count={devices.filter(FILTERS[f][1]).length}>{FILTERS[f][0]}</Chip>)}</div>}
    {!!devices?.length && !shown.length && <Empty icon={Monitor} title={filter === "on" ? "Şu an açık cihaz yok" : "Kapalı cihaz yok"} />}
    {shown.map((d) => <DeviceCard key={d.id} d={d} busy={busy} forget={() => forget(d)} />)}
  </div>;
}

function DeviceCard({ d, busy, forget }: { d: Device; busy: boolean; forget: () => void }) {
  const diskUsed = d.disk_free !== null && d.disk_total ? Math.round((1 - d.disk_free / d.disk_total) * 100) : null, used = usedRam(d);
  const bad = (key: string) => d.problems.some((p) => p.key === key), Icon = ICONS[d.info?.kind ?? "desktop"], web = d.info?.source === "web", cpu = d.info?.cpuNow ?? d.cpu_pct;
  return <section className="card space-y-4" aria-label={d.name}>
    <div className="flex flex-wrap items-center gap-3"><Icon size={26} className="shrink-0 text-caramel" aria-hidden="true" />
      <div className="mr-auto min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="min-w-0 break-words text-xl">{d.name}</h2><Pill tone={d.live ? "ok" : "plain"}>{d.live ? "Şimdi açık" : "Kapalı"}</Pill></div>
        <p className="text-sm opacity-70">Son haber {ago(d.last_seen)} · {d.user_name}</p></div>
      <button className="btn-ghost !px-3" disabled={busy} onClick={forget} aria-label={`${d.name} cihazını listeden çıkar`} title="Listeden çıkar"><Trash2 size={18} /></button></div>
    {d.problems.length > 0 && <ul className="space-y-1 rounded-xl bg-amber-200 px-4 py-3 text-amber-950">{d.problems.map((p) => <li key={p.key} className="flex gap-2 font-medium"><AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" /> {p.text}</li>)}</ul>}
    {!web && <div className="grid gap-3 sm:grid-cols-3">
      <Meter label="Bellek" value={d.ram_pct} hint={used !== null ? `${gb(used)} kullanılıyor, ${gb(d.info!.ramFree!)} boş` : d.ram ? `toplam ${gb(d.ram)}` : ""} bad={bad("ram")} />
      <Meter label="İşlemci" value={cpu} hint={d.info?.realCores || d.cores ? `${d.info?.realCores ?? d.cores} çekirdek` : ""} bad={bad("cpu")} />
      <Meter label="Disk" value={diskUsed} hint={d.disk_free !== null ? `${gb(d.disk_free)} boş` : "okunamadı"} bad={bad("disk")} />
    </div>}
    <div className="grid gap-x-8 gap-y-4 lg:grid-cols-3">{Object.entries(deviceFields(d)).map(([title, fields]) => <div key={title} className="min-w-0"><h3 className="mb-1 text-lg">{title}</h3>
      <dl className="text-[0.95rem]">{fields.map((f) => <Row key={f[0]} f={f} none={missing(d)} />)}</dl></div>)}</div>
    {!web && <details><summary className="cursor-pointer py-2 font-semibold">Son 7 gün ve hatalar{d.errors.length ? ` (${d.errors.length} hata kaydı)` : ""}</summary>
      <table className="w-full text-left tabular-nums"><thead><tr className="text-sm opacity-70"><th className="py-1 font-medium">Gün</th><th className="font-medium">Bellek ort.</th><th className="font-medium">İşlemci ort.</th><th className="font-medium">Uygulama en çok</th></tr></thead>
        <tbody>{d.days.map((x) => <tr key={x.day} className="border-t border-espresso/10 dark:border-cream/10"><td className="py-1.5">{new Date(`${x.day}T12:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" })}</td><td>%{x.ram}</td><td>%{x.cpu}</td><td>{x.app} MB</td></tr>)}</tbody></table>
      {d.errors.length ? <ul className="mt-3">{d.errors.map((e) => <li key={e.id} className="border-t border-espresso/10 py-2 dark:border-cream/10"><b>{ERRORS[e.type]}</b>{e.count > 1 && ` (${e.count} kez)`} <span className="text-sm opacity-70">{fmtDate(e.ts)}</span><div className="break-words text-sm opacity-80">{e.message}</div></li>)}</ul> : <p className="mt-3 opacity-80">Son 30 günde hata kaydı yok.</p>}
    </details>}
  </section>;
}

const Row = ({ f: [label, value], none }: { f: Field; none: string }) => <div className="flex justify-between gap-4 border-b border-espresso/10 py-1.5 last:border-0 dark:border-cream/10"><dt className="shrink-0 opacity-70">{label}</dt><dd className={`min-w-0 break-words text-right ${value ? "" : "italic opacity-60"}`}>{value ?? none}</dd></div>;
const pct = (n: number | null) => (n === null ? "?" : `%${n}`);
const Meter = ({ label, value, hint, bad }: { label: string; value: number | null; hint: string; bad: boolean }) => (
  <div><div className="flex items-baseline justify-between gap-2"><span className="opacity-80">{label}</span><b className="text-lg tabular-nums">{pct(value)}</b></div>
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-espresso/15 dark:bg-cream/20"><div className={`h-full rounded-full ${bad ? "bg-red-700 dark:bg-red-500" : "bg-caramel"}`} style={{ width: `${value ?? 0}%` }} /></div>
    <div className="mt-1 text-sm opacity-70">{hint}</div></div>
);
