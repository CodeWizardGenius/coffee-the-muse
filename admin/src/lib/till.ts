/* Kasanın canlı durumu. Açık sayfalar aynı kopyayı görür; değişen adisyon sunucudan anında gelir (live.ts).
   Bağlantı kurulamazsa durum en geç 10 saniyede bir baştan okunur, kasa çalışmaya devam eder. */
import { useEffect, useSyncExternalStore } from "react";
import { api, errorText } from "../api/client";
import type { PosOrder, PosState } from "../api/types";
import { liveLine } from "./live";

type Snap = { state: PosState | null; err: string; live: boolean };
const EMPTY: Snap = { state: null, err: "", live: false };

let snap = EMPTY;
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

const hold = liveLine<{ t: string; rev: number; orders: PosOrder[] }>({
  path: "/admin/pos/live", load,
  live: (live) => { if (snap.live !== live) set({ live }); },
  error: (e) => set({ err: errorText(e) }),
  message: (m) => {
    if (m.t === "hello" && m.rev > newest) refresh();
    if (m.t === "orders") merge(m.orders, m.rev);
    if (m.t === "reload") { newest = Math.max(newest, m.rev); refresh(); }
  },
  reset: () => { newest = loaded = 0; seen.clear(); set(EMPTY); }
});

/** Kendi işleminin sonucunu ekrana yazar. */
const apply = (order: PosOrder, rev?: number) => { merge([order], rev); if (!snap.live) refresh(); };

export function useTill() {
  useEffect(hold, []);
  return { ...useSyncExternalStore(subscribe, () => snap), refresh, apply };
}
