import { CalendarPlus, Copy, Trash2 } from "lucide-react";
import { useContent } from "../lib/useContent";
import { ContentPage } from "../components/PublishBar";
import { Field, Toggle } from "../components/ui";
import { ask, tell } from "../lib/dialog";
import type { DayHours, SiteDoc, SpecialDay } from "../api/types";

export const DAYS: [string, string][] = [["monday", "Pazartesi"], ["tuesday", "Salı"], ["wednesday", "Çarşamba"], ["thursday", "Perşembe"], ["friday", "Cuma"], ["saturday", "Cumartesi"], ["sunday", "Pazar"]];
const EMPTY = { name: "", description: "", phone: "", whatsapp: "", instagram: "", googleMapsUrl: "", address: { full: "" }, hours: {} } as SiteDoc;
const USUAL: DayHours = { open: "10:00", close: "24:00" };

/** Açılış ve kapanış; "24:00" ekranda 00:00 yazılır. */
export const Times = ({ label, open, close, disabled, onChange }: { label: string; open: string; close: string; disabled?: boolean; onChange: (p: { open?: string; close?: string }) => void }) => (
  <div className="flex items-center gap-2">
    <input className="field !w-32" type="time" aria-label={`${label} açılış`} disabled={disabled} value={open} onChange={(e) => onChange({ open: e.target.value })} /><span aria-hidden="true">–</span>
    <input className="field !w-32" type="time" aria-label={`${label} kapanış`} disabled={disabled} value={close === "24:00" ? "00:00" : close} onChange={(e) => onChange({ close: e.target.value === "00:00" ? "24:00" : e.target.value })} />
  </div>
);

export function BusinessPage() {
  const c = useContent<SiteDoc>("site", EMPTY, "site");
  const s = c.data;
  const up = (p: Partial<SiteDoc>) => c.update((x) => ({ ...x, ...p }));
  const text = (label: string, key: "phone" | "whatsapp" | "email" | "instagram" | "googleMapsUrl", hint?: string) =>
    <Field label={label} hint={hint}><input className="field" value={(s[key] as string) || ""} onChange={(e) => up({ [key]: e.target.value })} /></Field>;
  const special = s.specialDays || [];
  const day = (k: string) => s.hours?.[k] || USUAL;
  const copyAll = async () => {
    const m = day("monday");
    if (await ask(`Bütün günler Pazartesi ile aynı olsun mu?\n\n${m.closed ? "Kapalı" : `${m.open} – ${m.close === "24:00" ? "00:00" : m.close}`}`, "Hepsine uygula")) up({ hours: { ...s.hours, ...Object.fromEntries(DAYS.map(([k]) => [k, { ...m }])) } });
  };
  const coord = (key: "latitude" | "longitude", label: string) => <Field label={label}><input className="field" type="number" step="any" value={s.coordinates?.[key] ?? ""}
    onChange={(e) => { if (e.target.value !== "") up({ coordinates: { latitude: 0, longitude: 0, ...s.coordinates, [key]: Number(e.target.value) } }); }} /></Field>;

  return (
    <ContentPage title="İşletme" c={c} onPublish={() => (special.some((d) => !d.date) ? tell("Tarihi seçilmemiş bir özel gün var. Tarihini seçin ya da silin.") : c.publish())}
      sub={'Sitedeki "Ziyaret edin" bölümü, sayfanın altı ve arama motorları bu bilgileri kullanır.'}>
      <div className="space-y-5">
        <div className="grid items-start gap-5 2xl:grid-cols-2">
          <section className="card"><div className="mb-2 flex flex-wrap items-center gap-3"><h2 className="mr-auto text-xl">Çalışma saatleri</h2><button className="btn-ghost !min-h-[44px] !px-4 !py-2 text-sm" onClick={copyAll}><Copy size={16} /> Pazartesi'yi hepsine uygula</button></div>
            {DAYS.map(([k, label]) => { const d = day(k); const set = (p: Partial<DayHours>) => up({ hours: { ...s.hours, [k]: { ...d, ...p } } });
              return <div key={k} className="flex flex-wrap items-center gap-x-4 border-t border-espresso/10 py-1.5 dark:border-cream/10"><b className="w-24">{label}</b>
                <div className="w-32"><Toggle label={d.closed ? "Kapalı" : "Açık"} checked={!d.closed} onChange={(v) => set({ closed: !v })} /></div>
                {!d.closed && <Times label={label} open={d.open} close={d.close} onChange={set} />}</div>; })}
          </section>
          <section className="card space-y-4"><h2 className="text-xl">İletişim</h2>
            <Field label="Adres"><textarea className="field" rows={2} value={s.address?.full || ""} onChange={(e) => up({ address: { ...s.address, full: e.target.value } })} /></Field>
            <div className="grid gap-4 md:grid-cols-2">{text("Telefon", "phone")}{text("WhatsApp numarası", "whatsapp", "90 ile, boşluksuz: 905…")}</div>
            {text("E-posta", "email")}{text("Instagram adresi", "instagram")}{text("Google Haritalar adresi", "googleMapsUrl")}
            <details><summary className="min-h-[40px] cursor-pointer py-2 font-semibold">Haritadaki konum (nadiren değişir)</summary><div className="mt-2 grid grid-cols-2 gap-4">{coord("latitude", "Enlem")}{coord("longitude", "Boylam")}</div></details>
          </section>
        </div>
        <section className="card"><div className="mb-2 flex flex-wrap items-center gap-3"><div className="mr-auto"><h2 className="text-xl">Özel günler</h2><p className="opacity-70">Bayram, tatil ya da farklı saatte açıldığınız günler. O gün haftalık saatlerin yerine geçer.</p></div>
          <button className="btn-ghost" onClick={() => up({ specialDays: [...special, { date: "", label: "", closed: true }] })}><CalendarPlus size={18} /> Özel gün ekle</button></div>
          {special.map((d, i) => { const set = (p: Partial<SpecialDay>) => up({ specialDays: special.map((x, n) => (n === i ? { ...x, ...p } : x)) }); const name = d.label || `${i + 1}. özel gün`;
            return <div key={i} className="flex flex-wrap items-center gap-3 border-t border-espresso/10 py-2 dark:border-cream/10">
              <input className={`field !w-44 ${d.date ? "" : "!border-red-600"}`} type="date" aria-label={`${name} tarihi`} value={d.date} onChange={(e) => set({ date: e.target.value })} />
              <input className="field !w-56" placeholder="Bayram, tatil…" aria-label={`${name} adı`} value={d.label} onChange={(e) => set({ label: e.target.value })} />
              <Toggle label={d.closed ? "Kapalı" : "Açık"} checked={!d.closed} onChange={(v) => set({ closed: !v, ...(v ? { open: d.open || "10:00", close: d.close || "18:00" } : {}) })} />
              {!d.closed && <Times label={name} open={d.open || "10:00"} close={d.close || "18:00"} onChange={set} />}
              <button className="btn-ghost ml-auto !px-3" aria-label={`${name} sil`} onClick={() => up({ specialDays: special.filter((_, n) => n !== i) })}><Trash2 size={18} /></button></div>; })}
        </section>
      </div>
    </ContentPage>
  );
}
