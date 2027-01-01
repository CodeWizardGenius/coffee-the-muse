import { useRef, useState } from "react";
import { Film, ImagePlus, Trash2, Upload } from "lucide-react";
import { api, errorText, mediaSrc } from "../api/client";
import { toWebp } from "../lib/image";

/** Dosya seçerek veya sürükleyip bırakarak yükler; görseller WebP'ye çevrilir. */
export function ImageField({ value, onChange, label, video, clearable }: { value?: string; onChange: (url: string) => void; label: string; video?: boolean; clearable?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");

  const send = async (file?: File | null) => {
    if (!file || busy) return;
    if (!file.type.startsWith(video ? "video/mp4" : "image/")) { setErr(video ? "Bu alana MP4 video seçin." : "Bu alana fotoğraf seçin."); return; }
    setBusy(true); setErr("");
    try { onChange((await api.upload(await toWebp(file))).url); }
    catch (e) { setErr(errorText(e)); }
    finally { setBusy(false); }
  };
  const Icon = video ? Film : ImagePlus;

  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); send(e.dataTransfer.files[0]); }}>
      <span className="label">{label}</span>
      <div className={`flex flex-wrap items-center gap-2 rounded-xl border border-dashed p-4 ${over ? "border-caramel bg-caramel/15" : "border-espresso/30 dark:border-cream/30"}`}>
        {value && !video ? <img src={mediaSrc(value)} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
          : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-caramel/15"><Icon size={28} strokeWidth={1.5} aria-hidden="true" /></span>}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}><Upload size={18} /> {busy ? "Yükleniyor…" : value ? "Değiştir" : video ? "Video seç ya da sürükle" : "Fotoğraf seç ya da sürükle"}</button>
          {clearable && value && <button type="button" className="btn-ghost btn-icon" disabled={busy} onClick={() => onChange("")} aria-label={`${label}: kaldır`} title="Kaldır"><Trash2 size={18} /></button>}
          {video && value && <span className="w-full truncate text-sm opacity-70">{value.split("/").pop()}</span>}
        </div>
        <input ref={input} type="file" accept={video ? "video/mp4" : "image/*"} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; send(f); }} />
      </div>
      {err && <p role="alert" className="mt-1 text-sm font-medium text-red-600 dark:text-red-400">{err}</p>}
    </div>
  );
}
