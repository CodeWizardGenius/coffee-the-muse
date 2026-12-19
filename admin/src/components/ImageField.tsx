import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { api, errorText } from "../api/client";
import { toWebp } from "../lib/image";

/** Dosya seçerek veya sürükleyip bırakarak yükler; görseller WebP'ye çevrilir. */
export function ImageField({ value, onChange, label }: { value?: string; onChange: (url: string) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const send = async (file?: File | null) => {
    if (!file) return;
    setBusy(true); setErr("");
    try { onChange((await api.upload(await toWebp(file))).url); }
    catch (e) { setErr(errorText(e)); }
    finally { setBusy(false); }
  };

  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); send(e.dataTransfer.files[0]); }}>
      <span className="label">{label}</span>
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-espresso/30 p-3 dark:border-cream/30">
        {value && /\.(webp|jpg|png)/.test(value) && <img src={value.startsWith("http") ? value : undefined} alt="" className="h-14 w-14 rounded-lg object-cover" />}
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>
          <Upload size={18} /> {busy ? "Yükleniyor…" : "Fotoğraf seç ya da sürükle"}
        </button>
        <input ref={input} type="file" accept="image/*,video/mp4" hidden onChange={(e) => send(e.target.files?.[0])} />
      </div>
      {value && <p className="mt-1 break-all text-xs opacity-60">{value}</p>}
      {err && <p className="text-sm text-red-600">{err}</p>}
    </div>
  );
}
