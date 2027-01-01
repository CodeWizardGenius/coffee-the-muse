import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, Megaphone, Plus, Trash2 } from "lucide-react";
import { useContent } from "../lib/useContent";
import { ContentPage } from "../components/PublishBar";
import { Empty, Field, Pill, Toggle } from "../components/ui";
import { confirmDelete, tell } from "../lib/dialog";
import { toTrash } from "../lib/trash";
import { ImageField } from "../components/ImageField";
import { Thumb } from "../components/Thumb";
import type { Announcement, AnnouncementsDoc } from "../api/types";

const day = (d?: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "long", ...(d.startsWith(String(new Date().getFullYear())) ? {} : { year: "numeric" }) }) : "");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
/** Sitedeki kuralla aynıdır (assets/js/config.js > MUSE_ANNOUNCEMENTS). */
const stateOf = (a: Announcement): ["ok" | "wait" | "plain" | "bad", string] =>
  !a.title.trim() ? ["bad", "Başlık eksik"] : !a.active ? ["plain", "Kapalı"] : a.end && a.end < today() ? ["plain", "Süresi doldu"] : a.start && a.start > today() ? ["wait", `${day(a.start)} başlar`] : ["ok", "Gösterimde"];

export function AnnouncementsPage() {
  const c = useContent<AnnouncementsDoc>("announcements", { items: [] });
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState("");
  const items = c.data.items;
  const set = (id: string, p: Partial<Announcement>) => c.update((d) => ({ items: d.items.map((i) => (i.id === id ? { ...i, ...p } : i)) }));
  const add = () => { const id = crypto.randomUUID(); c.update((d) => ({ items: [{ id, title: "", text: "", banner: true, active: true, start: today() }, ...d.items] })); setOpen(id); };
  useEffect(() => { if (params.get("yeni") && !c.loading && !c.failed) { setParams({}, { replace: true }); add(); } }, [params, c.loading, c.failed]);
  const publish = () => {
    const bad = items.find((a) => !a.title.trim() || (a.start && a.end && a.end < a.start));
    if (!bad) return c.publish();
    setOpen(bad.id); tell(!bad.title.trim() ? "Başlığı boş bir duyuru var. Başlık yazın ya da duyuruyu silin." : `"${bad.title}" duyurusunun bitişi başlangıcından önce.`);
  };
  const button = <button className="btn-primary" onClick={add}><Plus size={20} /> Yeni duyuru</button>;

  return (
    <ContentPage title="Duyurular" c={c} onPublish={publish} sub="Kampanya, tatil ya da etkinlik haberleri. Bitiş tarihi geçen duyuru sitede kendiliğinden kaybolur.">
      {!items.length ? <Empty icon={Megaphone} title="Henüz duyuru yok" text="Örneğin: “Bu hafta ikinci kahve bizden” ya da “Bayramın ilk günü kapalıyız”.">{button}</Empty> : <div className="space-y-4">
        <div className="flex justify-end">{button}</div>
        {items.map((a) => { const [tone, label] = stateOf(a), on = open === a.id; return (
          <article key={a.id} className="card !p-0">
            <div className="flex items-center gap-4 p-4">
              <button className="flex min-w-0 flex-1 items-center gap-4 rounded-xl text-left" aria-expanded={on} onClick={() => setOpen(on ? "" : a.id)}>
                <Thumb src={a.image} icon={Megaphone} />
                <span className="min-w-0 flex-1"><b className="block truncate text-base">{a.title || "Yeni duyuru"}</b><span className="block truncate text-sm opacity-70">{[a.end ? `${day(a.start) || "Hemen"} – ${day(a.end)}` : a.start ? `${day(a.start)} tarihinden beri` : "Süresiz", a.text].filter(Boolean).join(" · ")}</span></span>
                <Pill tone={tone}>{label}</Pill><ChevronDown size={20} className={`shrink-0 transition ${on ? "rotate-180" : ""}`} />
              </button>
              <Toggle label={`${a.title || "Duyuru"} açık`} hideLabel checked={a.active} onChange={(v) => set(a.id, { active: v })} />
            </div>
            {on && <div className="space-y-4 border-t border-espresso/10 p-6 dark:border-cream/15">
              <Field label="Başlık"><input className="field" autoFocus={!a.title} value={a.title} onChange={(e) => set(a.id, { title: e.target.value })} /></Field>
              <Field label="Metin"><textarea className="field" value={a.text} onChange={(e) => set(a.id, { text: e.target.value })} /></Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Başlangıç (boşsa hemen)"><input className="field" type="date" value={a.start || ""} onChange={(e) => set(a.id, { start: e.target.value })} /></Field>
                <Field label="Bitiş (boşsa siz kapatana dek)"><input className="field" type="date" min={a.start} value={a.end || ""} onChange={(e) => set(a.id, { end: e.target.value })} /></Field>
              </div>
              <ImageField label="Fotoğraf (isteğe bağlı)" clearable value={a.image} onChange={(u) => set(a.id, { image: u })} />
              <div className="flex flex-wrap items-center gap-2"><div className="mr-auto"><Toggle label="Sitenin en üstünde ince şerit olarak göster" checked={a.banner} onChange={(v) => set(a.id, { banner: v })} /></div>
                <button className="btn-ghost" onClick={async () => { if (!a.title.trim() && !a.text.trim() ? true : (await confirmDelete(a.title || "Duyuru")) && (await toTrash("announcements", a.title, a))) c.update((d) => ({ items: d.items.filter((x) => x.id !== a.id) })); }}><Trash2 size={18} /> Sil</button></div>
            </div>}
          </article>
        ); })}
      </div>}
    </ContentPage>
  );
}
