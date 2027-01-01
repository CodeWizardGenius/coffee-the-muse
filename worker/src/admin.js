/* =========================================================
   Coffee The Muse — Yönetici API'si (admin uygulaması için)
   - AdminDO: kullanıcılar, roller, içerik (taslak/yayın), çöp kutusu, işlem geçmişi
   - /admin/* uçları (Bearer oturum), /content/:anahtar (herkese açık, yalnızca yayınlanmış)
   - Mevcut /panel/* (PIN) uçlarına dokunmaz; site data/*.json'a düşmeye devam eder.
   - Süper yönetici: SUPER_ADMIN_EMAIL gizli değişkenindeki hesap. Rolü "admin"dir, ek olarak users.super = 1 olur.
     Diğer yöneticiler bu hesaba dokunamaz; eşleşme her başlangıçta yeniden kurulur (seedSuper).
     Kullanıcıların rollerini de yalnızca o görür ve değiştirir (publicUser).
   - Garson PIN'i: ortak kasa bilgisayarında kimin işlem yaptığını söyler. Tek başına giriş sağlamaz, bilgisayarın
     açık oturumu ile birlikte kullanılır. Kasa hareketlerinin kaydı pos-log.js'tedir.
   ========================================================= */
import { signToken, staffPinMac, verifyToken, toBase64Url, fromBase64Url } from "./crypto.js";
import { tableBackup } from "./backup-tables.js";
import { backupZip, callBackup, uploadBackup } from "./backup.js";
import { DeviceStore, deviceSummary } from "./devices.js";
import { PAGE_FIELDS, readPage, savePage } from "./facebook.js";
import { listChats, markOf, sendChat } from "./facebook-chats.js";
import { sendWhatsApp, senderInfo, templateName, whatsappReady } from "./notify.js";
import { NotifyStore, phoneOf } from "./notify-store.js";
import { GbpError, purgeReviewsCache, listReviews, setReply, deleteReply, getMenu, pushMenu, saveMenu } from "./gbp.js";
import { POS_OPS } from "./pos.js";
import { ask as askInbox, callInbox, handleInbox, inboxFile, INBOX_OPS } from "./inbox.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const enc = new TextEncoder();

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const fail = (error, status = 400, extra = {}) => json({ ok: false, error, ...extra }, status);

export const EDITOR_COLLECTIONS = ["menu", "featured", "hero", "story", "gallery", "announcements", "daily"];
export const ADMIN_COLLECTIONS = ["site", "seo", "maintenance"];
const ALL_COLLECTIONS = [...EDITOR_COLLECTIONS, ...ADMIN_COLLECTIONS];
const PUBLIC_COLLECTIONS = new Set(ALL_COLLECTIONS.filter((key) => key !== "maintenance").concat("maintenance"));
const ROLES = ["admin", "editor", "waiter", "kitchen"];
const PIN = /^\d{4}$/;
const PIN_TRIES = 5;
const PIN_LOCK_MS = 5 * 60 * 1000;
/** Garson yalnızca kasayı ve masa çağrılarını, mutfak yalnızca kendi ekranını kullanır. */
const mayUse = (role, path) => path === "/admin/me" || path === "/admin/device" || role === "admin" || role === "editor"
  || (role === "waiter" && (path.startsWith("/admin/pos/") || path === "/admin/calls" || path === "/admin/calls/close"))
  || (role === "kitchen" && (path === "/admin/pos/kitchen" || path === "/admin/pos/ticket"));
/** E-postası olmayan garsonun users.email alanında kendi kimliği durur (sütun boş ve yinelenen olamaz). */
const emailOf = (row) => (EMAIL.test(row.email) ? row.email : "");
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const MAX_CONTENT_BYTES = 512 * 1024;
const TRASH_DAYS = 30;
const PBKDF2_ITERATIONS = 100000; // Workers üst sınırı

/* ---------- Parola ---------- */
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

async function checkPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  try {
    const expected = fromBase64Url(parts[3]);
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: fromBase64Url(parts[2]), iterations: Number(parts[1]), hash: "SHA-256" },
      key, expected.length * 8));
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i += 1) diff |= bits[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

/* Parola kodu, üretildiği andaki parolaya bağlanır: parola değişince eski kodların hepsi geçersiz olur */
async function passwordMark(stored) {
  if (!stored) return 0;
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`setpw:${stored}`))));
}

/** Menüde gizlenen (pasif) kategoriler ve ürünler siteye ve Google'a hiç gitmez. */
function withoutHidden(menu) {
  if (!Array.isArray(menu?.items) || !Array.isArray(menu?.categories)) return menu;
  const categories = menu.categories.filter((c) => !c.hidden);
  const closed = new Set(menu.categories.filter((c) => c.hidden).map((c) => c.id));
  return { ...menu, categories, items: menu.items.filter((i) => !i.hidden && !closed.has(i.category)) };
}

/* =========================================================
   AdminDO — tek örnek ("main"), senkron SQLite işlemleri
   ========================================================= */
/** Geri yüklemede hesaplara dokunulmaz, yalnızca eksik hesap gelir: kapatılan hesap ya da eski şifre geri dönmez.
    Çöp kutusu (30 gün), WhatsApp gönderim geçmişi ve cihaz ölçümleri yedeğe girmez. */
const BACKUP = [{ table: "users", key: ["id"], keep: true }, { table: "content", key: ["key"] }, { table: "audit", key: ["id"], keep: true }, { table: "kv", key: ["key"], keep: true }];

export class AdminDO {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL, pass_hash TEXT, active INTEGER NOT NULL DEFAULT 1,
        fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS content (
        key TEXT PRIMARY KEY, draft TEXT, published TEXT, status TEXT NOT NULL DEFAULT 'draft',
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS trash (
        id TEXT PRIMARY KEY, collection TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL, deleted_at INTEGER NOT NULL, deleted_by TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, user_id TEXT NOT NULL DEFAULT '',
        user_name TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS audit_ts ON audit (ts);
    `);
    // 0.1.24: garson PIN'i
    if (!this.sql.exec("PRAGMA table_info(users)").toArray().some((c) => c.name === "pin_mac")) {
      this.sql.exec("ALTER TABLE users ADD COLUMN pin_mac TEXT NOT NULL DEFAULT ''");
      this.sql.exec("ALTER TABLE users ADD COLUMN pin_at INTEGER NOT NULL DEFAULT 0"); // PIN değişince eski PIN oturumları düşer
      this.sql.exec("ALTER TABLE users ADD COLUMN pin_fails INTEGER NOT NULL DEFAULT 0");
      this.sql.exec("ALTER TABLE users ADD COLUMN pin_locked INTEGER NOT NULL DEFAULT 0");
    }
    // 0.1.28: bu andan önce açılan oturumlar geçersizdir (kaybolan telefon)
    if (!this.sql.exec("PRAGMA table_info(users)").toArray().some((c) => c.name === "session_at")) {
      this.sql.exec("ALTER TABLE users ADD COLUMN session_at INTEGER NOT NULL DEFAULT 0");
    }
    // 0.1.30: süper yönetici
    if (!this.sql.exec("PRAGMA table_info(users)").toArray().some((c) => c.name === "super")) {
      this.sql.exec("ALTER TABLE users ADD COLUMN super INTEGER NOT NULL DEFAULT 0");
    }
    this.owner = String(env.SUPER_ADMIN_EMAIL || "").trim().toLowerCase();
    this.seedSuper();
    this.notify = new NotifyStore(this.sql, env);
    this.devices = new DeviceStore(this.sql, env);
  }

  /** Güncellemede, sıfırlamada ve yedekten dönüşte süper yönetici aynı kalır. Değişken boşsa var olan işaret korunur. */
  seedSuper() {
    if (!this.owner) return;
    this.sql.exec("UPDATE users SET super = 0 WHERE super = 1 AND email <> ?", this.owner);
    const row = this.sql.exec("SELECT * FROM users WHERE email = ? AND (super = 0 OR role <> 'admin' OR active = 0)", this.owner).toArray()[0];
    if (!row) return;
    this.sql.exec("UPDATE users SET super = 1, role = 'admin', active = 1, updated_at = ? WHERE id = ?", this.now(), row.id);
    this.log(null, "kullanıcı.süper", row.email);
  }

  /** devices: cihaz bilgilerini (IP, MAC) ve kullanıcıların rollerini yalnızca süper yönetici görür. Henüz atanmadıysa yöneticiler görür: ekran sahipsiz kalmaz. */
  withDevices(row) {
    return row && { ...row, report: this.devices.asked, devices: !!row.super || (row.role === "admin" && !this.sql.exec("SELECT 1 FROM users WHERE super = 1").toArray().length) };
  }

  /** Süper yöneticinin hesabını yalnızca kendisi değiştirir. */
  guard(row, actor) {
    if (row.super && !actor?.super) throw this.err("super_protected", 403);
  }

  log(user, action, target, detail = "") {
    this.sql.exec(
      "INSERT INTO audit (ts, user_id, user_name, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)",
      Date.now(), user?.id || "", user?.name || user?.email || "", action, target, String(detail).slice(0, 500));
  }

  /** locked: bu hesabı isteyen değiştiremez. noPin: kasayı kullanmaz. Rolü göremeyene de gönderilir, düğmeler buna göre çıkar. */
  publicUser(row, actor) {
    return { id: row.id, email: emailOf(row), name: row.name, active: !!row.active, locked: !!row.super && !actor?.super, noPin: row.role === "kitchen",
      ...(actor?.devices ? { role: row.role, super: !!row.super } : {}),
      hasPassword: !!row.pass_hash, hasPin: !!row.pin_mac, created_at: row.created_at, updated_at: row.updated_at };
  }

  async fetch(request) {
    if (new URL(request.url).hostname === "backup") return tableBackup(this.storage, request, BACKUP, () => this.seedSuper());
    let body = {};
    try { body = await request.json(); } catch { /* boş */ }
    const op = new URL(request.url).pathname.slice(1);
    const fn = this[`op_${op}`];
    if (typeof fn !== "function") return fail("not_found", 404);
    try {
      return json(fn.call(this, body));
    } catch (error) {
      if (error && error.code) return fail(error.code, error.status || 400);
      console.error("admin-do", error);
      return fail("internal_error", 500);
    }
  }

  err(code, status = 400) { const e = new Error(code); e.code = code; e.status = status; return e; }
  now() { return Date.now(); }

  op_kvGet({ key }) {
    const r = this.sql.exec("SELECT value FROM kv WHERE key = ?", key).toArray()[0];
    return { ok: true, value: r ? r.value : null };
  }

  op_kvSet({ key, value }) {
    this.sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
    return { ok: true };
  }

  /* ---- Kullanıcılar ---- */
  /** Facebook yazışmaları: okundu ve silindi zamanı; en yeni 2000 sohbet tutulur (facebook-chats.js). */
  op_facebookMark({ id, read = 0, gone = 0 }) {
    const key = "facebook-chats", all = JSON.parse(this.op_kvGet({ key }).value || "{}"), old = all[id] || {};
    all[id] = { read: Math.max(old.read || 0, read), gone: Math.max(old.gone || 0, gone) };
    const at = ([, m]) => Math.max(m.read, m.gone);
    return this.op_kvSet({ key, value: JSON.stringify(Object.fromEntries(Object.entries(all).sort((a, b) => at(b) - at(a)).slice(0, 2000))) });
  }

  op_userCount() {
    return { ok: true, count: this.sql.exec("SELECT COUNT(*) AS c FROM users").one().c };
  }

  op_createUser({ id = crypto.randomUUID(), email, name, role, passHash, pinMac = "", actor }) {
    const label = String(name || "").trim().slice(0, 80);
    const pinOnly = !email && role === "waiter" && label && pinMac; // e-postasız kişi yalnızca PIN ile tanınır
    if (!ROLES.includes(role) || (!EMAIL.test(email) && !pinOnly)) throw this.err("invalid_user");
    if (actor && !actor.devices && role !== "waiter") throw this.err("super_only", 403); // rolleri göremeyen yalnızca garson ekler
    // actor yalnızca ilk kurulumda boştur. Bu adresle hesap açan, giriş bağlantısını da alır: süper yönetici olabilirdi
    if (this.owner && (actor ? email === this.owner && !actor.super : email !== this.owner)) throw this.err("super_protected", 403);
    const exists = this.sql.exec("SELECT id FROM users WHERE email = ?", email).toArray();
    if (exists.length) throw this.err("email_taken", 409);
    const t = this.now();
    this.sql.exec(
      "INSERT INTO users (id, email, name, role, pass_hash, pin_mac, pin_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, email || id, label, role, passHash || null, pinMac, pinMac ? t : 0, t, t);
    this.log(actor, "kullanıcı.ekle", email || label, role);
    this.seedSuper();
    return { ok: true, user: this.publicUser(this.sql.exec("SELECT * FROM users WHERE id = ?", id).one(), actor) };
  }

  op_getUser({ id, email }) {
    const rows = id
      ? this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()
      : this.sql.exec("SELECT * FROM users WHERE email = ?", email).toArray();
    return { ok: true, row: this.withDevices(rows[0]) || null };
  }

  op_loginState({ email, success }) {
    const row = this.sql.exec("SELECT * FROM users WHERE email = ?", email).toArray()[0];
    if (!row) return { ok: true, row: null };
    const t = this.now();
    if (success === undefined) {
      if (row.locked_until > t) throw this.err("locked", 429);
      return { ok: true, row: this.withDevices(row) };
    }
    if (success) {
      this.sql.exec("UPDATE users SET fails = 0, locked_until = 0 WHERE id = ?", row.id);
    } else {
      const fails = row.fails + 1;
      this.sql.exec("UPDATE users SET fails = ?, locked_until = ? WHERE id = ?",
        fails >= 5 ? 0 : fails, fails >= 5 ? t + 15 * 60 * 1000 : 0, row.id);
    }
    return { ok: true };
  }

  op_setPassword({ id, passHash, previous, actor }) {
    // Aynı kodla eşzamanlı iki istek gelirse yalnızca ilki geçer
    const row = this.sql.exec("SELECT pass_hash FROM users WHERE id = ?", id).toArray()[0];
    if (!row || (row.pass_hash || null) !== (previous || null)) throw Object.assign(new Error("invalid_token"), { code: "invalid_token", status: 400 });
    this.sql.exec("UPDATE users SET pass_hash = ?, fails = 0, locked_until = 0, updated_at = ? WHERE id = ?",
      passHash, this.now(), id);
    this.log(actor || { id }, "kullanıcı.şifre", id);
    return { ok: true };
  }

  op_listUsers({ actor }) {
    return { ok: true, users: this.sql.exec("SELECT * FROM users ORDER BY created_at").toArray().map((r) => this.publicUser(r, actor)) };
  }

  /** Kasa ekranında adı görünenler */
  op_pinUsers() {
    return { ok: true, users: this.sql.exec("SELECT id, name, email FROM users WHERE active = 1 AND pin_mac <> '' AND role <> 'kitchen' ORDER BY name, created_at").toArray()
      .map((r) => ({ id: r.id, name: r.name || emailOf(r) })) };
  }

  op_checkPin({ id, mac }) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ? AND active = 1 AND pin_mac <> '' AND role <> 'kitchen'", id).toArray()[0];
    if (!row) throw this.err("not_found", 404);
    const t = this.now();
    if (row.pin_locked > t) return { ok: false, error: "pin_locked", minutes: Math.ceil((row.pin_locked - t) / 60000) };
    if (row.pin_mac !== mac) {
      const fails = row.pin_fails + 1, locked = fails >= PIN_TRIES;
      this.sql.exec("UPDATE users SET pin_fails = ?, pin_locked = ? WHERE id = ?", locked ? 0 : fails, locked ? t + PIN_LOCK_MS : 0, id);
      if (!locked) return { ok: false, error: "pin_wrong", left: PIN_TRIES - fails };
      this.log(row, "kullanıcı.pin-kilit", row.name || emailOf(row));
      return { ok: false, error: "pin_locked", minutes: PIN_LOCK_MS / 60000 };
    }
    if (row.pin_fails) this.sql.exec("UPDATE users SET pin_fails = 0 WHERE id = ?", id);
    return { ok: true, at: row.pin_at, user: { id: row.id, name: row.name || emailOf(row) } };
  }

  /** Kişinin bütün cihazlardaki oturumunu kapatır; hesabı ve şifresi durur. */
  op_logoutUser({ id, actor }) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    if (!row) throw this.err("not_found", 404);
    this.guard(row, actor);
    this.sql.exec("UPDATE users SET session_at = ? WHERE id = ?", this.now(), id);
    this.log(actor, "kullanıcı.oturum-kapat", emailOf(row) || row.name);
    return { ok: true };
  }

  op_updateUser({ id, role, active, name, email, pinMac, actor }) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    if (!row) throw this.err("not_found", 404);
    this.guard(row, actor);
    if (role !== undefined && !actor.devices) throw this.err("super_only", 403);
    if (email !== undefined) { // yalnızca PIN'i olan garsona sonradan kendi hesabı açılır; var olan e-posta değişmez
      if (emailOf(row) || !EMAIL.test(email)) throw this.err("invalid_user");
      if (email === this.owner && !actor.super) throw this.err("super_protected", 403);
      if (this.sql.exec("SELECT 1 FROM users WHERE email = ?", email).toArray().length) throw this.err("email_taken", 409);
      this.sql.exec("UPDATE users SET email = ? WHERE id = ?", email, id);
      row.email = email;
      this.log(actor, "kullanıcı.e-posta", email);
    }
    const nextRole = role === undefined ? row.role : role;
    const nextActive = active === undefined ? row.active : (active ? 1 : 0);
    if (!ROLES.includes(nextRole)) throw this.err("invalid_role");
    if (row.super && (nextRole !== "admin" || !nextActive)) throw this.err("super_fixed", 409); // kendisi de yanlışlıkla düşüremez
    if (nextRole !== "waiter" && !emailOf(row)) throw this.err("email_required", 409);
    if (row.role === "admin" && row.active && (nextRole !== "admin" || !nextActive)) {
      const admins = this.sql.exec("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").one().c;
      if (admins <= 1) throw this.err("last_admin", 409);
    }
    this.sql.exec("UPDATE users SET role = ?, active = ?, name = ?, updated_at = ? WHERE id = ?",
      nextRole, nextActive, name === undefined ? row.name : String(name).slice(0, 80), this.now(), id);
    const label = emailOf(row) || row.name;
    if (pinMac !== undefined) {
      this.sql.exec("UPDATE users SET pin_mac = ?, pin_at = ?, pin_fails = 0, pin_locked = 0 WHERE id = ?", pinMac, this.now(), id);
      this.log(actor, pinMac ? "kullanıcı.pin" : "kullanıcı.pin-sil", label);
    }
    if (role !== undefined || active !== undefined || name !== undefined) this.log(actor, "kullanıcı.güncelle", label, `rol=${nextRole} aktif=${nextActive}`);
    return { ok: true, accessChanged: nextRole !== row.role || nextActive !== row.active };
  }

  /* ---- İçerik (taslak / yayın) ---- */
  op_getContent({ key, publicOnly }) {
    const row = this.sql.exec("SELECT * FROM content WHERE key = ?", key).toArray()[0];
    if (!row) return { ok: true, content: null };
    if (publicOnly) {
      const content = row.published ? JSON.parse(row.published) : null;
      return { ok: true, content: key === "menu" ? withoutHidden(content) : content };
    }
    return { ok: true, content: {
      key, status: row.status, draft: row.draft ? JSON.parse(row.draft) : null,
      published: row.published ? JSON.parse(row.published) : null,
      created_at: row.created_at, updated_at: row.updated_at, updated_by: row.updated_by } };
  }

  op_listContent() {
    return { ok: true, items: this.sql.exec(
      "SELECT key, status, created_at, updated_at, updated_by FROM content ORDER BY key").toArray() };
  }

  op_saveContent({ key, data, publish, actor }) {
    const t = this.now(); const text = JSON.stringify(data);
    const exists = this.sql.exec("SELECT key FROM content WHERE key = ?", key).toArray().length;
    if (!exists) {
      this.sql.exec(
        "INSERT INTO content (key, draft, published, status, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        key, text, publish ? text : null, publish ? "published" : "draft", t, t, actor.name || actor.email);
    } else if (publish) {
      this.sql.exec("UPDATE content SET draft = ?, published = ?, status = 'published', updated_at = ?, updated_by = ? WHERE key = ?",
        text, text, t, actor.name || actor.email, key);
    } else {
      this.sql.exec("UPDATE content SET draft = ?, status = CASE WHEN published IS NULL THEN 'draft' ELSE 'modified' END, updated_at = ?, updated_by = ? WHERE key = ?",
        text, t, actor.name || actor.email, key);
    }
    this.log(actor, publish ? "içerik.yayınla" : "içerik.taslak", key);
    return { ok: true, updated_at: t };
  }

  /* ---- Çöp kutusu ---- */
  op_trashAdd({ collection, label, payload, actor }) {
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO trash (id, collection, label, payload, deleted_at, deleted_by) VALUES (?, ?, ?, ?, ?, ?)",
      id, collection, String(label || "").slice(0, 120), JSON.stringify(payload), this.now(), actor.name || actor.email);
    this.log(actor, "çöp.sil", `${collection}: ${label || ""}`);
    return { ok: true, id };
  }

  op_trashList() {
    const cutoff = this.now() - TRASH_DAYS * 86400000;
    this.sql.exec("DELETE FROM trash WHERE deleted_at < ?", cutoff);
    return { ok: true, items: this.sql.exec("SELECT * FROM trash ORDER BY deleted_at DESC").toArray()
      .map((r) => ({ ...r, payload: JSON.parse(r.payload) })) };
  }

  op_trashRestore({ id, actor }) {
    const row = this.sql.exec("SELECT * FROM trash WHERE id = ?", id).toArray()[0];
    if (!row) throw this.err("not_found", 404);
    this.sql.exec("DELETE FROM trash WHERE id = ?", id);
    this.log(actor, "çöp.geri-al", `${row.collection}: ${row.label}`);
    return { ok: true, collection: row.collection, payload: JSON.parse(row.payload) };
  }

  /* ---- İşlem geçmişi ---- */
  /** Süper yöneticinin yaptıklarını yalnızca süper yönetici görür. Kasa hareketleri için: op_superIds ve pos-log.js > list. */
  op_auditList({ from, to, userId, limit, actor }) {
    const rows = this.sql.exec(
      `SELECT * FROM audit WHERE ts >= ? AND ts <= ? AND (? = '' OR user_id = ?)
        AND (? = 1 OR (action <> 'kullanıcı.süper' AND user_id NOT IN (SELECT id FROM users WHERE super = 1))) ORDER BY id DESC LIMIT ?`,
      Number(from) || 0, Number(to) || 8.64e15, userId || "", userId || "", actor?.devices ? 1 : 0,
      Math.min(Math.max(Number(limit) || 100, 1), 500)).toArray();
    // Kullanıcı kayıtlarının ayrıntısında rol yazar
    return { ok: true, items: actor?.devices ? rows : rows.map((r) => (r.action.startsWith("kullanıcı.") ? { ...r, detail: "" } : r)) };
  }

  op_superIds() { return { ok: true, ids: this.sql.exec("SELECT id FROM users WHERE super = 1").toArray().map((r) => r.id) }; }

  op_auditAdd({ actor, action, target, detail }) {
    this.log(actor, action, target, detail);
    return { ok: true };
  }

  /* ---- WhatsApp alıcıları ve gönderim geçmişi (notify-store.js) ---- */
  op_notifyRecipients() { return { ok: true, recipients: this.notify.recipients() }; }
  op_notifyState() { return { ok: true, recipients: this.notify.recipients(), items: this.notify.list() }; }
  op_notifyLog({ rows }) { this.notify.write(rows); return { ok: true }; }
  op_notifySent({ ref }) { return { ok: true, sent: this.notify.sent(ref) }; }
  op_notifyChange({ actor, ...change }) {
    const recipients = this.notify.change(change);
    const phone = phoneOf(change.phone);
    this.log(actor, `whatsapp.${{ add: "ekle", remove: "çıkar", set: "güncelle" }[change.action]}`, `…${phone.slice(-4)}`);
    return { ok: true, recipients };
  }

  /* ---- Cihaz raporu (devices.js) ---- */
  op_deviceReport({ report, userName, role, ip }) { this.devices.report(report, userName, role, ip); return { ok: true }; }
  op_deviceAsk() { this.devices.ask(); return { ok: true }; }
  op_deviceList({ full }) { return { ok: true, devices: this.devices.list(full) }; }
  op_deviceForget({ id, actor }) { this.log(actor, "cihaz.çıkar", this.devices.forget(id)); return { ok: true }; }
}

/* =========================================================
   HTTP katmanı
   ========================================================= */
const callAdmin = async (env, op, body = {}) => {
  const stub = env.ADMIN.get(env.ADMIN.idFromName("main"));
  const response = await stub.fetch(`https://admin/${op}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  let data; try { data = await response.json(); } catch { data = { ok: false, error: "upstream_error" }; }
  return { data, status: response.status };
};

async function readBody(request, limit) {
  const text = await request.text();
  if (text.length > limit) throw Object.assign(new Error("body_too_large"), { code: "body_too_large", status: 413 });
  return text ? JSON.parse(text) : {};
}

const issue = (env, user, minutes) => signToken(env.SESSION_SECRET, {
  v: 1, scope: "admin", uid: user.id, iat: Date.now(), exp: Math.floor(Date.now() / 1000) + minutes * 60 });

async function readActor(request, env) {
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return null;
  const payload = await verifyToken(env.SESSION_SECRET, header.slice(7).trim());
  if (!payload || payload.scope !== "admin" || payload.v !== 1 || Number(payload.exp) * 1000 < Date.now()) return null;
  const { data } = await callAdmin(env, "getUser", { id: payload.uid });
  const row = data?.row;
  if (!row || !row.active) return null; // devre dışı bırakılan kullanıcı anında düşer
  if (row.session_at && (payload.iat || 0) <= row.session_at) return null; // "Oturumları kapat"
  return { id: row.id, email: emailOf(row), name: row.name, role: row.role, super: !!row.super, devices: row.devices, report: row.report, until: Number(payload.exp) };
}

const sanitizeUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, super: !!u.super, devices: !!u.devices });
const nameOf = (user) => user.name || user.email;

const callPos = (env, op, body, headers) => env.POS.get(env.POS.idFromName("main")).fetch(`https://pos/${op}`,
  body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { headers });

/** Sitede ve Google'da görünen menü. Kasaya bağlı ürünün (posId) fiyatı ve durumu kasadan gelir, kasadan silinen ürün menüden düşer.
    Kasa okunamazsa eski fiyat gösterilmez: site "Fiyat için sorunuz" yazar, `strict` ise hata verir. */
async function siteMenu(env, strict = false) {
  const content = (await callAdmin(env, "getContent", { key: "menu", publicOnly: true })).data.content;
  if (!Array.isArray(content?.items) || !Array.isArray(content.categories)) return content;
  const { posSkip, ...menu } = content; // siteye konmayan kasa ürünleri: yalnızca uygulama için
  let till = null;
  if (menu.items.some((i) => i.posId)) {
    try { const res = await callPos(env, "menu"); if (res.ok) till = (await res.json()).products; } catch (error) { console.error("site-menu", error); }
    if (!till && strict) throw Object.assign(new Error("pos_unavailable"), { code: "pos_unavailable", status: 503 });
  }
  const items = menu.items.flatMap(({ posId, ...item }) => {
    if (!posId) return [item];
    const now = till?.[posId];
    return till && !now ? [] : [{ ...item, sizes: [], price: now ? now.price / 100 : null, available: now ? now.available : true }];
  });
  return { ...menu, items, categories: menu.categories.filter((c) => items.some((i) => i.category === c.id)) };
}

/** Kasada işlemi yapan: PIN girildiyse o kişi, girilmediyse bilgisayarın açık hesabı. */
async function tillActor(env, op, account, pinToken, device) {
  const by = { account: "", device: String(device || "").replace(/\s+/g, " ").trim().slice(0, 60) };
  if (!pinToken) return { actor: nameOf(account), by: { ...by, id: account.id } };
  const refuse = () => Object.assign(new Error("pin_expired"), { code: "pin_expired", status: 403 });
  const pin = await verifyToken(env.SESSION_SECRET, pinToken);
  if (!pin || pin.scope !== "pin" || pin.v !== 1) throw refuse();
  const row = (await callAdmin(env, "getUser", { id: pin.uid })).data.row;
  if (!row) throw refuse();
  // Sepet kaydı geçmişi anlatır: PIN sonradan değişse ya da hesap kapansa da kimin yaptığı doğrudur
  if (op !== "log" && (!row.active || row.pin_at !== pin.at || Number(pin.exp) * 1000 < Date.now())) throw refuse();
  return { actor: row.name || emailOf(row), by: { ...by, id: row.id, account: nameOf(account) } };
}
const MEDIA_TYPES = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4" };
const MAX_MEDIA = 25 * 1024 * 1024;

/* Döndürür: Response ya da null (yol /admin ile ilgili değilse). */
export async function handleAdmin(request, env, url, respond, headers) {
  const path = url.pathname;
  const method = request.method;
  const out = (data, status = 200) => respond(data, status, headers);
  const bad = (error, status = 400, extra = {}) => respond({ ok: false, error, ...extra }, status, headers);

  if (!env.ADMIN || !env.SESSION_SECRET) {
    return path.startsWith("/admin") || path.startsWith("/content/") || path.startsWith("/media/")
      ? bad("admin_not_configured", 503) : null;
  }

  try {
    /* ---- Herkese açık: yayınlanmış içerik ve medya ---- */
    if (method === "GET" && path.startsWith("/content/")) {
      const key = path.slice("/content/".length);
      if (!PUBLIC_COLLECTIONS.has(key)) return bad("not_found", 404);
      const content = key === "menu" ? await siteMenu(env) : (await callAdmin(env, "getContent", { key, publicOnly: true })).data.content;
      return respond({ ok: true, content }, 200, { ...headers, "cache-control": "public, max-age=30" });
    }
    if (method === "GET" && path.startsWith("/media/") && env.MEDIA) {
      const key = decodeURIComponent(path.slice(7));
      if (key.startsWith("inbox/")) return bad("not_found", 404); // müşterilerin WhatsApp dosyaları: yalnızca /admin/inbox/media
      const media = { ...headers, "accept-ranges": "bytes", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" };
      // Safari videoyu parça parça ister (Range); 206 gelmezse oynatmaz
      const asked = (request.headers.get("range") || "").match(/^bytes=(?:(\d+)-(\d*)|-(\d+))$/);
      let range;
      if (asked) {
        const head = await env.MEDIA.head(key);
        if (!head) return bad("not_found", 404);
        const start = asked[1] === undefined ? Math.max(0, head.size - Number(asked[3])) : Number(asked[1]);
        const end = asked[2] ? Math.min(Number(asked[2]), head.size - 1) : head.size - 1;
        if (start > end) return new Response(null, { status: 416, headers: { ...media, "cache-control": "no-store", "content-range": `bytes */${head.size}` } });
        range = { offset: start, length: end - start + 1 };
        media["content-range"] = `bytes ${start}-${end}/${head.size}`;
      }
      const object = await env.MEDIA.get(key, range && { range });
      if (!object) return bad("not_found", 404);
      media["content-type"] = object.httpMetadata?.contentType || "application/octet-stream";
      media["content-length"] = String(range ? range.length : object.size);
      return new Response(object.body, { status: range ? 206 : 200, headers: media });
    }
    /* Kasa ürün fotoğrafı: <img> oturum başlığı gönderemez; adres rastgeledir ve yalnızca oturumlu istekte verilir */
    const photo = path.match(/^\/pos-image\/([0-9a-f-]{36})$/);
    if (method === "GET" && photo && env.POS) {
      const res = await env.POS.get(env.POS.idFromName("main")).fetch(`https://pos/image/${photo[1]}`);
      if (!res.ok) return bad("not_found", 404);
      return new Response(res.body, { headers: { ...headers, "content-type": "image/webp",
        "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" } });
    }
    if (!path.startsWith("/admin/")) return null;
    if (method === "GET" && path === "/admin/ping") return out({ ok: true }); // cihaz raporundaki gecikme bununla ölçülür

    /* ---- İlk yönetici (yalnızca hiç kullanıcı yokken, ADMIN_BOOTSTRAP_TOKEN ile) ---- */
    if (method === "POST" && path === "/admin/bootstrap") {
      const body = await readBody(request, 4096);
      const count = (await callAdmin(env, "userCount")).data.count;
      if (count > 0 || !env.ADMIN_BOOTSTRAP_TOKEN || body.token !== env.ADMIN_BOOTSTRAP_TOKEN) return bad("forbidden", 403);
      if (String(body.password || "").length < 10) return bad("weak_password");
      const created = await callAdmin(env, "createUser", {
        email: String(body.email || "").trim().toLowerCase(), name: body.name, role: "admin",
        passHash: await hashPassword(String(body.password)), actor: null });
      return out(created.data, created.status);
    }

    /* ---- Giriş / davet kabulü / şifre sıfırlama kabulü ---- */
    if (method === "POST" && path === "/admin/login") {
      const body = await readBody(request, 4096);
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const state = await callAdmin(env, "loginState", { email });
      if (state.status === 429) return bad("locked", 429);
      const row = state.data.row;
      const ok = row && row.active && await checkPassword(password, row.pass_hash);
      if (row) await callAdmin(env, "loginState", { email, success: !!ok });
      if (!ok) return bad("invalid_credentials", 401);
      const minutes = body.remember ? 60 * 24 * 30 : 60 * 12;
      await callAdmin(env, "auditAdd", { actor: row, action: "giriş", target: row.email });
      return out({ ok: true, token: await issue(env, row, minutes), user: sanitizeUser(row) });
    }

    if (method === "POST" && path === "/admin/set-password") {
      // Davet veya sıfırlama bağlantısı: imzalı, tek amaçlı token
      const body = await readBody(request, 4096);
      const payload = await verifyToken(env.SESSION_SECRET, String(body.token || ""));
      if (!payload || payload.scope !== "setpw" || Number(payload.exp) * 1000 < Date.now()) return bad("invalid_token", 400);
      if (String(body.password || "").length < 10) return bad("weak_password");
      const user = (await callAdmin(env, "getUser", { id: payload.uid })).data.row;
      if (!user || !user.active) return bad("invalid_token", 400);
      if ((payload.pv || 0) !== await passwordMark(user.pass_hash)) return bad("invalid_token", 400); // tek kullanımlık
      const saved = await callAdmin(env, "setPassword", {
        id: user.id, passHash: await hashPassword(String(body.password)), previous: user.pass_hash, actor: user });
      return out(saved.data.ok ? { ...saved.data, email: emailOf(user) } : saved.data, saved.status); // uygulama yeni şifreyle hemen giriş yapar
    }

    /* Kasanın ve mesajların canlı bağlantısı. Tarayıcı WebSocket'e oturum başlığı ekleyemez: "state" yanıtındaki 1 dakikalık bilet kullanılır. */
    const [liveScope, callLive] = path === "/admin/pos/live" && env.POS ? ["live", callPos] : path === "/admin/inbox/live" && env.INBOX ? ["inbox", callInbox] : [];
    if (method === "GET" && liveScope) {
      if (request.headers.get("Upgrade") !== "websocket") return bad("upgrade_required", 426);
      const [name, ticket] = (request.headers.get("Sec-WebSocket-Protocol") || "").split(",").map((x) => x.trim());
      const pass = name === "muse" ? await verifyToken(env.SESSION_SECRET, ticket) : null;
      if (!pass || pass.scope !== liveScope || pass.v !== 1 || Number(pass.exp) * 1000 < Date.now()) return bad("unauthorized", 401);
      const res = await callLive(env, "live", null, { Upgrade: "websocket", "x-uid": pass.uid, "x-until": String(pass.until), "x-kind": pass.kind || "" });
      return new Response(null, { status: 101, webSocket: res.webSocket, headers: { "Sec-WebSocket-Protocol": "muse" } });
    }

    /* ---- Buradan sonrası oturum ister ---- */
    const actor = await readActor(request, env);
    if (!actor) return bad("unauthorized", 401);
    if (!mayUse(actor.role, path)) return bad("forbidden", 403);
    const isAdmin = actor.role === "admin";
    const requireAdmin = () => (isAdmin ? null : bad("forbidden", 403));

    if (method === "GET" && path === "/admin/me") return out({ ok: true, user: sanitizeUser(actor) });

    /* İçerik */
    if (method === "GET" && path === "/admin/content") {
      return out((await callAdmin(env, "listContent")).data);
    }
    const contentMatch = path.match(/^\/admin\/content\/([a-z]+)(\/publish)?$/);
    if (contentMatch) {
      const key = contentMatch[1];
      if (!ALL_COLLECTIONS.includes(key)) return bad("not_found", 404);
      if (!isAdmin && !EDITOR_COLLECTIONS.includes(key)) return bad("forbidden", 403);
      if (method === "GET" && !contentMatch[2]) {
        return out((await callAdmin(env, "getContent", { key })).data);
      }
      if (method === "PUT" || (method === "POST" && contentMatch[2])) {
        const body = await readBody(request, MAX_CONTENT_BYTES);
        let data = body.data;
        if (contentMatch[2]) { // yayınla: gövde boşsa mevcut taslağı yayınla
          if (data === undefined) {
            data = (await callAdmin(env, "getContent", { key })).data.content?.draft;
            if (data === undefined || data === null) return bad("nothing_to_publish");
          }
        }
        if (data === undefined || typeof data !== "object") return bad("invalid_body");
        const saved = await callAdmin(env, "saveContent", { key, data, publish: !!contentMatch[2], actor });
        return out(saved.data, saved.status);
      }
    }

    /* Çöp kutusu */
    if (method === "POST" && path === "/admin/trash") {
      const body = await readBody(request, MAX_CONTENT_BYTES);
      if (!ALL_COLLECTIONS.includes(body.collection) || (!isAdmin && !EDITOR_COLLECTIONS.includes(body.collection))) return bad("forbidden", 403);
      return out((await callAdmin(env, "trashAdd", { collection: body.collection, label: body.label, payload: body.payload, actor })).data);
    }
    if (method === "GET" && path === "/admin/trash") return out((await callAdmin(env, "trashList")).data);
    if (method === "POST" && path === "/admin/trash/restore") {
      const body = await readBody(request, 4096);
      const result = await callAdmin(env, "trashRestore", { id: String(body.id || ""), actor });
      return out(result.data, result.status);
    }

    /* Medya yükleme (istemci görseli önce WebP'ye çevirir) */
    if (method === "POST" && path === "/admin/upload") {
      if (!env.MEDIA) return bad("storage_not_configured", 503);
      const type = (request.headers.get("content-type") || "").split(";")[0].trim();
      const ext = MEDIA_TYPES[type];
      if (!ext) return bad("unsupported_type", 415);
      const bytes = await request.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > MAX_MEDIA) return bad("invalid_size", 413);
      const key = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
      await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } });
      await callAdmin(env, "auditAdd", { actor, action: "medya.yükle", target: key });
      return out({ ok: true, key, url: `${url.origin}/media/${key}` });
    }

    /* Masa çağrıları (yönetici ve editör): uygulamadaki sesli bildirim için */
    if ((method === "GET" && path === "/admin/calls") || (method === "POST" && path === "/admin/calls/close")) {
      const ops = env.OPS.get(env.OPS.idFromName("main"));
      const res = method === "GET"
        ? await ops.fetch("https://ops/requests")
        : await ops.fetch("https://ops/requests/close", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: String((await readBody(request, 1024)).id || "") }) });
      const data = await res.json();
      if (!res.ok) return bad(String(data.error || "ops_error"), res.status);
      return out(method === "GET" ? { ok: true, now: data.now, open: data.open, report: actor.report } : { ok: true }); // report: cihaz durumunu yollasın (devices.js)
    }

    /* Garson PIN'i: açık oturumdaki bilgisayarda kimin işlem yaptığını belirler */
    if (method === "GET" && path === "/admin/pins") return out((await callAdmin(env, "pinUsers")).data);
    if (method === "POST" && path === "/admin/pin") {
      const body = await readBody(request, 1024);
      const id = String(body.id || "");
      if (!PIN.test(body.pin)) return bad("invalid_pin");
      const { data, status } = await callAdmin(env, "checkPin", { id, mac: await staffPinMac(env.SESSION_SECRET, id, body.pin) });
      if (!data.ok) { const { error, left, minutes } = data; return bad(error, status === 200 ? 403 : status, { left, minutes }); }
      return out({ ok: true, user: data.user, token: await signToken(env.SESSION_SECRET, {
        v: 1, scope: "pin", uid: id, at: data.at, exp: Math.floor(Date.now() / 1000) + 12 * 3600 }) });
    }

    /* Kasa: masa, adisyon, ödeme (yönetici, editör ve garson); mutfak fişleri (mutfak hesabı da); rapor, sayım, fiyat, geri alma ve işlem kaydı yalnızca yönetici */
    if (method === "POST" && path.startsWith("/admin/pos/")) {
      const op = path.slice("/admin/pos/".length);
      if (!Object.hasOwn(POS_OPS, op)) return bad("not_found", 404);
      if (POS_OPS[op]) { const denied = requireAdmin(); if (denied) return denied; }
      if (!env.POS) return bad("pos_not_configured", 503);
      const { pin, device, ...body } = await readBody(request, op === "image" ? 300 * 1024 : 65536);
      if (op === "events" && !actor.devices) {
        const { data } = await callAdmin(env, "superIds");
        if (!data.ok) return bad("internal_error", 500); // süzülemeyen kayıt gösterilmez
        body.hide = data.ids;
      }
      const res = await callPos(env, op, { body, ...(await tillActor(env, op, actor, pin, device)) });
      const data = await res.json();
      if ((op === "state" || op === "kitchen") && res.ok) data.live = await signToken(env.SESSION_SECRET, {
        v: 1, scope: "live", kind: op === "kitchen" ? "kitchen" : "till", uid: actor.id, until: actor.until, exp: Math.floor(Date.now() / 1000) + 60 });
      return out(data, res.status);
    }

    /* WhatsApp mesajları (yönetici ve editör); sohbet silmek yalnızca yönetici */
    if (method === "POST" && path.startsWith("/admin/inbox/")) {
      const op = path.slice("/admin/inbox/".length);
      if (!Object.hasOwn(INBOX_OPS, op)) return bad("not_found", 404);
      if (INBOX_OPS[op]) { const denied = requireAdmin(); if (denied) return denied; }
      if (!env.INBOX) return bad("inbox_not_configured", 503);
      const { pin, device, ...body } = await readBody(request, 32768);
      if (op === "media") return await inboxFile(env, body.id, headers);
      const author = op === "send" ? (await tillActor(env, op, actor, pin, device)).actor : "";
      const data = await handleInbox(env, op, body, author);
      if (op === "state") data.live = await signToken(env.SESSION_SECRET, {
        v: 1, scope: "inbox", uid: actor.id, until: actor.until, exp: Math.floor(Date.now() / 1000) + 60 });
      if (op === "forget") await callAdmin(env, "auditAdd", { actor, action: "mesajlar.sil", target: data.target });
      return out({ ok: true, ...data });
    }

    /* Google Business Profile: yorum cevapları ve menü (yönetici ve editör) */
    if (path.startsWith("/admin/google/")) {
      try {
        if (method === "GET" && path === "/admin/google/reviews") return out({ ok: true, ...(await listReviews(env, 10)) });
        if (path === "/admin/google/reviews/reply" && (method === "PUT" || method === "DELETE")) {
          const body = await readBody(request, 8192);
          if (method === "PUT") await setReply(env, String(body.id || ""), body.comment);
          else await deleteReply(env, String(body.id || ""));
          await purgeReviewsCache();
          await callAdmin(env, "auditAdd", { actor, action: method === "PUT" ? "google.yorum-cevabı" : "google.cevap-sil", target: String(body.id || "").split("/").pop(), detail: method === "PUT" ? String(body.comment).slice(0, 200) : "" });
          return out({ ok: true });
        }
        if (method === "GET" && path === "/admin/google/menu") return out({ ok: true, ...(await getMenu(env)) });
        if (method === "PUT" && path === "/admin/google/menu") {
          const body = await readBody(request, MAX_CONTENT_BYTES);
          const result = await saveMenu(env, { menus: body.menus, base: String(body.base || ""), force: body.force === true });
          await callAdmin(env, "auditAdd", { actor, action: "google.menü-düzenle", target: "foodMenus", detail: `${result.items} ürün` });
          return out({ ok: true, ...result });
        }
        if (method === "POST" && path === "/admin/google/menu/sync") {
          const published = await siteMenu(env, true);
          if (!published) return bad("menu_not_published", 400);
          const result = await pushMenu(env, published);
          await callAdmin(env, "auditAdd", { actor, action: "google.menü-gönder", target: "foodMenus", detail: `${result.items} ürün` });
          return out({ ok: true, ...result });
        }
      } catch (error) {
        if (error instanceof GbpError) return bad(error.code, error.status);
        throw error;
      }
    }

    /* Facebook Sayfasına gelen mesajlar (yönetici ve editör); yazışma silmek yalnızca yönetici */
    if (method === "GET" && path === "/admin/facebook/chats") {
      const marks = JSON.parse((await callAdmin(env, "kvGet", { key: "facebook-chats" })).data.value || "{}");
      return out({ ok: true, ...(await listChats(env, marks, String(url.searchParams.get("after") || "").slice(0, 500))) });
    }
    if (method === "POST" && /^\/admin\/facebook\/chats\/(send|read|forget)$/.test(path)) {
      const op = path.split("/").pop();
      if (op === "forget") { const denied = requireAdmin(); if (denied) return denied; }
      const body = await readBody(request, 16384), detail = String(body.name || "").replace(/\s+/g, " ").trim().slice(0, 80);
      const result = op === "send" ? await sendChat(env, body) : (await callAdmin(env, "facebookMark", markOf(body, op === "read" ? "read" : "gone"))).data;
      if (op !== "read") await callAdmin(env, "auditAdd", { actor, action: op === "send" ? "facebook.mesaj" : "facebook.mesaj-sil", target: "chat", detail });
      return out({ ok: true, ...result });
    }

    /* Facebook Sayfası bilgileri (yalnızca yönetici) */
    if (path === "/admin/facebook" && (method === "GET" || method === "PUT")) {
      const denied = requireAdmin(); if (denied) return denied;
      if (method === "GET") return out({ ok: true, ...(await readPage(env)) });
      const result = await savePage(env, await readBody(request, 16384));
      const sent = [...result.saved, ...result.waiting];
      if (sent.length) await callAdmin(env, "auditAdd", { actor, action: "facebook.düzenle", target: "page", detail: sent.map((key) => PAGE_FIELDS[key]).join(", ") });
      return out({ ok: true, ...result });
    }

    /* Cihaz raporu: bilgisayar ve telefonlar yollar (oturumu açık herkes), yalnızca süper yönetici görür: IP ve MAC adresleri de var */
    if (path === "/admin/device" && method === "POST") {
      const sent = await callAdmin(env, "deviceReport", { report: await readBody(request, 16384), userName: nameOf(actor), role: actor.super ? "super" : actor.role, ip: request.headers.get("cf-connecting-ip") || "" });
      return out(sent.data, sent.status);
    }
    if (path === "/admin/devices" || path.startsWith("/admin/devices/")) {
      if (!actor.devices) return bad("super_only", 403);
      if (path === "/admin/devices" && method === "GET") return out((await callAdmin(env, "deviceList", { full: true })).data);
      if (path === "/admin/devices/ask" && method === "POST") return out((await callAdmin(env, "deviceAsk")).data);
      if (path === "/admin/devices/forget" && method === "POST") {
        const { data, status } = await callAdmin(env, "deviceForget", { id: (await readBody(request, 1024)).id, actor });
        return out(data, status);
      }
      if (path === "/admin/devices/send" && method === "POST") {
        const summary = deviceSummary((await callAdmin(env, "deviceList")).data.devices);
        if (!summary) return bad("no_device_report", 409);
        const result = await sendWhatsApp(env, { kind: "devices", ...summary });
        return result.sent ? out({ ok: true, ...result }) : bad("whatsapp_no_recipient", 409);
      }
    }

    /* Yedekler: yönetici alır ve indirir. Geri yükleme ve hesapların dosyası yalnızca süper yöneticide (rolleri o görür). */
    if ((path === "/admin/backups" || path.startsWith("/admin/backups/")) && env.BACKUP) {
      const denied = requireAdmin(); if (denied) return denied;
      const relay = async (res) => out(await res.json(), res.status);
      const note = (action, target, detail) => callAdmin(env, "auditAdd", { actor, action, target, detail });
      if (path === "/admin/backups" && method === "GET") return relay(await callBackup(env, "state"));
      if (path === "/admin/backups" && method === "POST") {
        const res = await callBackup(env, "start", { by: nameOf(actor) });
        if (res.ok) await note("yedek.al", "");
        return relay(res);
      }
      const file = method === "GET" && path.match(/^\/admin\/backups\/file\/([\d_-]{17})$/);
      if (file) {
        const res = await backupZip(env, file[1], actor.devices);
        if (!res.ok) return relay(res);
        await note("yedek.indir", file[1]);
        return new Response(res.body, { headers: { ...headers, "content-type": "application/zip", "content-length": res.headers.get("content-length"), "content-disposition": res.headers.get("content-disposition"), "cache-control": "no-store" } });
      }
      if (method !== "POST") return bad("not_found", 404);
      if (!actor.devices) return bad("super_only", 403);
      if (path === "/admin/backups/upload") {
        const res = await uploadBackup(env, request.body, nameOf(actor));
        if (res.ok) await note("yedek.yükle", "");
        return relay(res);
      }
      if (path === "/admin/backups/compare" || path === "/admin/backups/restore") {
        const { id, parts, exact } = await readBody(request, 1024), restoring = path.endsWith("/restore");
        const res = await callBackup(env, restoring ? "restore" : "compare", { id, parts, exact, by: nameOf(actor) });
        if (res.ok && restoring) await note("yedek.geri-yükle", id, `${parts.join(" ")}${exact ? " tamamen" : " eksikler"}`);
        return relay(res);
      }
      return bad("not_found", 404);
    }

    /* WhatsApp bildirimi: durum, alıcılar, gönderim geçmişi ve deneme mesajı (yalnızca yönetici) */
    if (path === "/admin/notify" || path.startsWith("/admin/notify/")) {
      const denied = requireAdmin(); if (denied) return denied;
      const ready = whatsappReady(env);
      if (path === "/admin/notify" && method === "GET") {
        const [{ data }, sender] = await Promise.all([callAdmin(env, "notifyState"), ready ? senderInfo(env) : null]);
        return out({ ...data, configured: ready, template: !!templateName(env), sender });
      }
      if (path === "/admin/notify/recipients" && method === "POST") {
        const { action, phone, name, reviews, devices } = await readBody(request, 2048);
        const { data, status } = await callAdmin(env, "notifyChange", { action, phone, name, reviews, devices, actor });
        return out(data, status);
      }
      // 0.1.24 ve öncesi yalnızca bu ikisini kullanır
      if (path === "/admin/notify/status" && method === "GET") return out({ ok: true, configured: ready && (await callAdmin(env, "notifyRecipients")).data.recipients.length > 0 });
      if (path === "/admin/notify/test" && method === "POST") {
        const only = phoneOf((await readBody(request, 1024)).phone);
        return out({ ok: true, ...(await sendWhatsApp(env, { kind: "test", title: "Deneme mesajı", text: "The Muse Yönetim'den WhatsApp bildirimi çalışıyor ✓", only })) });
      }
    }

    /* Yönetici-only: kullanıcılar, işlem geçmişi */
    if (path === "/admin/users" || path.startsWith("/admin/users/") || path === "/admin/audit") {
      const denied = requireAdmin(); if (denied) return denied;

      if (method === "GET" && path === "/admin/users") return out((await callAdmin(env, "listUsers", { actor })).data);
      if (method === "GET" && path === "/admin/audit") {
        const q = url.searchParams;
        return out((await callAdmin(env, "auditList", {
          from: Date.parse(q.get("from") || "") || 0, to: Date.parse(q.get("to") || "") || 0,
          userId: q.get("user") || "", limit: q.get("limit"), actor })).data);
      }
      if (method === "POST" && path === "/admin/users") { // davet: e-posta servisi yok → bağlantı kodu döner
        const body = await readBody(request, 4096);
        const id = crypto.randomUUID();
        if (body.pin && !PIN.test(body.pin)) return bad("invalid_pin");
        const created = await callAdmin(env, "createUser", {
          id, email: String(body.email || "").trim().toLowerCase(), name: body.name, role: body.role, passHash: null,
          pinMac: body.pin ? await staffPinMac(env.SESSION_SECRET, id, body.pin) : "", actor });
        if (created.status !== 200 || !created.data.user.email) return out(created.data, created.status);
        const setupToken = await signToken(env.SESSION_SECRET, {
          v: 1, scope: "setpw", uid: created.data.user.id, pv: 0, exp: Math.floor(Date.now() / 1000) + 7 * 86400 });
        return out({ ...created.data, setupToken });
      }
      const userMatch = path.match(/^\/admin\/users\/([0-9a-f-]{36})(\/reset|\/logout)?$/i);
      // Açık kasa ve mesaj ekranları da kapansın
      const dropLive = async (uid) => {
        if (env.POS) await callPos(env, "drop", { uid });
        if (env.INBOX) await askInbox(env, "out", { uid });
      };
      if (userMatch && method === "POST" && userMatch[2] === "/logout") {
        const { data, status } = await callAdmin(env, "logoutUser", { id: userMatch[1], actor });
        if (data.ok) await dropLive(userMatch[1]);
        return out(data, status);
      }
      if (userMatch && method === "POST" && userMatch[2]) {
        const user = (await callAdmin(env, "getUser", { id: userMatch[1] })).data.row;
        if (!user) return bad("not_found", 404);
        if (user.super && !actor.super) return bad("super_protected", 403);
        if (!emailOf(user)) return bad("email_required", 409);
        const setupToken = await signToken(env.SESSION_SECRET, {
          v: 1, scope: "setpw", uid: user.id, pv: await passwordMark(user.pass_hash), exp: Math.floor(Date.now() / 1000) + 2 * 86400 });
        await callAdmin(env, "auditAdd", { actor, action: "kullanıcı.sıfırlama", target: user.email });
        return out({ ok: true, setupToken });
      }
      if (userMatch && method === "PATCH") {
        const body = await readBody(request, 4096);
        if (body.pin && !PIN.test(body.pin)) return bad("invalid_pin");
        const updated = await callAdmin(env, "updateUser", {
          id: userMatch[1], role: body.role, active: body.active, name: body.name, actor,
          email: body.email === undefined ? undefined : String(body.email).trim().toLowerCase(),
          pinMac: body.pin === undefined ? undefined : body.pin ? await staffPinMac(env.SESSION_SECRET, userMatch[1], body.pin) : "" });
        const { accessChanged, ...data } = updated.data;
        if (accessChanged) await dropLive(userMatch[1]);
        return out(data, updated.status);
      }
    }

    return bad("not_found", 404);
  } catch (error) {
    if (error && error.code) return bad(error.code, error.status || 400, error.extra);
    console.error("muse-admin", error);
    return bad("internal_error", 500);
  }
}
