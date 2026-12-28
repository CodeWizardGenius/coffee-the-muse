// Masa çağrısı, WhatsApp mesajı ve yeni Google yorumu bildirimleri: ses + Windows bildirimi + uygulama içi liste.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, errorText } from "../api/client";
import { useAuth } from "./auth";
import { toastText } from "./emoji";
import { messageText, personName, pollChats, unreadChats, useFacebookChats } from "./facebookChats";
import { chatName, onIncoming, unreadOf, useInbox, useInboxLine } from "./inbox";
import { PHONE } from "./phone";
import { messageLabel } from "./whatsapp";
import { reportNow } from "./deviceReport";
import type { GReview, TableCall } from "../api/types";

const CALLS_EVERY = 10_000, REVIEWS_EVERY = 5 * 60_000;
const SEEN_PAGE = "muse-seen-facebook", SEEN_CALLS = "muse-seen-calls", SEEN_REVIEWS = "muse-seen-reviews", NEWS = "muse-new-reviews", SOUND = "muse-sound", DESKTOP = "muse-desktop-notify";

export interface ReviewNews { id: string; author: string; rating: number; text: string; time: string; read: boolean }
export const needsReply = (r: GReview) => !r.reply || r.reply.state === "rejected";
export const callText = (c: TableCall) => (c.type === "bill" ? "Hesap istiyor" : "Garson çağırıyor");

const bridge = () => (window as any).muse as { showWindow?: () => void; attention?: () => void } | undefined;
const readList = <T,>(key: string): T[] | null => {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return Array.isArray(v) ? v : null; } catch { return null; }
};
const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

let audio: AudioContext | null = null;
// Telefon, sayfaya bir kez dokunulmadan ses çalmaya izin vermez
if (PHONE) window.addEventListener("pointerup", () => { audio ??= new AudioContext(); audio.resume().catch(() => {}); }, { once: true });
type Kind = "call" | "review" | "message" | "order";
const NOTES: Record<Kind, number[]> = { call: [784, 1046, 1318, 784, 1046, 1318], review: [659, 880], message: [988, 1319], order: [587, 880, 587, 880] };
/** Çağrı: üç notalı, dikkat çeken zil. Mutfağa düşen sipariş: iki kez çalan iki nota. Yorum ve mesaj: iki notalı, yumuşak; mesajınki daha ince. */
export async function ring(kind: Kind) {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") await audio.resume();
    const loud = kind === "call" || kind === "order";
    if (loud) window.dispatchEvent(new Event("muse-ring")); // YouTube çalıyorsa zil duyulsun
    const peak = loud ? 0.4 : 0.22;
    NOTES[kind].forEach((freq, n) => {
      const at = audio!.currentTime + n * 0.18 + (kind === "call" && n > 2 ? 0.25 : 0);
      const osc = audio!.createOscillator(), gain = audio!.createGain();
      osc.type = "sine"; osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      osc.connect(gain).connect(audio!.destination);
      osc.start(at); osc.stop(at + 0.37);
    });
  } catch { /* ses aygıtı yoksa görsel bildirim yeterli */ }
}

interface Ctx {
  calls: TableCall[]; news: ReviewNews[]; unread: number; problem: string;
  /** Cevap bekleyen Google yorumu; henüz bilinmiyorsa null */ waiting: number | null; setWaiting: (n: number) => void;
  /** Okunmamış WhatsApp mesajı */ messages: number; /** Okunmamış Facebook mesajı */ pageMessages: number;
  sound: boolean; setSound: (v: boolean) => void; desktop: boolean; setDesktop: (v: boolean) => void;
  closeCall: (id: string) => Promise<void>; markRead: () => void; test: () => void;
}
const NotifyCtx = createContext<Ctx>(null!);
export const useNotifications = () => useContext(NotifyCtx);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const { user } = useAuth();
  const role = user?.role;
  const [calls, setCalls] = useState<TableCall[]>([]);
  const [news, setNews] = useState<ReviewNews[]>(() => readList<ReviewNews>(NEWS) ?? []);
  const [problem, setProblem] = useState("");
  const [waiting, setWaiting] = useState<number | null>(null);
  const [sound, setSoundState] = useState(() => localStorage.getItem(SOUND) !== "0");
  const [desktop, setDesktopState] = useState(() => localStorage.getItem(DESKTOP) !== "0");
  const prefs = useRef({ sound, desktop }); prefs.current = { sound, desktop };
  const closed = useRef(new Set<string>()); // kapatılan çağrı, yoldaki eski yanıtla geri gelmesin

  const show = (kind: Kind, title: string, body: string, tag: string, to?: string) => {
    if (prefs.current.sound) ring(kind);
    if (PHONE) { navigator.vibrate?.(kind === "call" ? [250, 120, 250] : 120); return; } // telefonda sistem bildirimi henüz yok
    if (!document.hasFocus()) bridge()?.attention?.();
    if (!prefs.current.desktop || !("Notification" in window) || Notification.permission !== "granted") return;
    const n = new Notification(toastText(title), { body: toastText(body), tag, silent: true, requireInteraction: kind === "call" });
    n.onclick = () => { bridge()?.showWindow?.(); window.focus(); if (to && !(window as any).__museDirty) nav(to); n.close(); };
  };

  const office = role === "admin" || role === "editor"; // garsonun mesajlara yetkisi yok
  useInboxLine(office);
  const messages = unreadOf(useInbox().state);
  useEffect(() => onIncoming((n, chat, m) => {
    if (!chat || !m) return show("message", `${n} okunmamış WhatsApp mesajı`, "Okumak için tıklayın.", "inbox", "/mesajlar");
    if (document.hasFocus() && (window as any).__museChat === chat.id) return; // sohbet zaten ekranda
    show("message", chatName(chat), messageLabel(m.type, m.text).slice(0, 160), `inbox-${chat.id}`, `/mesajlar?sohbet=${chat.id}`);
  }));

  // Facebook mesajları: aynı mesaj ikinci kez haber verilmez; ilk çalışmada eskiler "görüldü" sayılır
  const page = useFacebookChats().state;
  useEffect(() => {
    if (!page?.configured) return;
    const known = localStorage.getItem(SEEN_PAGE), fresh = page.chats.filter((c) => c.unread && c.lastIn > Number(known));
    localStorage.setItem(SEEN_PAGE, String(Math.max(Number(known), 1, ...page.chats.map((c) => c.lastIn))));
    const [c] = fresh;
    if (!known || !c || (document.hasFocus() && fresh.length === 1 && (window as any).__museChat === c.id)) return;
    if (fresh.length > 1) return show("message", `${fresh.length} kişiden yeni Facebook mesajı`, fresh.map(personName).join(", ").slice(0, 160), "facebook", "/facebook-mesajlari");
    show("message", `${personName(c)} (Facebook)`, messageText(c.messages.filter((m) => m.dir === "in").pop()!).slice(0, 160), `facebook-${c.id}`, `/facebook-mesajlari?kisi=${encodeURIComponent(c.id)}`);
  }, [page]);

  useEffect(() => {
    let stop = false, callsBusy = false, reviewsBusy = false;
    if (!PHONE && "Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});

    const pollCalls = async () => {
      if (callsBusy || (PHONE && document.hidden)) return; callsBusy = true;
      try {
        const answer = await api.calls();
        if (answer.report) reportNow();
        const open = answer.open.filter((c) => !closed.current.has(c.id));
        if (stop) return;
        const seen = new Set(readList<string>(SEEN_CALLS) ?? []);
        const fresh = open.filter((c) => !seen.has(c.id));
        save(SEEN_CALLS, open.map((c) => c.id));
        setCalls(open); setProblem("");
        if (fresh.length === 1) show("call", `Masa ${fresh[0].masa}`, callText(fresh[0]), fresh[0].id);
        else if (fresh.length) show("call", `${fresh.length} yeni masa çağrısı`, fresh.map((c) => `Masa ${c.masa}: ${callText(c)}`).join("\n"), fresh[0].id);
      } catch (e) {
        if (!stop) setProblem(e instanceof ApiError && e.status === 404 ? "Masa çağrıları için sunucunun güncellenmesi gerekiyor." : `Masa çağrıları alınamıyor. ${errorText(e)}`);
      } finally { callsBusy = false; }
    };

    const pollReviews = async () => {
      if (reviewsBusy) return; reviewsBusy = true;
      try {
        const { reviews } = await api.reviews();
        if (stop) return;
        setWaiting(reviews.filter(needsReply).length);
        const known = readList<string>(SEEN_REVIEWS);
        const ids = reviews.map((r) => r.id);
        // İlk çalışmada mevcut yorumlar "görüldü" sayılır
        const fresh: GReview[] = known ? reviews.filter((r) => !known.includes(r.id)) : [];
        save(SEEN_REVIEWS, [...new Set([...ids, ...(known ?? [])])].slice(0, 1000));
        if (!fresh.length) return;
        setNews((old) => {
          const next = [...fresh.map((r) => ({ id: r.id, author: r.author, rating: r.rating, text: r.text.slice(0, 200), time: r.time, read: false })), ...old.filter((o) => !fresh.some((r) => r.id === o.id))].slice(0, 20);
          save(NEWS, next); return next;
        });
        const [r] = fresh;
        if (fresh.length === 1) show("review", `Yeni Google yorumu: ${r.rating} yıldız`, `${r.author}${r.text ? `: ${r.text.slice(0, 120)}` : ""}`, r.id, "/yorumlar");
        else show("review", `${fresh.length} yeni Google yorumu`, fresh.map((x) => x.author).join(", ").slice(0, 160), r.id, "/yorumlar");
      } catch { /* yorum ekranı hatayı ayrıca gösterir; sonraki turda yeniden denenir */ }
      finally { reviewsBusy = false; }
    };

    // Garson yalnızca çağrıları alır, mutfak ikisini de almaz (sunucu da vermez)
    const timers: number[] = [];
    if (role !== "kitchen") { pollCalls(); timers.push(window.setInterval(pollCalls, CALLS_EVERY)); if (PHONE) document.addEventListener("visibilitychange", pollCalls); }
    if (office) { pollReviews(); timers.push(window.setInterval(pollReviews, REVIEWS_EVERY)); pollChats(); timers.push(window.setInterval(pollChats, REVIEWS_EVERY)); }
    return () => { stop = true; timers.forEach((t) => clearInterval(t)); document.removeEventListener("visibilitychange", pollCalls); };
  }, [role]);

  const value: Ctx = {
    calls, news, problem, waiting, setWaiting, messages, pageMessages: unreadChats(page), unread: calls.length + news.filter((n) => !n.read).length,
    sound, setSound: (v) => { localStorage.setItem(SOUND, v ? "1" : "0"); setSoundState(v); if (v) ring("review"); },
    desktop, setDesktop: (v) => { localStorage.setItem(DESKTOP, v ? "1" : "0"); setDesktopState(v); },
    closeCall: async (id) => { await api.closeCall(id); closed.current.add(id); setCalls((c) => c.filter((x) => x.id !== id)); },
    markRead: () => setNews((old) => { const next = old.map((n) => ({ ...n, read: true })); save(NEWS, next); return next; }),
    test: () => show("call", "Deneme bildirimi", "Yeni masa çağrısı geldiğinde böyle görünür.", "test")
  };
  return <NotifyCtx.Provider value={value}>{children}</NotifyCtx.Provider>;
}
