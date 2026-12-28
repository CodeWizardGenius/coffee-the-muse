import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, DatabaseBackup, Download, FileUp, History, Loader2, XCircle } from "lucide-react";
import { api, errorText } from "../api/client";
import { RestoreBackup } from "../components/RestoreBackup";
import { Empty, fmtDate, Loading, Notice, PageHead, Pill } from "../components/ui";
import { useAuth } from "../lib/auth";
import { contentText, KINDS, stageText } from "../lib/backup";
import type { BackupItem, BackupJob, BackupState } from "../api/types";

const POLL_MS = 1500;
const INSIDE = ["Satışlar, ödemeler ve kasa sayımları", "Kasa ürünleri, fotoğrafları ve masalar", "Müşterilerin Muse Kart damgaları", "Site menüsü, sayfa yazıları ve ayarlar", "Kullanıcı hesapları ve işlem geçmişi"];
const OUTSIDE = ["Sitedeki galeri fotoğrafları ve video", "WhatsApp mesajları (müşterilerin kişisel bilgisi)", "Masa çağrıları ve site sayaçları (120 günde siliniyor)", "Bilgisayar ve telefonların cihaz bilgileri"];

export function BackupsPage() {
  const { user } = useAuth();
  const full = !!user?.devices; // geri yükleme ve hesapların dosyası yalnızca süper yöneticide
  const [state, setState] = useState<BackupState | null>(null);
  const [busy, setBusy] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const [open, setOpen] = useState<BackupItem | null>(null);
  const file = useRef<HTMLInputElement>(null), alive = useRef(true);
  const load = async () => { const s = await api.backups(); if (alive.current) setState(s); return s; };
  /** İş bitene kadar sorar. Bağlantı bir an kesilirse iş sunucuda sürer, sormaya devam eder. */
  const wait = async () => {
    for (let fails = 0; ;) {
      try { const { job } = await load(); fails = 0; if (!job?.running) return job as BackupJob; }
      catch (e) { if (++fails > 5) throw e; }
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (!alive.current) throw new Error("closed");
    }
  };
  useEffect(() => {
    alive.current = true;
    load().then((s) => { if (s.job?.running) return wait(); }).catch((e) => { if (alive.current) setErr(errorText(e)); });
    return () => { alive.current = false; };
  }, []);
  const run = async (what: string, fn: () => Promise<string>) => {
    if (busy) return;
    setBusy(what); setMsg(""); setErr("");
    try { setMsg(await fn()); } catch (e) { if (alive.current) setErr(errorText(e)); }
    setBusy("");
  };
  const take = () => run("take", async () => { await api.takeBackup(); const job = await wait(); return job.error ? "" : "Yedek alındı."; });
  const save = (b: BackupItem) => run(b.id, async () => {
    const url = URL.createObjectURL(await api.backupFile(b.id)), a = document.createElement("a");
    a.href = url; a.download = `muse-yedek-${b.id}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return "Dosya hazır. İçinde satışlar ve müşteri kartları var; yalnızca güvendiğiniz bir yerde saklayın.";
  });
  const upload = (f?: File) => f && run("upload", async () => { const { item } = await api.uploadBackup(f); await load(); return `${fmtDate(item.ts)} yedeği listeye eklendi. Henüz hiçbir şey değişmedi; geri yüklemek için yanındaki düğmeye basın.`; });

  const items = state?.items ?? [], job = state?.job ?? null, last = items.find((i) => i.kind !== "upload"), failed = !job?.running && job?.error && job.type !== "compare";
  return <div className="space-y-5 pt-6">
    <PageHead title="Yedekler" sub={`Her gece ${String(state?.hour ?? 5).padStart(2, "0")}:00'te kendiliğinden alınır. Son 30 gece ve her ayın ilk yedeği bir yıl saklanır.`}><div className="flex flex-wrap gap-3">
      {full && <><input ref={file} type="file" accept=".zip" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn-ghost" disabled={!state || !!busy || !!job?.running} onClick={() => file.current?.click()}><FileUp size={18} /> {busy === "upload" ? "Yükleniyor…" : "Dosyadan yükle"}</button></>}
      <button className="btn-primary" disabled={!state || !!busy || !!job?.running} onClick={take}><DatabaseBackup size={18} /> Şimdi yedek al</button>
    </div></PageHead>
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
    {!state && !err && <Loading />}
    {state && <>
      <section className="card flex items-start gap-4" aria-label="Son durum">
        {job?.running ? <Loader2 size={28} className="shrink-0 animate-spin" /> : state.late || failed ? <AlertTriangle size={28} className="shrink-0 text-red-700 dark:text-red-400" /> : <CheckCircle2 size={28} className="shrink-0 text-green-700 dark:text-green-400" />}
        <div className="min-w-0"><h2 className="text-xl">{job?.running ? stageText(job) : last ? `Son yedek: ${fmtDate(last.ts)}` : "Henüz yedek alınmadı"}</h2>
          <p className="opacity-80">{job?.running ? "Kasa bu sırada kullanılabilir. Sayfayı kapatsanız da iş sürer." : last ? contentText(last) : "İlk yedek 15 dakika içinde kendiliğinden alınır."}</p>
          {!job?.running && failed && <p className="mt-2 font-medium">{job!.error === "backup_too_big" ? "Kayıtlar gecelik okuma sınırını aştı, yedek alınamıyor. Yazılımcınıza haber verin." : `${job!.type === "restore" ? "Geri yükleme" : "Son yedekleme"} yarıda kaldı (${fmtDate(job!.ts)}). Yeniden deneyin.`}</p>}
          {!job?.running && !failed && state.late && last && <p className="mt-2 font-medium">36 saattir yeni yedek alınamadı. "Şimdi yedek al" düğmesiyle deneyin.</p>}</div>
      </section>
      {items.length > 0 && <ul aria-label="Yedekler" className="card !py-1">{items.map((b) => <li key={b.id} className="flex flex-wrap items-center gap-3 border-b border-espresso/10 py-3 last:border-0 dark:border-cream/10">
        <div className="min-w-0 flex-1 basis-64"><div className="flex flex-wrap items-center gap-2"><b className="text-lg">{fmtDate(b.ts)}</b><Pill tone={b.kind === "auto" ? "plain" : "role"}>{KINDS[b.kind]}</Pill></div>
          <div className="text-sm opacity-80">{contentText(b)}{b.by && ` · ${b.by}`}</div></div>
        <button className="btn-ghost" disabled={!!busy} onClick={() => save(b)} aria-label={`${fmtDate(b.ts)} yedeğini indir`}><Download size={18} /> {busy === b.id ? "Hazırlanıyor…" : "İndir"}</button>
        {full && <button className="btn-ghost" disabled={!!busy || !!job?.running} onClick={() => { setMsg(""); setErr(""); setOpen(b); }} aria-label={`${fmtDate(b.ts)} yedeğini geri yükle`}><History size={18} /> Geri yükle</button>}</li>)}</ul>}
      {!items.length && <Empty icon={DatabaseBackup} title="Liste boş" text="Alınan yedekler burada görünür." />}
      <section className="card grid gap-5 md:grid-cols-2" aria-label="Yedeğin içeriği">
        <Things title="Yedekte olanlar" items={INSIDE} /><Things title="Yedekte olmayanlar" items={OUTSIDE} out />
        <p className="opacity-80 md:col-span-2">Ayda bir kez bir yedeği indirip USB belleğe koyun. İnternetteki hesaba hiç ulaşılamazsa elinizde bir kopya olur.{!full && " İndirdiğiniz dosyada kullanıcı hesapları ve işlem geçmişi bulunmaz; geri yüklemeyi süper yönetici yapar."}</p>
      </section>
    </>}
    {open && <RestoreBackup item={open} job={job} wait={wait} onClose={() => { setOpen(null); load().catch(() => {}); }} />}
  </div>;
}

const Things = ({ title, items, out }: { title: string; items: string[]; out?: boolean }) => <div><h2 className="mb-2 text-lg">{title}</h2>
  <ul className="space-y-1.5">{items.map((t) => <li key={t} className="flex gap-2">{out ? <XCircle size={20} className="mt-0.5 shrink-0 opacity-50" aria-hidden="true" /> : <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" />}{t}</li>)}</ul></div>;
