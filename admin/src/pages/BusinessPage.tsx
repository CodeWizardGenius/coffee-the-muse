import { Plus, Trash2 } from "lucide-react";
import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Field, Toggle } from "../components/ui";
import type { SiteDoc } from "../api/types";

const DAYS: [string, string][] = [["monday", "Pazartesi"], ["tuesday", "Salı"], ["wednesday", "Çarşamba"], ["thursday", "Perşembe"], ["friday", "Cuma"], ["saturday", "Cumartesi"], ["sunday", "Pazar"]];
const EMPTY = { name: "", description: "", phone: "", whatsapp: "", instagram: "", googleMapsUrl: "", address: { full: "" }, hours: {} } as SiteDoc;

export function BusinessPage() {
  const c = useContent<SiteDoc>("site", EMPTY, "site");
  const s = c.data;
  const up = (p: Partial<SiteDoc>) => c.update({ ...s, ...p });
  const text = (label: string, key: "phone" | "whatsapp" | "email" | "instagram" | "googleMapsUrl") =>
    <Field label={label}><input className="field" value={(s[key] as string) || ""} onChange={(e) => up({ [key]: e.target.value })} /></Field>;
  const special = s.specialDays || [];
  return (
    <div>
      <PublishBar {...c} onSave={c.save} onPublish={c.publish} />
      <h1 className="mb-4 text-3xl">İşletme bilgileri</h1>
      <p className="mb-4 opacity-70">Buradaki bilgiler sitedeki "Ziyaret edin" bölümünü, altbilgiyi ve arama motoru verisini günceller.</p>
      <div className="card mb-6 grid gap-4 md:grid-cols-2">
        <Field label="Adres"><input className="field" value={s.address?.full || ""} onChange={(e) => up({ address: { ...s.address, full: e.target.value } })} /></Field>
        {text("Telefon", "phone")}{text("WhatsApp (905… biçiminde)", "whatsapp")}{text("E-posta", "email")}{text("Instagram bağlantısı", "instagram")}{text("Google Haritalar bağlantısı", "googleMapsUrl")}
        <Field label="Enlem"><input className="field" type="number" step="any" value={s.coordinates?.latitude ?? ""} onChange={(e) => up({ coordinates: { latitude: Number(e.target.value), longitude: s.coordinates?.longitude ?? 0 } })} /></Field>
        <Field label="Boylam"><input className="field" type="number" step="any" value={s.coordinates?.longitude ?? ""} onChange={(e) => up({ coordinates: { latitude: s.coordinates?.latitude ?? 0, longitude: Number(e.target.value) } })} /></Field>
      </div>
      <div className="card mb-6 space-y-2"><h2 className="text-xl">Haftalık çalışma saatleri</h2>
        {DAYS.map(([k, label]) => { const d = s.hours?.[k] || { open: "10:00", close: "24:00" };
          const set = (p: object) => up({ hours: { ...s.hours, [k]: { ...d, ...p } } });
          return <div key={k} className="flex flex-wrap items-center gap-3"><span className="w-28">{label}</span>
            <input className="field w-32" type="time" disabled={d.closed} value={d.open} onChange={(e) => set({ open: e.target.value })} />
            <input className="field w-32" type="time" disabled={d.closed} value={d.close === "24:00" ? "00:00" : d.close} onChange={(e) => set({ close: e.target.value === "00:00" ? "24:00" : e.target.value })} />
            <Toggle label="Kapalı" checked={!!d.closed} onChange={(v) => set({ closed: v })} /></div>; })}
      </div>
      <div className="card space-y-3"><h2 className="text-xl">Özel günler</h2>
        {special.map((d, i) => { const set = (p: object) => up({ specialDays: special.map((x, n) => (n === i ? { ...x, ...p } : x)) });
          return <div key={i} className="flex flex-wrap items-center gap-3">
            <input className="field w-44" type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} />
            <input className="field w-48" placeholder="Bayram, tatil…" value={d.label} onChange={(e) => set({ label: e.target.value })} />
            <input className="field w-32" type="time" disabled={d.closed} value={d.open || "10:00"} onChange={(e) => set({ open: e.target.value })} />
            <input className="field w-32" type="time" disabled={d.closed} value={d.close || "18:00"} onChange={(e) => set({ close: e.target.value })} />
            <Toggle label="Kapalı" checked={d.closed} onChange={(v) => set({ closed: v })} />
            <button className="btn-ghost !px-3" onClick={() => up({ specialDays: special.filter((_, n) => n !== i) })}><Trash2 size={18} /></button></div>; })}
        <button className="btn-ghost" onClick={() => up({ specialDays: [...special, { date: "", label: "", closed: true }] })}><Plus /> Özel gün ekle</button>
      </div>
    </div>
  );
}
