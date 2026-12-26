/* Kasanın canlı durumu. Açık sayfalar aynı kopyayı görür; değişen adisyon sunucudan anında gelir (worker/src/pos-live.js).
   Bağlantı kurulamazsa durum en geç 10 saniyede bir baştan okunur, kasa çalışmaya devam eder. */
import { useEffect, useSyncExternalStore } from "react";
import { api, API_URL, errorText } from "../api/client";
import type { PosOrder, PosState } from "../api/types";

type Snap = { state: PosState | null; err: string; live: boolean };
const EMPTY: Snap = { state: null, err: "", live: false };
const BEAT_MS = 20000, RETRY_MAX_MS = 10000, KEEP_OPEN_MS = 5000;

let snap = EMPTY;
let users = 0, tries = 0, retryTimer = 0, stopTimer = 0;
let socket: WebSocket | null = null;
let loading: Promise<string> | null = null;
/** Bilinen en yeni sürüm: daha eski bir "state" yanıtı ekrana yazılmaz, yeniden istenir. */
let newest = 0, loaded = 0;
const seen = new Map<string, number>(); // adisyon → ekrandaki sürümü

const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };

/** Durumu baştan okur; canlı bağlantının biletini döndürür. Aynı anda tek istek gider. */
const load = () => (loading ??= (async () => {
  try {
    for (let left = 3; ; left--) {
      const { live, ...state } = await api.pos<PosState & { live: string }>("state");
      if (state.rev < newest && left) continue;
      newest = loaded = state.rev; seen.clear();
      set({ state, err: "" });
      return live;
    }
  } finally { loading = null; }
})());
const refresh = () => { load().catch((e) => set({ err: errorText(e) })); };

/** Adisyonlar iki yoldan gelebilir (kendi isteğimizin yanıtı ve canlı bağlantı); eskisi yenisinin üzerine yazılmaz. */
function merge(orders: PosOrder[], rev = newest) {
  newest = Math.max(newest, rev);
  const fresh = orders.filter((o) => rev >= (seen.get(o.id) ?? loaded));
  if (!snap.state || !fresh.length) return;
  for (const o of fresh) seen.set(o.id, rev);
  const ids = new Set(fresh.map((o) => o.id));
  set({ state: { ...snap.state, open: [...snap.state.open.filter((o) => !ids.has(o.id)), ...fresh.filter((o) => o.status === "open")] } });
}

async function connect() {
  clearTimeout(retryTimer);
  if (!users) return;
  try { open(await load()); } catch (e) { set({ err: errorText(e) }); retry(); }
}
function retry() {
  clearTimeout(retryTimer);
  if (users) retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** tries++, RETRY_MAX_MS));
}

function open(ticket: string) {
  if (socket || !users) return;
  const ws = socket = new WebSocket(`${API_URL.replace(/^http/, "ws")}/admin/pos/live`, ["muse", ticket]);
  let answered = true;
  const end = () => { if (socket === ws) { close(); retry(); } };
  const beat = window.setInterval(() => { // kablo çekilince tarayıcı haber vermez; yanıt gelmiyorsa bağlantı ölüdür
    if (!answered) return end();
    answered = false;
    if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }, BEAT_MS);
  ws.onclose = ws.onerror = end;
  ws.onmessage = ({ data }) => {
    answered = true;
    if (data === "pong") return;
    const m = JSON.parse(data) as { t: string; rev: number; orders: PosOrder[] };
    if (m.t === "hello") { tries = 0; set({ live: true }); if (m.rev > newest) refresh(); }
    if (m.t === "orders") merge(m.orders, m.rev);
    if (m.t === "reload") { newest = Math.max(newest, m.rev); refresh(); }
    if (m.t === "bye") end(); // hesap kapatıldı ya da yetkisi değişti: yeniden bağlanırken oturum denetlenir
  };
  stopBeat = () => { clearInterval(beat); ws.onclose = ws.onerror = ws.onmessage = null; };
}
let stopBeat = () => {};
function close() {
  stopBeat(); clearTimeout(retryTimer);
  const ws = socket; socket = null;
  ws?.close();
  if (snap.live) set({ live: false });
}

window.addEventListener("online", () => { if (users && !socket) { tries = 0; connect(); } });
window.addEventListener("muse-logout", () => { close(); newest = loaded = 0; seen.clear(); set(EMPTY); });

/** Kendi işleminin sonucunu ekrana yazar. */
const apply = (order: PosOrder, rev?: number) => { merge([order], rev); if (!snap.live) refresh(); };

export function useTill() {
  useEffect(() => {
    clearTimeout(stopTimer);
    if (++users === 1 && !socket) { tries = 0; connect(); }
    return () => { if (!--users) stopTimer = window.setTimeout(close, KEEP_OPEN_MS); }; // sayfa değişirken bağlantı kopmasın
  }, []);
  return { ...useSyncExternalStore(subscribe, () => snap), refresh, apply };
}
