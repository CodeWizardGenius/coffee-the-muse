import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block"><span className="label">{label}</span>{children}</label>
);

export const Toggle = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <label className="flex min-h-[48px] cursor-pointer items-center gap-3">
    <input type="checkbox" className="h-6 w-6 accent-[#C08552]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);

export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-cream p-6 text-espresso dark:bg-espresso dark:text-cream">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl">{title}</h2>
          <button className="btn-ghost !px-3" onClick={onClose} aria-label="Kapat"><X /></button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const confirmDelete = (what: string) =>
  window.confirm(`"${what}" silinsin mi?\n\n30 gün boyunca Çöp Kutusu'ndan geri alabilirsiniz.`);

export const fmtDate = (ts: number) => new Date(ts).toLocaleString("tr-TR");
