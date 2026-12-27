/* Facebook Sayfasına gelen mesajlar (worker/src/facebook-chats.js). Her okumada Meta'dan gelir; bu bilgisayarda saklanmaz. */
import { useSyncExternalStore } from "react";
import { api, ApiError, errorText } from "../api/client";
import type { FacebookChat, FacebookChats, FacebookMessage } from "../api/types";
import { pageReason } from "./facebook";

interface Snap { state: FacebookChats | null; err: string; /** Meta'nın son hata kodu */ code: number; busy: boolean }
let snap: Snap = { state: null, err: "", code: 0, busy: false };
const subs = new Set<() => void>();
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p }; subs.forEach((f) => f()); };
export const useFacebookChats = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap);

const denied = (code: number) => code === 3 || code === 10 || (code >= 200 && code < 300);
const reason = (code: number) => denied(code) ? "Facebook anahtarının mesajlara izni yok. Yönetici, anahtarı mesaj izniyle yeniden oluşturmalı."
  : code === 551 || code === 1545041 ? "Bu kişiye şu an yazılamıyor; Sayfayı engellemiş ya da hesabını kapatmış olabilir."
  : code === 80006 ? pageReason(613) : pageReason(code);
const metaCode = (e: unknown) => (e instanceof ApiError && e.code === "facebook_chats_failed" ? Number(e.info.meta) : 0);
const problem = (e: unknown) => (metaCode(e) ? reason(metaCode(e)) : errorText(e));

/** Gönderilen mesaj Meta'nın listesine birkaç saniye geç düşebilir; o zamana dek buradan gösterilir. */
let sent: { chat: string; message: FacebookMessage }[] = [];
const withSent = (c: FacebookChat): FacebookChat => {
  const extra = sent.filter((s) => s.chat === c.id && !c.messages.some((m) => m.id === s.message.id)).map((s) => s.message);
  return extra.length ? { ...c, messages: [...c.messages, ...extra], ts: Math.max(c.ts, ...extra.map((m) => m.ts)), unread: 0 } : c;
};
const put = (state: FacebookChats, chats: FacebookChat[]) => set({ state: { ...state, chats: chats.map(withSent).sort((a, b) => b.ts - a.ts) } });

let turn = 0; // okuma sürerken yapılan silme ya da okundu, eski yanıtla geri alınmasın
export async function refreshChats(more = false) {
  if (snap.busy) return;
  const old = snap.state, mine = turn;
  set({ busy: true });
  try {
    const now = await api.facebookChats(more ? old?.next : "");
    sent = sent.filter((s) => Date.now() - s.message.ts < 120000);
    if (mine !== turn) return;
    const rest = (old?.chats ?? []).filter((c) => !now.chats.some((n) => n.id === c.id));
    // İlk sayfa yenilenince daha önce açılmış eski sohbetler ekranda kalır
    put({ ...now, next: more || !rest.length ? now.next : old!.next }, more || old?.next !== now.next ? [...now.chats, ...rest] : now.chats);
    set({ err: "", code: 0 });
  } catch (e) { set({ err: problem(e), code: metaCode(e) }); } finally { set({ busy: false }); }
}
/** Arka planda: izin yokken boşuna sorulmaz. */
export const pollChats = async () => { if (!denied(snap.code) && snap.state?.configured !== false) await refreshChats(); };

export const unreadChats = (s: FacebookChats | null) => (s?.chats ?? []).reduce((n, c) => n + c.unread, 0);
export const personName = (c: FacebookChat) => c.name || "Facebook kullanıcısı";
export const messageText = (m: FacebookMessage) => m.text || ({ image: "Fotoğraf", video: "Video", file: "Dosya" } as const)[m.files[0]?.type] || "Yalnızca Facebook'ta görünen mesaj";

/** Dönen yazı: sorun; boşsa gönderildi. */
export async function sendTo(chat: FacebookChat, text: string) {
  try {
    const { message } = await api.facebookChat<{ message: FacebookMessage }>("send", { to: chat.to, name: personName(chat), text });
    sent.push({ chat: chat.id, message });
    if (snap.state) put(snap.state, snap.state.chats);
    return "";
  } catch (e) {
    const code = metaCode(e);
    if (code === -1 || !(e instanceof ApiError)) return "Mesajın gidip gitmediği bilinmiyor. Yenile'ye basın; mesaj yazışmada görünmüyorsa yeniden gönderin.";
    return code === 10 ? "Facebook yanıtı kabul etmedi. Son mesajın üzerinden 24 saat geçmiş ya da anahtarın mesaj izni yok." : problem(e);
  }
}

export async function readChat(chat: FacebookChat) {
  if (!chat.unread || !snap.state) return;
  turn++;
  set({ state: { ...snap.state, chats: snap.state.chats.map((c) => (c.id === chat.id ? { ...c, unread: 0 } : c)) } });
  await api.facebookChat("read", { id: chat.id, ts: chat.ts }).catch(() => { /* sonraki açılışta yeniden denenir */ });
}

export async function removeChat(chat: FacebookChat) {
  try { await api.facebookChat("forget", { id: chat.id, ts: chat.ts, name: personName(chat) }); } catch (e) { return problem(e); }
  turn++;
  sent = sent.filter((s) => s.chat !== chat.id);
  if (snap.state) set({ state: { ...snap.state, chats: snap.state.chats.filter((c) => c.id !== chat.id) } });
  return "";
}
