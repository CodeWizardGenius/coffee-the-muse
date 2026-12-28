import { useEffect, useRef, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Search, X, type LucideIcon } from "lucide-react";

export const Field = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="block"><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-sm opacity-70">{hint}</span>}</label>
);

export const Toggle = ({ checked, onChange, label, hideLabel, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean; disabled?: boolean }) => (
  <label className={`relative flex min-h-[48px] items-center gap-3 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
    <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span aria-hidden="true" className="switch" />
    <span className={hideLabel ? "sr-only" : ""}>{label}</span>
  </label>
);

/** Kaydırınca başlık ve alttaki düğmeler yerinde kalır. Düğme `footer` içindeyse formu `form` özniteliğiyle gönderir. */
export const Modal = ({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) => {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[min(90vh,100%)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-cream text-espresso shadow-2xl dark:border dark:border-cream/15 dark:bg-espresso dark:text-cream">
        <div className="flex shrink-0 items-center justify-between gap-3 px-6 pb-3 pt-5">
          <h2 className="min-w-0 text-2xl">{title}</h2>
          <button className="btn-ghost !px-3" onClick={onClose} aria-label="Kapat"><X /></button>
        </div>
        <div className="min-h-0 overflow-auto px-6 pb-6 pt-1">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-espresso/10 px-6 py-4 dark:border-cream/15">{footer}</div>}
      </div>
    </div>
  );
};

/** Sayfanın başlığı, tek cümlelik açıklaması ve sağda işlemleri. */
export const PageHead = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">
    <div className="mr-auto min-w-0"><h1 className="text-3xl">{title}</h1>{sub && <p className="mt-1 opacity-80">{sub}</p>}</div>
    {children}
  </div>
);

export const Notice = ({ error, children }: { error?: boolean; children: ReactNode }) => (
  <div role={error ? "alert" : "status"} className={`flex items-center gap-3 rounded-xl px-4 py-3 font-medium ${error ? "bg-red-700 text-white" : "bg-green-200 text-green-950"}`}>
    {error ? <AlertTriangle size={20} className="shrink-0" /> : <CheckCircle2 size={20} className="shrink-0" />}<span className="min-w-0">{children}</span>
  </div>
);

export const Loading = ({ text = "Yükleniyor…" }: { text?: string }) => <div role="status" className="card flex items-center gap-3"><Loader2 className="animate-spin" /> {text}</div>;

/** Boş liste: ne yapılacağını söyler, varsa düğmesi içindedir. */
export const Empty = ({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: ReactNode; children?: ReactNode }) => (
  <div className="card flex flex-col items-center gap-2 py-12 text-center">
    <Icon size={40} strokeWidth={1.5} className="text-caramel" aria-hidden="true" />
    <p className="text-xl font-semibold">{title}</p>
    {text && <p className="max-w-lg opacity-80">{text}</p>}
    {children && <div className="mt-3">{children}</div>}
  </div>
);

export const SearchBox = ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) => {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="relative min-w-[14rem] flex-1">
      <Search className="pointer-events-none absolute left-3 top-3.5 opacity-50" size={20} />
      <input ref={input} className="field !px-10" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      {value && <button className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-lg opacity-60 hover:opacity-100" onClick={() => { onChange(""); input.current?.focus(); }} aria-label="Aramayı temizle"><X size={18} /></button>}
    </div>
  );
};

export const Chip = ({ on, onClick, count, children }: { on: boolean; onClick: () => void; count?: number; children: ReactNode }) => (
  <button type="button" aria-pressed={on} className={`chip ${on ? "chip-on" : ""}`} onClick={onClick}>{children}{count !== undefined && <span className="tabular-nums opacity-70">{count}</span>}</button>
);

/** Sayfa içindeki bölümler. */
export const Tabs = <K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: readonly (readonly [K, string])[] }) => (
  <div className="flex flex-wrap gap-6 border-b border-espresso/15 dark:border-cream/15">
    {items.map(([k, label]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)} className={`tab ${value === k ? "tab-on" : ""}`}>{label}</button>)}
  </div>
);

const TONES = { ok: "bg-green-200 text-green-950", wait: "bg-amber-200 text-amber-950", bad: "bg-red-700 text-white", info: "bg-sky-200 text-sky-950", plain: "bg-espresso/10 dark:bg-cream/15", role: "bg-caramel/25" };
export const Pill = ({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) => <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ${TONES[tone]}`}>{children}</span>;

/** Ad emojiyle başlayabilir; charAt emojiyi ortadan böler. */
export const initialOf = (name: string) => ([...name.trim()][0] || "?").toLocaleUpperCase("tr");
export const Initial = ({ name }: { name: string }) => <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-caramel/25 text-lg font-semibold">{initialOf(name)}</span>;

export const fmtDate = (ts: number) => new Date(ts).toLocaleString("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
