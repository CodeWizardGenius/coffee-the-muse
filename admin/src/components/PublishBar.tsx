import { useEffect } from "react";
import { Save, Send } from "lucide-react";

const LABEL = { new: "Yeni", draft: "Taslak", published: "Yayında", modified: "Yayında · değişiklik var" } as const;

interface Props { status: keyof typeof LABEL; dirty: boolean; message: string; error: string; stale: boolean; onSave: () => void; onPublish: () => void }

export function PublishBar({ status, dirty, message, error, stale, onSave, onPublish }: Props) {
  useEffect(() => {
    (window as any).__museDirty = dirty;
    const h = () => onSave();
    window.addEventListener("muse-save", h); // Ctrl+S
    return () => { (window as any).__museDirty = false; window.removeEventListener("muse-save", h); };
  }, [dirty, onSave]);

  return (
    <div className="sticky top-0 z-10 -mx-6 mb-6 flex flex-wrap items-center gap-3 border-b border-espresso/10 bg-cream/95 px-6 py-3 backdrop-blur dark:border-cream/15 dark:bg-espresso/95">
      <span className="rounded-full bg-caramel/20 px-3 py-1 text-sm font-semibold">{LABEL[status]}</span>
      {dirty && <span className="text-sm text-amber-700 dark:text-amber-300">Kaydedilmemiş değişiklik var</span>}
      {stale && <span className="text-sm">Son kaydedilen veri gösteriliyor</span>}
      {message && <span className="text-sm text-green-700 dark:text-green-300">{message}</span>}
      {error && <span className="text-sm text-red-600">{error}</span>}
      <div className="ml-auto flex gap-3">
        <button className="btn-ghost" onClick={onSave}><Save size={18} /> Kaydet (taslak)</button>
        <button className="btn-primary" onClick={onPublish}><Send size={18} /> Yayınla</button>
      </div>
    </div>
  );
}
