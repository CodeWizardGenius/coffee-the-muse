/* WhatsApp mesajları (worker/src/inbox.js). Bağlantıyı NotificationsProvider bütün sayfalarda açık tutar:
   yeni mesaj hangi sayfada olunursa olunsun haber verilir. */
import { useEffect, useSyncExternalStore } from "react";
import { api, ApiError, errorText } from "../api/client";
import type { InboxChat, InboxMessage, InboxState } from "../api/types";
import { liveLine } from "./live";
import { failReason, phoneText } from "./whatsapp";

type Row = InboxMessage & { rev: number };
interface Thread { id: number; rows: Row[]; more: boolean; loading: boolean; err: string }
interface Snap { state: InboxState | null; thread: Thread | null; err: string; live: boolean }
interface Event { t: string; rev: number; chat: InboxChat; message?: InboxMessage; ring?: boolean }
const EMPTY: Snap = { state: null, thread: null, err: "", live: false };
/** Yanıtı bu süre "gönderiliyor"da kalan mesaj yeniden denenebilir (sunucudaki PENDING_MS). */
const STUCK_MS = 60000;

let snap = EMPTY;
let loading: Promise<string> | null = null;
let newest = 0, loaded = 0, known = 0;
const seen = new Map<number, number>(); // sohbet → ekrandaki sürümü

const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };

/** Yeni müşteri mesajı. chat boşsa: bağlantı yokken gelenler, n = okunmamış mesaj sayısı. */
type Incoming = (n: number, chat?: InboxChat, message?: InboxMessage) => void;
let incoming: Incoming = () => {};
export const onIncoming = (f: Incoming) => { incoming = f; return () => { incoming = () => {}; }; };

export const chatName = (c: InboxChat) => c.name || (c.phone ? phoneText(c.phone) : "Numarası gizli müşteri");
export const unreadOf = (s: InboxState | null) => (s?.chats ?? []).reduce((n, c) => n + c.unread, 0);

const load = () => (loading ??= (async () => {
  try {
    for (let left = 3; ; left--) {
      const { live, ...state } = await api.inbox<InboxState & { live: string }>("state");
      if (state.rev < newest && left) continue;
      newest = loaded = state.rev; seen.clear();
      const before = known; known = unreadOf(state);
      const open = snap.thread;
      set({ state, err: "", thread: open && state.chats.some((c) => c.id === open.id) ? open : null });
      if (snap.thread) read(snap.thread.id, true);
      if (known > before) incoming(known);
      return live;
    }
  } finally { loading = null; }
})());
const refresh = () => { load().catch((e) => set({ err: errorText(e) })); };

/* ---- Açık sohbet ---- */
const same = (a: InboxMessage, b: InboxMessage) => a.id === b.id || (!!a.cid && a.cid === b.cid);
/** Mesaj iki yoldan gelebilir (isteğin yanıtı ve canlı bağlantı); yeni sürüm kalır. */
function put(rows: Row[], fresh: InboxMessage[], rev: number) {
  const next = [...rows];
  for (const m of fresh) {
    const at = next.findIndex((r) => same(r, m));
    if (at < 0) next.push({ ...m, rev }); else if (next[at].rev <= rev) next[at] = { ...m, rev };
  }
  return next.sort((a, b) => a.ts - b.ts || a.seq - b.seq);
}
const patch = (id: number, change: (t: Thread) => Partial<Thread>) => { if (snap.thread?.id === id) set({ thread: { ...snap.thread, ...change(snap.thread) } }); };

/** again: bağlantı koptuktan sonra baştan okur; yanıt gelene dek eski mesajlar ekranda kalır. */
async function read(id: number, again = false) {
  patch(id, () => ({ loading: true, err: "" }));
  try {
    const r = await api.inbox<{ rev: number; messages: InboxMessage[]; more: boolean }>("chat", { chat: id });
    // Gönderilemeyip yalnızca bu ekranda duran mesajlar kaybolmasın
    patch(id, (t) => ({ rows: put(t.rows.filter((m) => !again || m.rev === 0 || m.rev > r.rev), r.messages, r.rev), more: r.more, loading: false }));
  } catch (e) { patch(id, () => ({ loading: false, err: errorText(e) })); }
}
export function openChat(id: number | null) {
  if ((snap.thread?.id ?? null) === id) return;
  set({ thread: id === null ? null : { id, rows: [], more: false, loading: true, err: "" } });
  if (id !== null) read(id);
}
export async function older() {
  const t = snap.thread;
  if (!t || t.loading || !t.more) return;
  patch(t.id, () => ({ loading: true, err: "" }));
  try {
    const first = t.rows.find((m) => m.rev > 0)!;
    const r = await api.inbox<{ rev: number; messages: InboxMessage[]; more: boolean }>("chat", { chat: t.id, before: { ts: first.ts, seq: first.seq } });
    patch(t.id, (now) => ({ rows: put(now.rows, r.messages, r.rev), more: r.more, loading: false }));
  } catch (e) { patch(t.id, () => ({ loading: false, err: errorText(e) })); }
}

function merge({ chat, message, rev }: Pick<Event, "chat" | "message" | "rev">) {
  newest = Math.max(newest, rev);
  if (message) patch(chat.id, (t) => ({ rows: put(t.rows, [message], rev) }));
  if (!snap.state || rev < (seen.get(chat.id) ?? loaded)) return;
  seen.set(chat.id, rev);
  const chats = [...snap.state.chats.filter((c) => c.id !== chat.id), chat].sort((a, b) => b.ts - a.ts);
  const state = { ...snap.state, chats };
  known = unreadOf(state);
  set({ state });
}

const reading = new Set<number>();
export async function markRead(id: number) {
  if (reading.has(id)) return;
  reading.add(id);
  try { await api.inbox("read", { chat: id }); if (!snap.live) refresh(); }
  catch { /* sohbet yeniden açılınca denenir */ }
  finally { reading.delete(id); }
}

/** Gönderilemezse hata metni döner. Ağ kesilirse mesaj ekranda kalır, aynı kimlikle yeniden denenir ve iki kez gitmez. */
export async function send(chat: number, text: string, reply = "", cid: string = crypto.randomUUID()): Promise<string> {
  const mine = (over: Partial<InboxMessage>): InboxMessage => ({ id: cid, seq: Number.MAX_SAFE_INTEGER, cid, chat, ts: Math.floor(Date.now() / 1000) * 1000, dir: "out", type: "text", text, mime: "", name: "", hasFile: false, reply, reaction: "", mark: "", status: "pending", code: 0, author: "", source: "app", ...over });
  const old = snap.thread?.rows.find((m) => m.cid === cid); // yeniden deneniyorsa eski hâli
  patch(chat, (t) => ({ rows: put(t.rows.filter((m) => m !== old), [mine({})], 0) }));
  try {
    merge(await api.inbox<Event>("send", { chat, cid, text, reply }));
    if (!snap.live) refresh();
    return "";
  } catch (e) {
    const refused = e instanceof ApiError && (e.status < 500 || e.code === "inbox_not_configured"); // sunucu göndermeden geri çevirdi
    patch(chat, (t) => {
      const rows = t.rows.filter((m) => m.cid !== cid || m.rev > 0);
      return { rows: !refused ? put(rows, [mine({ status: "failed", code: -1 })], 0) : old ? put(rows, [old], old.rev) : rows };
    });
    return refused ? errorText(e) : "";
  }
}
export const isStuck = (m: InboxMessage) => m.status === "pending" && Date.now() - m.ts > STUCK_MS;
export const sendProblem = (m: InboxMessage) => (m.code === -1 || isStuck(m) ? "Gittiği doğrulanamadı." : m.code === 131047 ? "Müşterinin son mesajından 24 saat geçmiş." : failReason(m.code));

export async function forgetChat(id: number) { await api.inbox("forget", { chat: id }); openChat(null); refresh(); }

const hold = liveLine<Event>({
  path: "/admin/inbox/live", load,
  live: (live) => { if (snap.live !== live) set({ live }); },
  error: (e) => set({ err: errorText(e) }),
  message: (m) => {
    if (m.t === "hello" && m.rev > newest) refresh();
    if (m.t === "reload") { newest = Math.max(newest, m.rev); refresh(); }
    if (m.t !== "message") return;
    const fresh = m.rev > newest;
    merge(m);
    if (m.ring && fresh) incoming(m.chat.unread, m.chat, m.message);
  },
  reset: () => { newest = loaded = known = 0; seen.clear(); set(EMPTY); }
});

/** on: yalnızca yönetici ve editör; garsonun mesajlara yetkisi yok. */
export const useInboxLine = (on: boolean) => useEffect(() => (on ? hold() : undefined), [on]);
export const useInbox = () => ({ ...useSyncExternalStore(subscribe, () => snap), refresh });
