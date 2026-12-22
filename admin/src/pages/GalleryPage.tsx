import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2, Upload } from "lucide-react";
import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Toggle } from "../components/ui";
import { confirmDelete, tell } from "../lib/dialog";
import { api, errorText, mediaSrc } from "../api/client";
import { toWebp } from "../lib/image";
import { GALLERY } from "../lib/siteDefaults";
import type { GalleryDoc } from "../api/types";

export function GalleryPage() {
  const c = useContent<GalleryDoc>("gallery", GALLERY);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const items = c.data.items;

  const add = async (files: FileList | File[]) => {
    setBusy(true); setErr("");
    try {
      const added = [];
      for (const f of Array.from(files)) {
        const { url } = await api.upload(await toWebp(f));
        added.push({ id: crypto.randomUUID(), src: url, alt: "", visible: true });
      }
      c.update({ items: [...items, ...added] });
    } catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };
  const set = (id: string, p: object) => c.update({ items: items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  const move = (i: number, d: number) => { const a = [...items]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; c.update({ items: a }); };
  const missingAlt = items.some((i) => !i.alt.trim());

  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <PublishBar {...c} onSave={c.save} onPublish={() => (missingAlt ? tell("Her fotoğraf için alt metin zorunludur.") : c.publish())} />
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-3xl">Galeri</h1>
        <button className="btn-primary ml-auto" disabled={busy} onClick={() => input.current?.click()}><Upload /> {busy ? "Yükleniyor…" : "Fotoğraf yükle"}</button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && add(e.target.files)} />
      </div>
      <p className="mb-4 opacity-70">Fotoğrafları bu alana sürükleyip bırakabilirsiniz. Yüklenirken otomatik küçültülür.</p>
      {err && <p className="text-red-600">{err}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {items.map((p, i) => (
          <div key={p.id} className="card space-y-2">
            <img src={mediaSrc(p.src)} alt={p.alt} className="h-40 w-full rounded-xl object-cover" />
            <input className={`field ${!p.alt.trim() ? "border-red-500" : ""}`} placeholder="Alt metin (zorunlu)" value={p.alt} onChange={(e) => set(p.id, { alt: e.target.value })} />
            <input className="field" placeholder="Fotoğraf yazısı (isteğe bağlı)" value={p.caption || ""} onChange={(e) => set(p.id, { caption: e.target.value })} />
            <Toggle label="Sitede göster" checked={p.visible} onChange={(v) => set(p.id, { visible: v })} />
            <div className="flex gap-2">
              <button className="btn-ghost !px-3" onClick={() => move(i, -1)}><ArrowUp size={18} /></button>
              <button className="btn-ghost !px-3" onClick={() => move(i, 1)}><ArrowDown size={18} /></button>
              <button className="btn-ghost ml-auto !px-3" onClick={async () => { if (!(await confirmDelete("Fotoğraf"))) return; await api.trashAdd("gallery", p.alt || "Fotoğraf", p).catch(() => {}); c.update({ items: items.filter((x) => x.id !== p.id) }); }}><Trash2 size={18} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
