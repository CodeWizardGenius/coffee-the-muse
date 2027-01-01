import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, EyeOff, ImagePlus, Trash2, Upload } from "lucide-react";
import { useContent } from "../lib/useContent";
import { ContentPage } from "../components/PublishBar";
import { Field, Notice, Toggle } from "../components/ui";
import { confirmDelete, tell } from "../lib/dialog";
import { toTrash } from "../lib/trash";
import { api, errorText, mediaSrc } from "../api/client";
import { toWebp } from "../lib/image";
import { GALLERY } from "../lib/siteDefaults";
import type { GalleryDoc, GalleryPhoto } from "../api/types";

export function GalleryPage() {
  const c = useContent<GalleryDoc>("gallery", GALLERY);
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState("");
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");
  const items = c.data.items;
  const missing = items.filter((i) => !i.alt.trim()).length;
  const first = items.find((i) => i.visible !== false)?.id;

  const add = async (list: File[]) => {
    const files = list.filter((f) => f.type.startsWith("image/"));
    if (progress || c.loading || c.failed) return;
    if (!files.length) { setErr("Yalnızca fotoğraf ekleyebilirsiniz."); return; }
    setErr("");
    const failed: string[] = []; let why = "";
    for (const [n, f] of files.entries()) {
      setProgress(`${n + 1} / ${files.length}`);
      try {
        const { url } = await api.upload(await toWebp(f));
        c.update((d) => ({ items: [...d.items, { id: crypto.randomUUID(), src: url, alt: "", visible: true }] })); // o sırada yazılanlar korunur
      } catch (e) { failed.push(f.name); why = errorText(e); }
    }
    setProgress("");
    if (failed.length) setErr(`${failed.length} fotoğraf yüklenemedi (${failed.slice(0, 4).join(", ")}). ${why}`);
  };
  const set = (id: string, p: Partial<GalleryPhoto>) => c.update((d) => ({ items: d.items.map((i) => (i.id === id ? { ...i, ...p } : i)) }));
  const move = (i: number, d: number) => { const a = [...items]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; c.update({ items: a }); };
  const remove = async (p: GalleryPhoto) => { if ((await confirmDelete(p.caption || p.alt || "Fotoğraf")) && (await toTrash("gallery", p.alt || "Fotoğraf", p))) c.update((d) => ({ items: d.items.filter((x) => x.id !== p.id) })); };

  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}>
      <ContentPage title="Galeri" c={c} sub="Sitedeki fotoğraflar bu sırayla görünür. İlk fotoğraf büyük gösterilir."
        onPublish={() => (missing ? tell(`${missing} fotoğrafta "Fotoğrafta ne var?" kutusu boş. Kırmızı çerçeveli kutuları doldurup yeniden deneyin.`) : c.publish())}>
        <div className="space-y-4">
          {err && <Notice error>{err}</Notice>}
          <button onClick={() => input.current?.click()} disabled={!!progress} className={`flex min-h-[7rem] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-4 transition ${over ? "border-caramel bg-caramel/20" : "border-espresso/25 hover:border-caramel hover:bg-caramel/10 dark:border-cream/25"}`}>
            {progress ? <Upload size={28} className="animate-pulse" /> : <ImagePlus size={28} strokeWidth={1.5} />}
            <b className="text-lg">{progress ? `Yükleniyor ${progress}` : "Fotoğraf ekle"}</b><span className="opacity-70">Tıklayıp seçin ya da fotoğrafları buraya sürükleyin. Birden fazla olabilir.</span></button>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; if (list.length) add(list); }} />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4">
            {items.map((p, i) => (
              <article key={p.id} className="card flex flex-col gap-4 overflow-hidden !p-0">
                <div className="relative">
                  <img src={mediaSrc(p.src)} alt={p.alt} loading="lazy" className={`aspect-[4/3] w-full object-cover ${p.visible === false ? "opacity-40 grayscale" : ""}`} />
                  {(p.id === first || p.visible === false) && <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-espresso/85 px-2 py-1 text-sm font-semibold text-cream">{p.visible === false ? <><EyeOff size={14} /> Gizli</> : "Büyük gösterilir"}</span>}
                </div>
                <div className="flex flex-1 flex-col gap-4 px-4 pb-4">
                  <Field label="Fotoğrafta ne var? (zorunlu)"><input className={`field ${!p.alt.trim() ? "!border-red-600" : ""}`} aria-invalid={!p.alt.trim()} placeholder="Örnek: Masada latte ve pasta" value={p.alt} onChange={(e) => set(p.id, { alt: e.target.value })} /></Field>
                  <Field label="Üstünde görünen yazı"><input className="field" placeholder="İsteğe bağlı" value={p.caption || ""} onChange={(e) => set(p.id, { caption: e.target.value })} /></Field>
                  <div className="mt-auto flex items-center gap-2">
                    <div className="mr-auto"><Toggle label="Göster" checked={p.visible !== false} onChange={(v) => set(p.id, { visible: v })} /></div>
                    <button className="btn-ghost btn-icon" disabled={!i} onClick={() => move(i, -1)} aria-label="Öne al" title="Öne al"><ArrowLeft size={18} /></button>
                    <button className="btn-ghost btn-icon" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Arkaya al" title="Arkaya al"><ArrowRight size={18} /></button>
                    <button className="btn-ghost btn-icon" onClick={() => remove(p)} aria-label="Fotoğrafı sil" title="Sil"><Trash2 size={18} /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </ContentPage>
    </div>
  );
}
