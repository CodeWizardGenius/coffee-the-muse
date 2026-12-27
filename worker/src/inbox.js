/* =========================================================
   Coffee The Muse — WhatsApp mesajları (uygulamadaki "Mesajlar" bölümü)
   - InboxDO: sohbetler ve mesajlar; açık ekranlara pos-live.js ile anında gönderilir
   - Gelenler /whatsapp/webhook'tan girer (inbox-hook.js), buradan yalnızca yanıt gönderilir
   - Hat ya doğrudan Meta'ya ya da aracı firmaya (360dialog) bağlıdır; ikisinin mesaj biçimi aynıdır
   - Müşterinin son mesajından 24 saat sonra WhatsApp serbest yanıtı kabul etmez
   - Kişisel veri: mesajlar ve dosyalar KEEP_DAYS sonra silinir, dosyalar oturumsuz açılmaz
   Secret'lar: INBOX_PHONE_ID, INBOX_HOOK_KEY; aracı firmada INBOX_360_KEY,
   doğrudan Meta'da INBOX_ACCOUNT_ID, WHATSAPP_TOKEN ve WHATSAPP_APP_SECRET
   ========================================================= */
import { PosLive } from "./pos-live.js";

const GRAPH = "https://graph.facebook.com/v27.0";
const PARTNER = "https://waba-v2.360dialog.io";
const DAY_MS = 86400000;
export const KEEP_DAYS = 180;
const WINDOW_MS = DAY_MS;
const PAGE = 50;
const MAX_CHATS = 300;
const MAX_TEXT = 4096;
const MAX_FILE = 25 * 1024 * 1024;
const PENDING_MS = 60000;
const NO_ANSWER = -1; // WhatsApp'a ulaşılamadı; mesaj gitmiş de olabilir
/** Geç gelen "gönderildi", "okundu"nun üzerine yazılmaz. */
const RANK = { pending: 0, sent: 1, delivered: 2, read: 3, played: 4, failed: 5 };
/** Tarayıcıda gösterilmesi güvenli türler; ötekiler yalnızca indirilir. */
const SAFE_MIME = /^(image\/(jpeg|png|webp)|audio\/(ogg|mpeg|mp4|aac|amr)|video\/(mp4|3gpp))$/;

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const clean = (value, max) => String(value ?? "").trim().slice(0, max);

/* ---------- Hat ---------- */
export function lineOf(env) {
  const phoneId = clean(env.INBOX_PHONE_ID, 40), partner = clean(env.INBOX_360_KEY, 200);
  if (partner) return { phoneId, partner: true, send: `${PARTNER}/messages`, media: (id) => `${PARTNER}/${id}`, headers: { "D360-API-KEY": partner } };
  if (!phoneId || !env.WHATSAPP_TOKEN) return null;
  return { phoneId, partner: false, send: `${GRAPH}/${phoneId}/messages`, media: (id) => `${GRAPH}/${id}?phone_number_id=${phoneId}`,
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}` } };
}

/** code: 0 kabul edildi, yoksa Meta'nın hata kodu. İçerik ve numara günlüğe yazılmaz. */
async function post(line, body) {
  try {
    const res = await fetch(line.send, { method: "POST", signal: AbortSignal.timeout(15000),
      headers: { ...line.headers, "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", ...body }) });
    const data = await res.json().catch(() => null);
    if (res.ok) return { code: 0, id: String(data?.messages?.[0]?.id || "") };
    const e = data?.error;
    console.error("inbox_failed", res.status, e?.code ?? "", e?.error_subcode ?? "");
    return { code: Number.isInteger(e?.code) && e.code > 0 ? e.code : res.status, id: "" };
  } catch (e) {
    console.error("inbox_failed", "network", e?.name ?? "");
    return { code: NO_ANSWER, id: "" };
  }
}

/** Meta'daki dosyayı kendi depomuza alır: Meta 7 gün sonra siler. Alınamazsa "" döner, açılınca yeniden denenir. */
async function keepFile(env, { id, media, mime }) {
  const line = lineOf(env);
  if (!line || !media || !env.MEDIA) return "";
  try {
    const info = await (await fetch(line.media(encodeURIComponent(media)), { headers: line.headers, signal: AbortSignal.timeout(15000) })).json();
    const url = new URL(String(info?.url || ""));
    // Anahtar yalnızca WhatsApp'ın kendi sunucularına gider
    if (url.protocol !== "https:" || !/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net|360dialog\.io)$/.test(url.hostname)) throw err("media_host");
    if (line.partner) url.host = new URL(PARTNER).host;
    if (Number(info.file_size) > MAX_FILE) throw err("media_too_large");
    const res = await fetch(url, { headers: { ...line.headers, "user-agent": "coffee-the-muse" }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw err(`media_${res.status}`);
    const bytes = await res.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > MAX_FILE) throw err("media_too_large");
    const file = `inbox/${crypto.randomUUID()}`;
    await env.MEDIA.put(file, bytes, { httpMetadata: { contentType: mime || "application/octet-stream" } });
    const { data } = await ask(env, "filed", { id, file });
    if (data.file !== file) await env.MEDIA.delete(file); // aynı anda iki kez indirildi ya da mesaj silindi
    return data.file || "";
  } catch (e) {
    console.error("inbox_media", e?.code || e?.name || "");
    return "";
  }
}
export const keepFiles = async (env, files) => { for (const f of files) await keepFile(env, f); };

/* ---------- Sunucu katmanı ---------- */
export const callInbox = (env, op, body, headers) => env.INBOX.get(env.INBOX.idFromName("main")).fetch(`https://inbox/${op}`,
  body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { headers });

export async function ask(env, op, body = {}) {
  const res = await callInbox(env, op, body);
  return { data: await res.json(), status: res.status };
}
const must = async (env, op, body) => {
  const { data, status } = await ask(env, op, body);
  if (status !== 200) throw err(data.error, status);
  return data;
};

/**
 * Doğrudan Meta'da: hesabı uygulamaya abone eder. Webhook adresini kaydetmek yetmez, abone olmayan
 * hesabın mesajları gelmez. Zamanlanmış işten çağrılır; hesap değişmedikçe bir kez yapılır.
 */
export async function linkLine(env) {
  const line = lineOf(env), account = clean(env.INBOX_ACCOUNT_ID, 40);
  if (!env.INBOX || !line || line.partner || !account) return;
  try {
    if ((await must(env, "linked")).account === account) return;
    const res = await fetch(`${GRAPH}/${encodeURIComponent(account)}/subscribed_apps`, { method: "POST", headers: line.headers, signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success !== true) return console.error("inbox_link_failed", res.status, data?.error?.code ?? "", data?.error?.error_subcode ?? "");
    await must(env, "linked", { account });
    console.log("inbox_linked");
  } catch (e) { console.error("inbox_link_failed", e?.code || e?.name || ""); }
}

/** Uygulamanın istekleri; değer: yalnızca yönetici mi. "state" yanıtına bilet admin.js'te eklenir. */
export const INBOX_OPS = { state: false, chat: false, send: false, read: false, media: false, forget: true };

export async function handleInbox(env, op, body, author) {
  const line = lineOf(env);
  if (op === "state") return { ...(await must(env, "state")), configured: !!line, windowMs: WINDOW_MS, keepDays: KEEP_DAYS };
  if (op === "chat" || op === "forget") return must(env, op, body);
  if (!line) throw err("inbox_not_configured", 503);
  if (op === "send") {
    const text = clean(body.text, MAX_TEXT + 1);
    if (!text || text.length > MAX_TEXT) throw err("invalid_message");
    const begun = await must(env, "begin", { chat: body.chat, cid: body.cid, text, reply: body.reply, author });
    if (begun.done) return { rev: begun.rev, chat: begun.chat, message: begun.message };
    const { code, id } = await post(line, { recipient_type: "individual", ...(begun.to.phone ? { to: begun.to.phone } : { recipient: begun.to.user }),
      type: "text", text: { body: text, preview_url: true }, ...(begun.message.reply ? { context: { message_id: begun.message.reply } } : {}) });
    return must(env, "finish", { cid: body.cid, id, code });
  }
  if (op === "read") {
    const { last, ...rest } = await must(env, "read", { chat: body.chat });
    if (last) await post(line, { status: "read", message_id: last }); // müşteride mavi tik; olmazsa önemli değil
    return rest;
  }
  throw err("not_found", 404);
}

/** Dosya yalnızca oturumlu istekte verilir. */
export async function inboxFile(env, id, headers) {
  const info = await must(env, "file", { id: String(id || "") });
  const key = info.file || (await keepFile(env, info));
  const object = key && (await env.MEDIA.get(key));
  if (!object) throw err("media_missing", 404);
  const type = String(info.mime || "").split(";")[0].trim();
  return new Response(object.body, { headers: { ...headers, "content-type": SAFE_MIME.test(type) ? type : "application/octet-stream",
    "content-length": String(object.size), "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}

/* =========================================================
   InboxDO — tek örnek ("main"), senkron SQLite işlemleri
   ========================================================= */
export class InboxDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.live = new PosLive(ctx);
    /* Müşteri, numarasını gizleyip kullanıcı adıyla yazabilir: o zaman phone boştur, user_id (Meta'nın kimliği) doludur.
       WhatsApp'ın saati saniyeliktir: aynı saniyedeki mesajlar geliş sırasıyla (rowid) dizilir.
       messages.id gönderilene kadar cid'dir (uygulamanın verdiği kimlik), sonra WhatsApp'ın kimliği olur. */
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL DEFAULT '', user_id TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT '', saved INTEGER NOT NULL DEFAULT 0, last_ts INTEGER NOT NULL DEFAULT 0, last_type TEXT NOT NULL DEFAULT '',
        last_text TEXT NOT NULL DEFAULT '', last_dir TEXT NOT NULL DEFAULT '', last_in INTEGER NOT NULL DEFAULT 0, unread INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX IF NOT EXISTS chats_phone ON chats (phone) WHERE phone <> '';
      CREATE UNIQUE INDEX IF NOT EXISTS chats_user ON chats (user_id) WHERE user_id <> '';
      CREATE INDEX IF NOT EXISTS chats_ts ON chats (last_ts);
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, chat INTEGER NOT NULL, ts INTEGER NOT NULL, dir TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
        media TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '', file TEXT NOT NULL DEFAULT '',
        reply TEXT NOT NULL DEFAULT '', reaction TEXT NOT NULL DEFAULT '', mark TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '',
        code INTEGER NOT NULL DEFAULT 0, author TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', cid TEXT NOT NULL DEFAULT '');
      CREATE INDEX IF NOT EXISTS messages_chat ON messages (chat, ts);
      CREATE INDEX IF NOT EXISTS messages_ts ON messages (ts);
      CREATE UNIQUE INDEX IF NOT EXISTS messages_cid ON messages (cid) WHERE cid <> '';
      CREATE TABLE IF NOT EXISTS late (id TEXT PRIMARY KEY, status TEXT NOT NULL, code INTEGER NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  all(query, ...args) { return this.sql.exec(query, ...args).toArray(); }
  one(query, ...args) { return this.all(query, ...args)[0]; }
  rev() { return Number(this.one("SELECT value FROM kv WHERE key = 'rev'")?.value || 0); }
  bump() { this.sql.exec("INSERT INTO kv (key, value) VALUES ('rev', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + 1"); return this.rev(); }

  async fetch(request) {
    const op = new URL(request.url).pathname.slice(1);
    if (op === "live") return this.live.accept(request, this.rev());
    try {
      if (typeof this[`op_${op}`] !== "function") throw err("not_found", 404);
      const body = await request.json();
      const result = this.storage.transactionSync(() => this[`op_${op}`](body));
      return json({ ok: true, rev: this.rev(), ...result });
    } catch (error) {
      if (error?.code && error.status) return json({ ok: false, error: error.code }, error.status);
      console.error("inbox-do", error);
      return json({ ok: false, error: "internal_error" }, 500);
    } finally { if (op === "ingest") await this.schedule(); }
  }
  webSocketMessage() { /* ekranlar yalnızca dinler */ }
  webSocketClose() { /* bağlantı listesini çalışma ortamı tutar */ }
  webSocketError() { /* ekran kendisi yeniden bağlanır */ }

  /** Meta'da abone edilmiş hesap; verilirse yazılır. */
  op_linked({ account }) {
    if (account) this.sql.exec("INSERT INTO kv (key, value) VALUES ('linked', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(account));
    return { account: this.one("SELECT value FROM kv WHERE key = 'linked'")?.value || "" };
  }

  /* ---- Görünüm ---- */
  chatView(id) {
    const c = this.one("SELECT * FROM chats WHERE id = ?", id);
    const last = c && this.one("SELECT status FROM messages WHERE chat = ? ORDER BY ts DESC, rowid DESC LIMIT 1", id);
    return c && { failed: last?.status === "failed", id: c.id, phone: c.phone, name: c.name, ts: c.last_ts, type: c.last_type, text: c.last_text, dir: c.last_dir, lastIn: c.last_in, unread: c.unread };
  }
  messageView(m) {
    return { id: m.id, seq: m.seq, cid: m.cid, chat: m.chat, ts: m.ts, dir: m.dir, type: m.type, text: m.text, mime: m.mime, name: m.name, hasFile: !!(m.file || m.media),
      reply: m.reply, reaction: m.reaction, mark: m.mark, status: m.status, code: m.code, author: m.author, source: m.source };
  }
  /** Değişen sohbet ve mesaj bütün ekranlara gider. ring: yeni müşteri mesajı, ekranlar haber versin. */
  tell(chat, message, ring = false) {
    this.live.send({ t: "message", rev: this.bump(), chat: this.chatView(chat), message: message && this.messageView(message), ring });
  }
  byId(id) { return id ? this.one("SELECT rowid AS seq, * FROM messages WHERE id = ?", id) : undefined; }
  chatOf(id) {
    const chat = this.one("SELECT * FROM chats WHERE id = ?", Number(id) || 0);
    if (!chat) throw err("chat_missing", 404);
    return chat;
  }

  /* ---- Müşteri ---- */
  /** Numara ve kimlik ayrı ayrı bilinmiş olabilir; ikisi birden gelince iki sohbet birleşir. */
  person({ phone = "", user = "", name = "", saved = false }) {
    const byUser = user && this.one("SELECT * FROM chats WHERE user_id = ?", user);
    const byPhone = phone && this.one("SELECT * FROM chats WHERE phone = ?", phone);
    let chat = byPhone || byUser;
    if (!chat) {
      if (!phone && !user) return 0;
      this.sql.exec("INSERT INTO chats (phone, user_id, name, saved) VALUES (?, ?, ?, ?)", phone, user, name, saved ? 1 : 0);
      return Number(this.one("SELECT last_insert_rowid() AS id").id);
    }
    if (byPhone && byUser && byPhone.id !== byUser.id) {
      // Bir numara başka birine geçmiş olabilir: kimliği farklı olan eski sohbet numarasını bırakır
      if (byPhone.user_id) { this.sql.exec("UPDATE chats SET phone = '' WHERE id = ?", byPhone.id); chat = byUser; }
      else {
        this.sql.exec("UPDATE messages SET chat = ? WHERE chat = ?", byPhone.id, byUser.id);
        this.sql.exec("DELETE FROM chats WHERE id = ?", byUser.id);
        this.sql.exec("UPDATE chats SET unread = unread + ?, last_in = MAX(last_in, ?) WHERE id = ?", byUser.unread, byUser.last_in, byPhone.id);
      }
    } else if (byPhone && user && byPhone.user_id && byPhone.user_id !== user) {
      this.sql.exec("UPDATE chats SET phone = '' WHERE id = ?", byPhone.id);
      return this.person({ phone, user, name, saved });
    }
    // Rehberdeki ad, müşterinin kendi yazdığı addan önceliklidir
    const next = name && (saved || !chat.saved) ? name : chat.name;
    this.sql.exec("UPDATE chats SET phone = CASE WHEN ? <> '' THEN ? ELSE phone END, user_id = CASE WHEN ? <> '' THEN ? ELSE user_id END, name = ?, saved = MAX(saved, ?) WHERE id = ?",
      phone, phone, user, user, next, saved ? 1 : 0, chat.id);
    return chat.id;
  }

  /** Son mesaj ve son müşteri mesajı sırasız gelebilir; yalnızca daha yenisi yazılır. */
  touch(chat, m) {
    this.sql.exec("UPDATE chats SET last_ts = ?, last_type = ?, last_text = ?, last_dir = ? WHERE id = ? AND last_ts <= ?", m.ts, m.type, m.text.slice(0, 160), m.dir, chat, m.ts);
    if (m.dir === "in") this.sql.exec("UPDATE chats SET last_in = MAX(last_in, ?) WHERE id = ?", m.ts, chat);
  }

  add(chat, m) {
    this.sql.exec(`INSERT INTO messages (id, chat, ts, dir, type, text, media, mime, name, reply, status, code, author, source, cid)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id, chat, m.ts, m.dir, m.type, m.text, m.media || "", m.mime || "", m.name || "", m.reply || "", m.status || "", m.code || 0, m.author || "", m.source, m.cid || "");
    this.touch(chat, m);
  }

  /* ---- Webhook ---- */
  op_ingest({ events }) {
    const oldest = Date.now() - KEEP_DAYS * DAY_MS, files = [];
    let bulk = false;
    for (const e of events) {
      if (e.t === "message") {
        const { who, history, ...m } = e;
        const known = this.byId(m.id);
        if (known) { // aynı bildirim yinelenebilir; geçmişteki dosyalar sonradan ayrı gelir
          if (m.media && !known.media) { this.sql.exec("UPDATE messages SET type = ?, media = ?, mime = ?, name = ?, text = CASE WHEN text = '' THEN ? ELSE text END WHERE id = ?", m.type, m.media, m.mime, m.name, m.text, m.id); files.push({ id: m.id, media: m.media, mime: m.mime }); bulk = true; }
          continue;
        }
        if (m.ts < oldest) continue;
        const chat = this.person(who);
        if (!chat) continue;
        this.add(chat, m);
        if (m.media) files.push({ id: m.id, media: m.media, mime: m.mime });
        if (history) { bulk = true; continue; }
        if (m.dir === "in") this.sql.exec("UPDATE chats SET unread = unread + 1 WHERE id = ?", chat);
        else this.sql.exec("UPDATE chats SET unread = 0 WHERE id = ?", chat); // telefondan yanıtlanmış: okunmuş demektir
        this.tell(chat, this.byId(m.id), m.dir === "in");
      } else if (e.t === "status") this.status(e.id, e.status, e.code);
      else if (e.t === "reaction" || e.t === "edit" || e.t === "revoke") {
        const m = this.byId(e.id);
        if (!m) continue;
        if (e.t === "reaction") this.sql.exec("UPDATE messages SET reaction = ? WHERE id = ?", e.emoji, e.id);
        else if (e.t === "edit") this.sql.exec("UPDATE messages SET text = ?, mark = 'edited' WHERE id = ?", e.text, e.id);
        else {
          if (m.file) this.drop([m]);
          this.sql.exec("UPDATE messages SET text = '', type = 'text', media = '', file = '', name = '', mark = 'revoked' WHERE id = ?", e.id);
        }
        const now = this.byId(e.id);
        if (e.t !== "reaction") this.sql.exec("UPDATE chats SET last_text = ?, last_type = ? WHERE id = ? AND last_ts = ?", now.text.slice(0, 160), e.t === "revoke" ? "revoked" : now.type, now.chat, now.ts);
        this.tell(now.chat, now);
      } else if (e.t === "contact") {
        // Rehberde olup yazışılmamış kişiler listelenmez, en geç bir gün sonra silinir (alarm)
        if (!e.remove) this.person({ ...e.who, saved: true });
        bulk = true;
      } else if (e.t === "moved") { // müşteri numara değiştirdi
        const old = e.previous && this.one("SELECT id FROM chats WHERE user_id = ?", e.previous);
        if (old && !this.one("SELECT 1 FROM chats WHERE id <> ? AND ((phone <> '' AND phone = ?) OR (user_id <> '' AND user_id = ?))", old.id, e.phone, e.user)) {
          this.sql.exec("UPDATE chats SET phone = ?, user_id = ? WHERE id = ?", e.phone, e.user || e.previous, old.id);
          bulk = true;
        }
      } else if (e.t === "line") {
        this.sql.exec("INSERT INTO kv (key, value) VALUES ('line', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", e.lost ? String(Date.now()) : "");
        bulk = true;
      }
    }
    if (bulk) this.live.send({ t: "reload", rev: this.bump() });
    return { files };
  }

  status(id, status, code = 0) {
    if (!Object.hasOwn(RANK, status)) return;
    const m = this.byId(id);
    if (!m) { // yanıt henüz yazılmadan gelen durum; "finish" bunu uygular
      this.sql.exec(`INSERT INTO late (id, status, code, ts) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET status = excluded.status, code = excluded.code WHERE ? > ?`, id, status, code, Date.now(), RANK[status], RANK[this.one("SELECT status FROM late WHERE id = ?", id)?.status] ?? -1);
      return;
    }
    if (m.dir !== "out" || RANK[status] <= (RANK[m.status] ?? -1)) return;
    this.sql.exec("UPDATE messages SET status = ?, code = ? WHERE id = ?", status, code, id);
    this.tell(m.chat, this.byId(id));
  }

  /* ---- Uygulama ---- */
  op_state() {
    const chats = this.all("SELECT id FROM chats WHERE last_ts > 0 ORDER BY last_ts DESC LIMIT ?", MAX_CHATS).map((c) => this.chatView(c.id));
    return { chats, lostAt: Number(this.one("SELECT value FROM kv WHERE key = 'line'")?.value) || 0 };
  }

  op_chat({ chat, before }) {
    const { id } = this.chatOf(chat);
    const rows = before
      ? this.all("SELECT rowid AS seq, * FROM messages WHERE chat = ? AND (ts, rowid) < (?, ?) ORDER BY ts DESC, rowid DESC LIMIT ?", id, Number(before.ts) || 0, Number(before.seq) || 0, PAGE + 1)
      : this.all("SELECT rowid AS seq, * FROM messages WHERE chat = ? ORDER BY ts DESC, rowid DESC LIMIT ?", id, PAGE + 1);
    return { chat: this.chatView(id), messages: rows.slice(0, PAGE).reverse().map((m) => this.messageView(m)), more: rows.length > PAGE };
  }

  op_read({ chat }) {
    const { id, unread } = this.chatOf(chat);
    if (!unread) return { chat: this.chatView(id) };
    this.sql.exec("UPDATE chats SET unread = 0 WHERE id = ?", id);
    this.tell(id);
    return { chat: this.chatView(id), last: this.one("SELECT id FROM messages WHERE chat = ? AND dir = 'in' ORDER BY ts DESC, rowid DESC LIMIT 1", id)?.id };
  }

  /** Gönderilmeden önce yazılır: bağlantı koparsa aynı cid ile yinelenen istek ikinci mesaj göndermez. */
  op_begin({ chat, cid, text, reply, author }) {
    if (!/^[0-9a-f-]{36}$/.test(String(cid || ""))) throw err("invalid_id");
    const c = this.chatOf(chat), now = Date.now();
    const old = this.one("SELECT rowid AS seq, * FROM messages WHERE cid = ?", cid);
    if (old && old.status !== "failed" && (old.id !== cid || now - old.ts < PENDING_MS)) return { done: true, chat: this.chatView(c.id), message: this.messageView(old) };
    if (now - c.last_in >= WINDOW_MS) throw err("window_closed", 409);
    if (old) this.sql.exec("DELETE FROM messages WHERE cid = ?", cid);
    const quoted = this.byId(String(reply || ""));
    this.add(c.id, { id: cid, cid, ts: Math.floor(now / 1000) * 1000, dir: "out", type: "text", text, reply: quoted?.chat === c.id ? quoted.id : "", status: "pending", author: clean(author, 80), source: "app" });
    const message = this.byId(cid);
    this.tell(c.id, message);
    return { to: { phone: c.phone, user: c.user_id }, message: this.messageView(message) };
  }

  op_finish({ cid, id, code }) {
    const m = this.one("SELECT * FROM messages WHERE cid = ?", cid);
    if (!m) throw err("not_found", 404);
    const ok = code === 0 && !!id;
    this.sql.exec("UPDATE messages SET id = ?, status = ?, code = ? WHERE cid = ?", ok ? id : cid, ok ? "sent" : "failed", ok ? 0 : code || NO_ANSWER, cid);
    this.sql.exec("UPDATE chats SET unread = 0 WHERE id = ?", m.chat);
    const late = ok && this.one("SELECT * FROM late WHERE id = ?", id);
    if (late) {
      this.sql.exec("DELETE FROM late WHERE id = ?", id);
      if (RANK[late.status] > RANK.sent) this.sql.exec("UPDATE messages SET status = ?, code = ? WHERE id = ?", late.status, late.code, id);
    }
    const message = this.one("SELECT rowid AS seq, * FROM messages WHERE cid = ?", cid);
    this.tell(m.chat, message);
    return { chat: this.chatView(m.chat), message: this.messageView(message) };
  }

  op_file({ id }) {
    const m = this.byId(id);
    if (!m || !(m.file || m.media)) throw err("media_missing", 404);
    return { id: m.id, file: m.file, media: m.media, mime: m.mime };
  }
  op_filed({ id, file }) {
    this.sql.exec("UPDATE messages SET file = ? WHERE id = ? AND file = '' AND media <> ''", file, id);
    return { file: this.byId(id)?.file || "" };
  }

  /** Müşteri verisinin silinmesini isterse: sohbet ve dosyaları gider, WhatsApp'taki kopyası kalır. */
  op_forget({ chat }) {
    const { id, phone } = this.chatOf(chat);
    this.drop(this.all("SELECT file FROM messages WHERE chat = ? AND file <> ''", id));
    this.sql.exec("DELETE FROM messages WHERE chat = ?", id);
    this.sql.exec("DELETE FROM chats WHERE id = ?", id);
    this.live.send({ t: "reload", rev: this.bump() });
    return { target: phone ? `…${phone.slice(-4)}` : "kullanıcı adlı müşteri" };
  }
  op_out({ uid }) { this.live.drop(uid); return {}; }

  /* ---- Saklama süresi ---- */
  drop(rows) {
    const keys = rows.map((r) => r.file);
    for (let i = 0; i < keys.length; i += 1000) this.ctx.waitUntil(this.env.MEDIA.delete(keys.slice(i, i + 1000)));
  }
  async schedule() { if ((await this.storage.getAlarm()) === null) await this.storage.setAlarm(Date.now() + DAY_MS); }
  async alarm() {
    const oldest = Date.now() - KEEP_DAYS * DAY_MS;
    this.storage.transactionSync(() => {
      this.drop(this.all("SELECT file FROM messages WHERE ts < ? AND file <> ''", oldest));
      this.sql.exec("DELETE FROM messages WHERE ts < ?", oldest);
      this.sql.exec("DELETE FROM chats WHERE last_ts < ?", oldest);
      this.sql.exec("DELETE FROM late WHERE ts < ?", Date.now() - DAY_MS);
    });
    await this.schedule();
  }
}
