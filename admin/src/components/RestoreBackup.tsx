import { useState } from "react";
import { GitCompareArrows, History, Loader2, PackagePlus, type LucideIcon } from "lucide-react";
import { api, errorText } from "../api/client";
import { allParts, count, diffRows, diffTotal, PARTS, stageText } from "../lib/backup";
import { ask } from "../lib/dialog";
import { fmtDate, Modal, Notice } from "./ui";
import type { BackupItem, BackupJob, BackupPart } from "../api/types";

/** Bölüm seçilir, yedek bugünkü verilerle karşılaştırılır, ne olacağı görülünce geri yüklenir. wait: iş bitince son hâlini döndürür. */
export function RestoreBackup({ item, job, wait, onClose }: { item: BackupItem; job: BackupJob | null; wait: () => Promise<BackupJob>; onClose: () => void }) {
  const [parts, setParts] = useState<BackupPart[]>(allParts);
  const [result, setResult] = useState<BackupJob | null>(null);
  const [busy, setBusy] = useState(false); const [done, setDone] = useState(false); const [err, setErr] = useState("");
  const rows = result ? diffRows(result.tables) : [], sum = diffTotal(rows), date = fmtDate(item.ts);
  const run = async (start: () => Promise<unknown>, after: (j: BackupJob) => void) => {
    setBusy(true); setErr("");
    try { await start(); const j = await wait(); if (j.error) throw new Error(j.error); after(j); }
    catch (e) { setErr(e instanceof Error && e.message === "backup_failed" ? "İşlem yarıda kaldı. Biraz sonra yeniden deneyin; tekrarlamanın zararı olmaz." : errorText(e)); }
    setBusy(false);
  };
  const compare = () => run(() => api.compareBackup(item.id, parts), setResult);
  const restore = async (exact: boolean) => {
    const orders = result?.tables.orders?.extra ?? 0;
    const text = exact ? `Seçilen bölümler ${date} hâline dönsün mü?\n\n${orders ? `Yedekten sonra açılan ${count(orders, "adisyon")} silinecek. ` : ""}Bundan önce bugünkü verilerin de yedeği alınır; vazgeçerseniz o yedeğe dönebilirsiniz.`
      : `${count(sum.fill)} geri getirilsin mi?\n\nVar olan hiçbir şey silinmez ve değişmez.`;
    if (await ask(text, exact ? "Bu yedeğe dön" : "Geri getir")) run(() => api.restoreBackup(item.id, parts, exact), () => setDone(true));
  };
  const toggle = (p: BackupPart) => { setResult(null); setParts(parts.includes(p) ? parts.filter((x) => x !== p) : allParts.filter((x) => x === p || parts.includes(x))); };

  return <Modal title={`Geri yükle: ${date}`} onClose={() => !busy && onClose()} footer={done ? <button className="btn-primary" onClick={onClose}>Kapat</button> : !result ? <button className="btn-primary" disabled={busy || !parts.length} onClick={compare}><GitCompareArrows size={18} /> Bugünle karşılaştır</button> : undefined}>
    <div className="space-y-4">
      {done ? <Notice>Geri yüklendi. Açık kasa ekranları kendiliğinden yenilendi.</Notice> : <>
        <fieldset disabled={busy} className="space-y-1"><legend className="mb-1 opacity-80">Hangi bölümler geri yüklensin?</legend>
          {allParts.map((p) => <label key={p} className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-espresso/5 dark:hover:bg-cream/5"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-[#C08552]" checked={parts.includes(p)} onChange={() => toggle(p)} />
            <span><b>{PARTS[p].title}</b><span className="block text-sm opacity-80">{PARTS[p].text}</span></span></label>)}</fieldset>
        {result && !rows.length && <Notice>Bugünkü veriler bu yedekle aynı. Geri yüklenecek bir şey yok.</Notice>}
        {rows.length > 0 && <>
          <table className="w-full text-left"><thead><tr className="text-sm opacity-80"><th className="pb-1 font-medium">Bugünkü verilerde</th><th className="pb-1 text-right font-medium">Eksik</th><th className="pb-1 text-right font-medium">Değişmiş</th><th className="pb-1 text-right font-medium">Sonradan eklenmiş</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label} className="border-t border-espresso/10 dark:border-cream/10"><td className="py-2 pr-2">{r.label}</td>{[r.missing, r.changed, r.extra].map((n, i) => <td key={i} className={`py-2 text-right tabular-nums ${n ? "font-semibold" : "opacity-50"}`}>{n.toLocaleString("tr-TR")}</td>)}</tr>)}</tbody></table>
          <Choice icon={PackagePlus} title="Yalnızca eksikleri geri getir" text={sum.fill ? `${count(sum.fill)} eklenir. Var olan hiçbir şey silinmez ve değişmez.` : "Eklenecek eksik kayıt yok."} disabled={busy || !sum.fill} onClick={() => restore(false)} />
          <Choice icon={History} title="Tamamen bu yedeğe dön" text={`${[sum.missing && `${count(sum.missing)} eklenir`, sum.changed && `${count(sum.changed)} eski hâline döner`, sum.extra && `yedekten sonra eklenen ${count(sum.extra)} silinir`].filter(Boolean).join(", ")}. Kim ne yaptı kayıtları silinmez.`} disabled={busy} onClick={() => restore(true)} />
        </>}
      </>}
      {busy && <p role="status" className="flex items-center gap-3 font-medium"><Loader2 className="animate-spin" /> {job?.running ? stageText(job) : "Başlıyor…"}</p>}
      {err && <Notice error>{err}</Notice>}
    </div>
  </Modal>;
}

const Choice = ({ icon: Icon, title, text, disabled, onClick }: { icon: LucideIcon; title: string; text: string; disabled: boolean; onClick: () => void }) => (
  <button className="flex w-full items-start gap-3 rounded-xl border border-espresso/20 p-4 text-left hover:border-caramel disabled:pointer-events-none disabled:opacity-50 dark:border-cream/25" disabled={disabled} onClick={onClick}>
    <Icon size={24} className="mt-0.5 shrink-0 text-caramel" aria-hidden="true" /><span><b className="block">{title}</b><span className="block text-sm opacity-80">{text}</span></span></button>
);
