import { Plus, Trash2 } from "lucide-react";
import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Field, Toggle } from "../components/ui";
import { confirmDelete } from "../lib/dialog";
import { ImageField } from "../components/ImageField";
import { api } from "../api/client";
import type { AnnouncementsDoc } from "../api/types";

export function AnnouncementsPage() {
  const c = useContent<AnnouncementsDoc>("announcements", { items: [] });
  const items = c.data.items;
  const set = (id: string, p: object) => c.update({ items: items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
  return (
    <div>
      <PublishBar {...c} onSave={c.save} onPublish={c.publish} />
      <div className="mb-4 flex items-center"><h1 className="text-3xl">Duyurular ve kampanyalar</h1>
        <button className="btn-primary ml-auto" onClick={() => c.update({ items: [{ id: crypto.randomUUID(), title: "", text: "", banner: false, active: true, start: today }, ...items] })}><Plus /> Yeni duyuru</button></div>
      <p className="mb-4 opacity-70">Bitiş tarihi geçen duyuru sitede kendiliğinden kaybolur.</p>
      <div className="space-y-4">
        {items.map((a) => (
          <div key={a.id} className="card space-y-3">
            <Field label="Başlık"><input className="field" value={a.title} onChange={(e) => set(a.id, { title: e.target.value })} /></Field>
            <Field label="Metin"><textarea className="field" value={a.text} onChange={(e) => set(a.id, { text: e.target.value })} /></Field>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Başlangıç"><input className="field" type="date" value={a.start || ""} onChange={(e) => set(a.id, { start: e.target.value })} /></Field>
              <Field label="Bitiş"><input className="field" type="date" value={a.end || ""} onChange={(e) => set(a.id, { end: e.target.value })} /></Field>
            </div>
            <ImageField label="Görsel" value={a.image} onChange={(u) => set(a.id, { image: u })} />
            <Toggle label="Sitenin üstünde ince duyuru şeridi olarak göster" checked={a.banner} onChange={(v) => set(a.id, { banner: v })} />
            <Toggle label="Aktif" checked={a.active} onChange={(v) => set(a.id, { active: v })} />
            <button className="btn-ghost" onClick={async () => { if (!(await confirmDelete(a.title || "Duyuru"))) return; await api.trashAdd("announcements", a.title, a).catch(() => {}); c.update({ items: items.filter((x) => x.id !== a.id) }); }}><Trash2 size={18} /> Sil</button>
          </div>
        ))}
      </div>
    </div>
  );
}
