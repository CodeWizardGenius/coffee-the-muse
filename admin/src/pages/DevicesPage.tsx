import { useEffect, useState } from "react";
import { AlertTriangle, Monitor, RefreshCw, Send, Trash2 } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { ask } from "../lib/dialog";
import { clock, fmtDay } from "../lib/pos";
import { failReason } from "../lib/whatsapp";
import { Empty, fmtDate, Loading, Notice, PageHead, Pill } from "../components/ui";
import type { Device, DeviceErrorType } from "../api/types";

const ERRORS: Record<DeviceErrorType, string> = { crash: "Uygulama çöktü", hang: "Uygulama dondu", part: "Bir parçası kapandı", ui: "Ekranda hata" };
const REFRESH = 60_000;
const gb = (mb: number) => `${(mb / 1024).toLocaleString("tr-TR", { maximumFractionDigits: mb < 10240 ? 1 : 0 })} GB`;
const pct = (n: number | null) => (n === null ? "?" : `%${n}`);
const hours = (h: number) => (h < 1 ? "1 saatten az" : h < 48 ? `${h} saat` : `${Math.round(h / 24)} gün`);

export function DevicesPage() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => api.devices().then((r) => { setDevices(r.devices); });
  useEffect(() => {
    load().catch((e) => setErr(errorText(e)));
    const t = setInterval(() => load().catch(() => {}), REFRESH);
    return () => clearInterval(t);
  }, []);
  const run = async (fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true); setErr(""); setMsg("");
    try { setMsg((await fn()) || ""); } catch (e) { setErr(e instanceof ApiError && e.code === "whatsapp_failed" ? `Özet gitmedi. ${failReason(e.info.reason)}` : errorText(e)); }
    setBusy(false);
  };
  const forget = async (d: Device) => {
    if (await ask(`${d.name} listeden çıkarılsın mı?\n\nÖlçümleri ve hata kayıtları silinir. Uygulama o bilgisayarda yeniden açılırsa listeye geri gelir.`, "Çıkar")) run(async () => { await api.forgetDevice(d.id); await load(); });
  };
  const send = async () => { if (await ask("Cihaz özeti şimdi WhatsApp'tan gönderilsin mi?", "Gönder")) run(async () => { await api.sendDeviceSummary(); return "Meta mesajı kabul etti. Telefona geldiğini kontrol edin."; }); };

  return <div className="space-y-5 pt-6">
    <PageHead title="Cihazlar" sub="Bilgisayarlar açılışta ve 15 dakikada bir durumunu bildirir.">
      <button className="btn-ghost" disabled={busy} onClick={() => run(load)}><RefreshCw size={18} /> Yenile</button>
      <button className="btn-ghost" disabled={busy || !devices?.length} onClick={send}><Send size={18} /> WhatsApp'a gönder</button>
    </PageHead>
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
    {!devices && !err && <Loading />}
    {devices && !devices.length && <Empty icon={Monitor} title="Henüz haber gelmedi" text="Bilgisayarlar uygulamanın 0.1.25 ve sonraki sürümüyle açılınca burada görünür." />}
    <div className="grid items-start gap-5 xl:grid-cols-2">{devices?.map((d) => <DeviceCard key={d.id} d={d} busy={busy} forget={() => forget(d)} />)}</div>
  </div>;
}

function DeviceCard({ d, busy, forget }: { d: Device; busy: boolean; forget: () => void }) {
  const diskUsed = d.disk_free !== null && d.disk_total ? Math.round((1 - d.disk_free / d.disk_total) * 100) : null;
  const bad = (key: string) => d.problems.some((p) => p.key === key);
  return <section className="card space-y-4" aria-label={d.name}>
    <div className="flex flex-wrap items-center gap-3"><Monitor size={26} className="shrink-0 text-caramel" aria-hidden="true" />
      <div className="mr-auto min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="min-w-0 break-words text-xl">{d.name}</h2><Pill tone={d.live ? "ok" : "plain"}>{d.live ? "Şimdi açık" : "Kapalı"}</Pill></div>
        <p className="text-sm opacity-70">Son haber {fmtDay(d.last_seen)} {clock(d.last_seen)} · {d.user_name}</p></div>
      <button className="btn-ghost !px-3" disabled={busy} onClick={forget} aria-label={`${d.name} cihazını listeden çıkar`} title="Listeden çıkar"><Trash2 size={18} /></button></div>
    {d.problems.length > 0 && <ul className="space-y-1 rounded-xl bg-amber-200 px-4 py-3 text-amber-950">{d.problems.map((p) => <li key={p.key} className="flex gap-2 font-medium"><AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" /> {p.text}</li>)}</ul>}
    <div className="grid gap-3 sm:grid-cols-3">
      <Meter label="Bellek" value={d.ram_pct} hint={d.ram ? `toplam ${gb(d.ram)}` : ""} bad={bad("ram")} />
      <Meter label="İşlemci" value={d.cpu_pct} hint={d.cores ? `${d.cores} çekirdek` : ""} bad={bad("cpu")} />
      <Meter label="Disk" value={diskUsed} hint={d.disk_free !== null ? `${gb(d.disk_free)} boş` : "okunamadı"} bad={bad("disk")} />
    </div>
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <Row k="Sistem" v={[d.os, d.bits && `${d.bits} bit`].filter(Boolean).join(", ")} /><Row k="İşlemci" v={d.cpu} /><Row k="Uygulama" v={`sürüm ${d.version}${d.app_mb !== null ? `, ${d.app_mb} MB bellek kullanıyor` : ""}`} />
      <Row k="Açılış" v={`${fmtDay(d.started_at)} ${clock(d.started_at)}${d.start_ms !== null ? `, ${(d.start_ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} saniyede` : ""}`} />{d.pc_hours !== null && <Row k="Bilgisayar" v={`${hours(d.pc_hours)} önce açılmış`} />}
    </dl>
    <details><summary className="cursor-pointer py-2 font-semibold">Son 7 gün ve hatalar{d.errors.length ? ` (${d.errors.length} hata kaydı)` : ""}</summary>
      <table className="w-full text-left tabular-nums"><thead><tr className="text-sm opacity-70"><th className="py-1 font-medium">Gün</th><th className="font-medium">Bellek ort.</th><th className="font-medium">İşlemci ort.</th><th className="font-medium">Uygulama en çok</th></tr></thead>
        <tbody>{d.days.map((x) => <tr key={x.day} className="border-t border-espresso/10 dark:border-cream/10"><td className="py-1.5">{new Date(`${x.day}T12:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short", weekday: "short" })}</td><td>%{x.ram}</td><td>%{x.cpu}</td><td>{x.app} MB</td></tr>)}</tbody></table>
      {d.errors.length ? <ul className="mt-3">{d.errors.map((e) => <li key={e.id} className="border-t border-espresso/10 py-2 dark:border-cream/10"><b>{ERRORS[e.type]}</b>{e.count > 1 && ` (${e.count} kez)`} <span className="text-sm opacity-70">{fmtDate(e.ts)}</span><div className="break-words text-sm opacity-80">{e.message}</div></li>)}</ul> : <p className="mt-3 opacity-80">Son 30 günde hata kaydı yok.</p>}
    </details>
  </section>;
}

const Row = ({ k, v }: { k: string; v: string }) => <><dt className="opacity-70">{k}</dt><dd className="min-w-0 break-words">{v || "?"}</dd></>;
const Meter = ({ label, value, hint, bad }: { label: string; value: number | null; hint: string; bad: boolean }) => (
  <div><div className="flex items-baseline justify-between gap-2"><span className="opacity-80">{label}</span><b className="text-lg tabular-nums">{pct(value)}</b></div>
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-espresso/15 dark:bg-cream/20"><div className={`h-full rounded-full ${bad ? "bg-red-700 dark:bg-red-500" : "bg-caramel"}`} style={{ width: `${value ?? 0}%` }} /></div>
    <div className="mt-1 text-sm opacity-70">{hint}</div></div>
);
