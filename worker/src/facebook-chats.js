/* =========================================================
   Coffee The Muse — Facebook Sayfasına gelen mesajlar (Meta Conversations API + Send API)
   - Mesajlar burada saklanmaz, her seferinde Meta'dan okunur. Saklanan yalnızca iki zaman: okundu ve silindi (AdminDO > facebookMark).
   - Meta sohbet başına yalnızca son 20 mesajın içeriğini verir ve mesaj silmeye izin vermez: "sil" yalnızca uygulamadan kaldırır.
   - Müşterinin son mesajından 24 saat sonra yanıt kabul edilmez.
   - İzin: META_PAGE_TOKEN'da pages_messaging. Meta'nın belgesi, uygulamada görevi olmayan kişilerin (müşterilerin) mesajları için
     "Advanced Access" onayı istiyor; hepsinin geldiği görülünce wrangler.toml'da META_MESSAGES = "all" yapılır, ekrandaki uyarı kalkar.
   https://developers.facebook.com/documentation/business-messaging/messenger-platform/conversations
   ========================================================= */
import { err, graph, pageId, pageReady } from "./facebook.js";

const WINDOW_MS = 86400000;
const MAX_TEXT = 2000;
const CHATS = 25;
/** Yalnızca Meta'nın belgesindeki alanlar: tanımadığı tek alan bütün okumayı geri çevirtir. */
const FIELDS = "id,updated_time,participants,messages.limit(20){id,created_time,from,message,attachments{id,name,image_data,video_data,file_url}}";
const CHAT_ID = /^[\w.:=-]{3,200}$/;

const failed = (code) => err("facebook_chats_failed", 502, { meta: code });

/** Sayfanın kendi anahtarı; her istekte yeniden sorulmasın diye bellekte tutulur. */
let own = { from: "", token: "" };
async function call(env, path, body) {
  if (own.from !== env.META_PAGE_TOKEN) {
    const { code, data } = await graph(env.META_PAGE_TOKEN, `${pageId(env)}?fields=access_token`);
    if (code) throw failed(code);
    own = { from: env.META_PAGE_TOKEN, token: data.access_token || env.META_PAGE_TOKEN };
  }
  const { code, data } = await graph(own.token, path, body);
  if (code === 190) own = { from: "", token: "" };
  if (code) throw failed(code);
  return data;
}

/** Dosya adresi yalnızca Meta'nın sunucularındansa verilir. */
const safeUrl = (value) => {
  try { const u = new URL(value); return u.protocol === "https:" && /(^|\.)(fbcdn\.net|fbsbx\.com|facebook\.com)$/.test(u.hostname) ? u.href : ""; } catch { return ""; }
};
const fileView = (a) => ({
  id: String(a.id || ""), name: String(a.name || "").slice(0, 200), type: a.image_data ? "image" : a.video_data ? "video" : "file",
  url: safeUrl(a.image_data?.url || a.video_data?.url || a.file_url)
});

function chatView(c, page, mark = {}) {
  const person = (c.participants?.data || []).find((p) => String(p.id) !== page);
  if (!person) return null;
  const messages = (c.messages?.data || []).map((m) => ({
    id: String(m.id), ts: Date.parse(m.created_time) || 0, dir: String(m.from?.id) === String(person.id) ? "in" : "out",
    text: String(m.message || ""), files: (m.attachments?.data || []).map(fileView)
  })).reverse().sort((a, b) => a.ts - b.ts).filter((m) => m.ts > (mark.gone || 0));
  if (!messages.length) return null; // uygulamadan silinmiş, sonra yeni mesaj gelmemiş
  const newest = (dir) => messages.reduce((ts, m) => (m.dir === dir ? Math.max(ts, m.ts) : ts), 0);
  const seen = Math.max(mark.read || 0, newest("out")); // Facebook'tan yanıtlanmışsa da okunmuş demektir
  return { id: String(c.id), to: String(person.id), name: String(person.name || "").slice(0, 120), ts: messages[messages.length - 1].ts, lastIn: newest("in"),
    unread: messages.filter((m) => m.dir === "in" && m.ts > seen).length, messages };
}

/** marks: sohbet → { read, gone } (ms) */
export async function listChats(env, marks, after = "") {
  const base = { limited: env.META_MESSAGES !== "all", windowMs: WINDOW_MS, inbox: `https://business.facebook.com/latest/inbox/messenger?asset_id=${pageId(env)}` };
  if (!pageReady(env)) return { ...base, configured: false, chats: [], next: "" };
  const query = new URLSearchParams({ platform: "messenger", limit: String(CHATS), fields: FIELDS, ...(after && { after }) });
  const data = await call(env, `${pageId(env)}/conversations?${query}`);
  return { ...base, configured: true, next: data.paging?.next ? data.paging.cursors?.after || "" : "",
    chats: (data.data || []).map((c) => chatView(c, pageId(env), marks[c.id])).filter(Boolean) };
}

/** Meta aynı isteği ikinci kez ayırt edemez: yanıt alınamazsa (-1) kendiliğinden yeniden gönderilmez. */
export async function sendChat(env, { to, text }) {
  if (!pageReady(env)) throw err("facebook_not_configured", 503);
  const body = String(text ?? "").trim();
  if (!/^\d{5,25}$/.test(String(to || "")) || !body || body.length > MAX_TEXT) throw err("invalid_page_message");
  const data = await call(env, `${pageId(env)}/messages`, { recipient: { id: String(to) }, messaging_type: "RESPONSE", message: { text: body } });
  return { message: { id: String(data.message_id || ""), ts: Date.now(), dir: "out", text: body, files: [] } };
}

/** Okundu ya da silindi işareti; ts: ekranda görünen son mesajın zamanı, sonra gelenler etkilenmez. */
export function markOf({ id, ts }, key) {
  const at = Number(ts);
  if (!CHAT_ID.test(String(id || "")) || !Number.isInteger(at) || at <= 0 || at > Date.now() + 60000) throw err("invalid_body");
  return { id: String(id), [key]: at };
}
