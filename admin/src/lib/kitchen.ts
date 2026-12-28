/* Mutfak ekranının canlı durumu. Kasadaki lib/till.ts ile aynı yapıdadır, ama yalnızca mutfak fişlerini alır:
   mutfak hesabı adisyonları ve tutarları görmez. */
import { useEffect, useSyncExternalStore } from "react";
import { api, errorText } from "../api/client";
import type { KitchenState, Ticket } from "../api/types";
import { liveLine } from "./live";

type Snap = { state: KitchenState | null; err: string; /** sunucunun saati − bu cihazın saati */ skew: number };
const EMPTY: Snap = { state: null, err: "", skew: 0 };

let snap = EMPTY, live = false;
let loading: Promise<string> | null = null;
let newest = 0, loaded = 0;
const seen = new Map<string, number>(); // fiş → ekrandaki sürümü

const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };

const load = () => (loading ??= (async () => {
  try {
    for (let left = 3; ; left--) {
      const { live: ticket, ...state } = await api.pos<KitchenState & { live: string }>("kitchen");
      if (state.rev < newest && left) continue;
      newest = loaded = state.rev; seen.clear();
      set({ state, err: "", skew: state.now - Date.now() });
      return ticket;
    }
  } finally { loading = null; }
})());
const refresh = () => { load().catch((e) => set({ err: errorText(e) })); };

function merge(tickets: Ticket[], rev = newest) {
  newest = Math.max(newest, rev);
  const fresh = tickets.filter((t) => rev >= (seen.get(t.id) ?? loaded));
  if (!snap.state || !fresh.length) return;
  for (const t of fresh) seen.set(t.id, rev);
  const ids = new Set(fresh.map((t) => t.id));
  set({ state: { ...snap.state, tickets: [...snap.state.tickets.filter((t) => !ids.has(t.id)), ...fresh.filter((t) => t.status !== "done")].sort((a, b) => a.createdAt - b.createdAt) } });
}

const hold = liveLine<{ t: string; rev: number; tickets: Ticket[] }>({
  path: "/admin/pos/live", load,
  live: (on) => { live = on; },
  error: (e) => set({ err: errorText(e) }),
  message: (m) => {
    if (m.t === "hello" && m.rev > newest) refresh();
    if (m.t === "kitchen") merge(m.tickets, m.rev);
    if (m.t === "reload") { newest = Math.max(newest, m.rev); refresh(); }
  },
  reset: () => { newest = loaded = 0; seen.clear(); set(EMPTY); }
});

export function useKitchen() {
  useEffect(hold, []);
  return { ...useSyncExternalStore(subscribe, () => snap), refresh, /** Kendi işleminin sonucunu ekrana yazar */ apply: (ticket: Ticket, rev?: number) => { merge([ticket], rev); if (!live) refresh(); } };
}
