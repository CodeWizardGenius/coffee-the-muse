import { useEffect, useRef, useState } from "react";

/* Uygulama içi soru ve uyarı kutusu. window.confirm / window.alert KULLANMAYIN: Windows'ta Electron, bu kutular
   kapandıktan sonra klavyeyi sayfaya geri vermiyor ve hiçbir alana yazı yazılamıyor. */
type Request = { text: string; yes: string; no?: string; done: (v: boolean) => void };
let show: ((r: Request) => void) | null = null;
/** Açık soruyu "Vazgeç" sayıp kapatır (kasa kilitlenince soruyu başkası yanıtlamasın). */
export let dismissDialog = () => {};

const open = (text: string, yes: string, no?: string) =>
  new Promise<boolean>((done) => (show ? show({ text, yes, no, done }) : done(false)));

/** Soru sorar; "Vazgeç" ve Esc false döndürür. */
export const ask = (text: string, yes = "Tamam") => open(text, yes, "Vazgeç");
export const tell = (text: string) => open(text, "Tamam");
export const confirmDelete = (what: string) => ask(`"${what}" silinsin mi?\n\n30 gün boyunca Çöp Kutusu'ndan geri alabilirsiniz.`, "Sil");
/** Kaydedilmemiş değişiklik yoksa sormadan true döner. */
export const confirmLeave = async () => !(window as any).__museDirty || ask("Kaydedilmemiş değişiklikler var. Yine de ayrılmak istiyor musunuz?", "Ayrıl");

export function Dialogs() {
  const [req, setReq] = useState<Request | null>(null);
  const current = useRef<Request | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  const close = (value: boolean) => {
    const r = current.current;
    current.current = null; setReq(null);
    r?.done(value);
  };
  useEffect(() => {
    show = (r) => {
      current.current?.done(false);
      if (!current.current) back.current = document.activeElement as HTMLElement | null;
      current.current = r; setReq(r);
    };
    dismissDialog = () => { if (current.current) close(false); };
    return () => { show = null; dismissDialog = () => {}; };
  }, []);
  useEffect(() => {
    if (!req) return;
    // Kutu açıkken klavye yalnızca kutuya çalışır (alttaki pencere Esc ile kapanmasın, Ctrl+S kaydetmesin)
    const h = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === "Escape") close(false);
      if (e.key === "Tab") {
        const buttons = [...box.current!.querySelectorAll("button")];
        buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1) % buttons.length].focus();
      }
    };
    window.addEventListener("keydown", h, true);
    return () => { window.removeEventListener("keydown", h, true); if (back.current?.isConnected) back.current.focus(); };
  }, [req]);

  if (!req) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div ref={box} role="alertdialog" aria-modal="true" aria-describedby="dialog-text" className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl bg-cream p-6 text-espresso shadow-2xl dark:border dark:border-cream/15 dark:bg-espresso dark:text-cream">
        <p id="dialog-text" className="mb-6 whitespace-pre-line text-base">{req.text}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {req.no && <button className="btn-ghost" onClick={() => close(false)}>{req.no}</button>}
          <button key={req.text} autoFocus className="btn-primary" onClick={() => close(true)}>{req.yes}</button>
        </div>
      </div>
    </div>
  );
}
