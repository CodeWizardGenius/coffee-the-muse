/* Kaydedilmemiş sepetteki hareketler (ekleme, adet, çıkarma). Birkaç saniyede bir topluca İşlem Geçmişi'ne gönderilir;
   internet yoksa ya da uygulama kapanırsa bu bilgisayarda bekler. Adisyonun kendi hareketlerini sunucu yazar. */
import { api, ApiError } from "../api/client";
import { pin } from "./pin";

export interface CartMove { type: "cart_add" | "cart_qty" | "cart_remove"; productId: string; tableId: string | null; from: number; to: number; note?: string }
/** pin: işlemi yapanın belirteci; yoksa uid'deki hesap */
type Entry = CartMove & { id: string; at: number; uid: string; pin?: string };

const KEY = "muse-cart-log", SEND_AFTER = 4000, RETRY_AFTER = 30000, BATCH = 100, MAX = 2000;
let queue: Entry[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } })();
let uid = "", timer = 0, busy = false;
let offline = false; // gönderilemeyen kayıt var: bekleyenler diske hemen yazılsın
const toDisk = () => { if (offline) (window as any).muse?.flushStorage?.(); };
const keep = (next: Entry[]) => { queue = next.slice(-MAX); localStorage.setItem(KEY, JSON.stringify(queue)); };
const later = (ms: number) => { timer ||= window.setTimeout(send, ms); };

/** Açık hesap. Başka hesabın bekleyen kayıtları onun adına gönderilmez, o hesap yeniden açılınca gider. */
export function setCartAccount(id: string) { uid = id; if (queue.length) later(0); }

export function logCart(move: CartMove) {
  keep([...queue, { ...move, id: crypto.randomUUID(), at: Date.now(), uid, pin: pin.get()?.token }]);
  toDisk();
  later(SEND_AFTER);
}

async function send() {
  timer = 0;
  const first = queue.find((e) => e.pin || e.uid === uid);
  if (busy || !first) return;
  const batch = queue.filter((e) => e.pin === first.pin && (e.pin || e.uid === uid)).slice(0, BATCH);
  const done = new Set(batch.map((e) => e.id));
  busy = true;
  let wait = 0;
  try {
    await api.pos("log", { pin: first.pin, items: batch.map(({ at, uid: _uid, pin: _pin, ...e }) => ({ ...e, ago: Date.now() - at })) });
  } catch (e) {
    // Sunucunun kabul etmediği kayıt sonsuza dek denenmesin; bağlantı ya da oturum sorununda beklenir
    if (!(e instanceof ApiError) || e.status === 401 || e.status >= 500) { done.clear(); wait = RETRY_AFTER; }
  }
  busy = false;
  offline = wait > 0;
  keep(queue.filter((e) => !done.has(e.id)));
  toDisk();
  if (queue.some((e) => e.pin || e.uid === uid)) later(wait);
}
