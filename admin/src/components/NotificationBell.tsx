import { confirmLeave } from "../lib/dialog";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, BellOff, Check, HandPlatter, ReceiptText, Star } from "lucide-react";
import { errorText } from "../api/client";
import { callText, useNotifications } from "../lib/notifications";
import { PHONE } from "../lib/phone";
import { Toggle, fmtDate } from "./ui";

const ago = (ts: number) => { const m = Math.max(0, Math.floor((Date.now() - ts) / 60000)); return m < 1 ? "az önce" : m < 60 ? `${m} dk önce` : `${Math.floor(m / 60)} sa ${m % 60} dk önce`; };

export function NotificationBell() {
  const { calls, news, unread, problem, sound, setSound, desktop, setDesktop, closeCall, markRead, test } = useNotifications();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const hide = () => { setOpen(false); markRead(); };

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) hide(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    window.addEventListener("mousedown", click); window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", click); window.removeEventListener("keydown", key); };
  }, [open]);

  const done = async (id: string) => {
    setBusy(id); setErr("");
    try { await closeCall(id); } catch (e) { setErr(errorText(e)); } finally { setBusy(""); }
  };

  return (
    <div className="relative" ref={root}>
      <button className={`btn-ghost relative !px-3 ${calls.length ? "!border-caramel !bg-caramel !text-espresso" : ""}`} aria-expanded={open} aria-label={`Bildirimler${unread ? `, ${unread} yeni` : ""}`} onClick={() => (open ? hide() : setOpen(true))}>
        {sound ? <Bell /> : <BellOff />}
        {unread > 0 && <span className="absolute -right-2 -top-2 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-red-700 px-1.5 text-xs font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Bildirimler" className="absolute right-0 top-full z-40 mt-2 max-h-[calc(100vh-150px)] w-[min(380px,calc(100vw-2rem))] overflow-auto rounded-2xl border border-espresso/15 bg-cream p-4 shadow-xl dark:border-cream/20 dark:bg-[#2A1E18]">
          <h2 className="text-xl">Bildirimler</h2>
          {problem && <p className="mt-3 flex gap-2 rounded-xl bg-amber-200 p-3 text-sm font-medium text-amber-950"><AlertTriangle size={18} className="shrink-0" /> {problem}</p>}
          {err && <p role="alert" className="mt-3 rounded-xl bg-red-700 p-3 text-sm font-medium text-white">{err}</p>}

          <h3 className="mb-2 mt-4 text-base">Masa çağrıları</h3>
          {calls.map((c) => (
            <div key={c.id} className="mb-2 flex items-center gap-3 rounded-xl bg-caramel/25 p-3">
              {c.type === "bill" ? <ReceiptText className="shrink-0" /> : <HandPlatter className="shrink-0" />}
              <div className="min-w-0 flex-1"><b>Masa {c.masa}</b><div className="text-sm">{callText(c)} · {ago(c.createdAt)}</div></div>
              <button className="btn-primary !min-h-[40px] !px-3 !py-2 text-sm" disabled={busy === c.id} onClick={() => done(c.id)}><Check size={16} /> Tamam</button>
            </div>
          ))}
          {!calls.length && !problem && <p className="text-sm opacity-70">Bekleyen masa yok.</p>}

          <h3 className="mb-2 mt-4 text-base">Yeni Google yorumları</h3>
          {news.slice(0, 5).map((n) => (
            <button key={n.id} className="mb-1 flex w-full gap-3 rounded-xl p-3 text-left hover:bg-caramel/15"
              onClick={async () => { if (!(await confirmLeave())) return; hide(); nav("/yorumlar"); }}>
              <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${n.read ? "" : "bg-red-700"}`} />
              <span className="min-w-0 flex-1"><span className="flex items-center gap-1"><b className="truncate">{n.author}</b><span className="ml-auto flex shrink-0 items-center gap-1 text-sm">{n.rating} <Star size={13} fill="currentColor" className="text-caramel" /></span></span>
                <span className="line-clamp-2 text-sm opacity-80">{n.text || "Yazısız puan"}</span>
                <span className="text-xs opacity-60">{Date.parse(n.time) ? fmtDate(Date.parse(n.time)) : ""}</span></span>
            </button>
          ))}
          {!news.length && <p className="text-sm opacity-70">Yeni yorum gelince burada görünür.</p>}

          <div className="mt-4 border-t border-espresso/10 pt-2 dark:border-cream/15">
            <Toggle checked={sound} onChange={setSound} label="Bildirim sesi" />
            {PHONE ? <p className="text-sm opacity-70">Uygulama ekranda açıkken çalar. Telefon kilitliyken haber vermez.</p> : <Toggle checked={desktop} onChange={setDesktop} label="Windows bildirimi göster" />}
            <button className="btn-ghost mt-2 w-full" onClick={test}><Bell size={18} /> Bildirimi dene</button>
          </div>
        </div>
      )}
    </div>
  );
}
