/* =========================================================
   Coffee The Muse — Yönetici API'si (admin uygulaması için)
   - AdminDO: kullanıcılar, roller, içerik (taslak/yayın), çöp kutusu, işlem geçmişi
   - /admin/* uçları (Bearer oturum), /content/:anahtar (herkese açık, yalnızca yayınlanmış)
   - Mevcut /panel/* (PIN) uçlarına dokunmaz; site data/*.json'a düşmeye devam eder.
   ========================================================= */
import { signToken, verifyToken, toBase64Url, fromBase64Url } from "./crypto.js";
import { sendWhatsApp, whatsappConfigured } from "./notify.js";
import { GbpError, purgeReviewsCache, listReviews, setReply, deleteReply, getMenu, pushMenu, saveMenu } from "./gbp.js";
import { POS_OPS } from "./pos.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const enc = new TextEncoder();

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const fail = (error, status = 400, extra = {}) => json({ ok: false, error, ...extra }, status);

export const EDITOR_COLLECTIONS = ["menu", "featured", "hero", "story", "gallery", "announcements", "daily"];
export const ADMIN_COLLECTIONS = ["site", "seo", "maintenance"];
const ALL_COLLECTIONS = [...EDITOR_COLLECTIONS, ...ADMIN_COLLECTIONS];
const PUBLIC_COLLECTIONS = new Set(ALL_COLLECTIONS.filter((key) => key !== "maintenance").concat("maintenance"));
const ROLES = ["admin", "editor"];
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

/* =========================================================
   AdminDO — tek örnek ("main"), senkron SQLite işlemleri
   ========================================================= */
export class AdminDO {
  constructor(ctx) {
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
  }

  log(user, action, target, detail = "") {
    this.sql.exec(
      "INSERT INTO audit (ts, user_id, user_name, action, target, detail) VALUES (?, ?, ?, ?, ?, ?)",
      Date.now(), user?.id || "", user?.name || user?.email || "", action, target, String(detail).slice(0, 500));
  }

  publicUser(row) {
    return { id: row.id, email: row.email, name: row.name, role: row.role, active: !!row.active,
      hasPassword: !!row.pass_hash, created_at: row.created_at, updated_at: row.updated_at };
  }

  async fetch(request) {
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
  op_userCount() {
    return { ok: true, count: this.sql.exec("SELECT COUNT(*) AS c FROM users").one().c };
  }

  op_createUser({ email, name, role, passHash, actor }) {
    if (!EMAIL.test(email) || !ROLES.includes(role)) throw this.err("invalid_user");
    const exists = this.sql.exec("SELECT id FROM users WHERE email = ?", email).toArray();
    if (exists.length) throw this.err("email_taken", 409);
    const id = crypto.randomUUID(); const t = this.now();
    this.sql.exec(
      "INSERT INTO users (id, email, name, role, pass_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, email, String(name || "").slice(0, 80), role, passHash || null, t, t);
    this.log(actor, "kullanıcı.ekle", email, role);
    return { ok: true, user: this.publicUser(this.sql.exec("SELECT * FROM users WHERE id = ?", id).one()) };
  }

  op_getUser({ id, email }) {
    const rows = id
      ? this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()
      : this.sql.exec("SELECT * FROM users WHERE email = ?", email).toArray();
    return { ok: true, row: rows[0] || null };
  }

  op_loginState({ email, success }) {
    const row = this.sql.exec("SELECT * FROM users WHERE email = ?", email).toArray()[0];
    if (!row) return { ok: true, row: null };
    const t = this.now();
    if (success === undefined) {
      if (row.locked_until > t) throw this.err("locked", 429);
      return { ok: true, row };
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

  op_listUsers() {
    return { ok: true, users: this.sql.exec("SELECT * FROM users ORDER BY created_at").toArray().map((r) => this.publicUser(r)) };
  }

  op_updateUser({ id, role, active, name, actor }) {
    const row = this.sql.exec("SELECT * FROM users WHERE id = ?", id).toArray()[0];
    if (!row) throw this.err("not_found", 404);
    const nextRole = role === undefined ? row.role : role;
    const nextActive = active === undefined ? row.active : (active ? 1 : 0);
    if (!ROLES.includes(nextRole)) throw this.err("invalid_role");
    if (row.role === "admin" && row.active && (nextRole !== "admin" || !nextActive)) {
      const admins = this.sql.exec("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND active = 1").one().c;
      if (admins <= 1) throw this.err("last_admin", 409);
    }
    this.sql.exec("UPDATE users SET role = ?, active = ?, name = ?, updated_at = ? WHERE id = ?",
      nextRole, nextActive, name === undefined ? row.name : String(name).slice(0, 80), this.now(), id);
    this.log(actor, "kullanıcı.güncelle", row.email, `rol=${nextRole} aktif=${nextActive}`);
    return { ok: true };
  }

  /* ---- İçerik (taslak / yayın) ---- */
  op_getContent({ key, publicOnly }) {
    const row = this.sql.exec("SELECT * FROM content WHERE key = ?", key).toArray()[0];
    if (!row) return { ok: true, content: null };
    if (publicOnly) return { ok: true, content: row.published ? JSON.parse(row.published) : null };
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
  op_auditList({ from, to, userId, limit }) {
    const rows = this.sql.exec(
      `SELECT * FROM audit WHERE ts >= ? AND ts <= ? AND (? = '' OR user_id = ?) ORDER BY id DESC LIMIT ?`,
      Number(from) || 0, Number(to) || 8.64e15, userId || "", userId || "",
      Math.min(Math.max(Number(limit) || 100, 1), 500)).toArray();
    return { ok: true, items: rows };
  }

  op_auditAdd({ actor, action, target, detail }) {
    this.log(actor, action, target, detail);
    return { ok: true };
  }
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
  v: 1, scope: "admin", uid: user.id, exp: Math.floor(Date.now() / 1000) + minutes * 60 });

async function readActor(request, env) {
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return null;
  const payload = await verifyToken(env.SESSION_SECRET, header.slice(7).trim());
  if (!payload || payload.scope !== "admin" || payload.v !== 1 || Number(payload.exp) * 1000 < Date.now()) return null;
  const { data } = await callAdmin(env, "getUser", { id: payload.uid });
  const row = data?.row;
  if (!row || !row.active) return null; // devre dışı bırakılan kullanıcı anında düşer
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

const sanitizeUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });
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
      const { data } = await callAdmin(env, "getContent", { key, publicOnly: true });
      return respond({ ok: true, content: data.content }, 200, { ...headers, "cache-control": "public, max-age=30" });
    }
    if (method === "GET" && path.startsWith("/media/") && env.MEDIA) {
      const key = decodeURIComponent(path.slice(7));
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
      return out(saved.data, saved.status);
    }

    /* ---- Buradan sonrası oturum ister ---- */
    const actor = await readActor(request, env);
    if (!actor) return bad("unauthorized", 401);
    const isAdmin = actor.role === "admin";
    const requireAdmin = () => (isAdmin ? null : bad("forbidden", 403));

    if (method === "GET" && path === "/admin/me") return out({ ok: true, user: actor });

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
      return out(method === "GET" ? { ok: true, now: data.now, open: data.open } : { ok: true });
    }

    /* Kasa: masa, adisyon, ödeme (yönetici ve editör); rapor, fiyat ve geri alma yalnızca yönetici */
    if (method === "POST" && path.startsWith("/admin/pos/")) {
      const op = path.slice("/admin/pos/".length);
      if (!Object.hasOwn(POS_OPS, op)) return bad("not_found", 404);
      if (POS_OPS[op]) { const denied = requireAdmin(); if (denied) return denied; }
      if (!env.POS) return bad("pos_not_configured", 503);
      const body = await readBody(request, op === "image" ? 300 * 1024 : 65536);
      const res = await env.POS.get(env.POS.idFromName("main")).fetch(`https://pos/${op}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body, actor: actor.name || actor.email }) });
      const { audit, ...data } = await res.json();
      if (res.ok && audit) await callAdmin(env, "auditAdd", { actor, action: `kasa.${op}`, target: "kasa", detail: audit });
      return out(data, res.status);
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
          const published = (await callAdmin(env, "getContent", { key: "menu", publicOnly: true })).data.content;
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

    /* WhatsApp bildirimi: durum ve deneme mesajı (yalnızca yönetici) */
    if (path === "/admin/notify/status" && method === "GET") { const d = requireAdmin(); if (d) return d; return out({ ok: true, configured: whatsappConfigured(env) }); }
    if (path === "/admin/notify/test" && method === "POST") {
      const d = requireAdmin(); if (d) return d;
      try { await sendWhatsApp(env, "Deneme mesajı", "The Muse Yönetim'den WhatsApp bildirimi çalışıyor ✓"); return out({ ok: true }); }
      catch (e) { return bad(e.code || "whatsapp_failed", e.status || 502); }
    }

    /* Yönetici-only: kullanıcılar, işlem geçmişi */
    if (path === "/admin/users" || path.startsWith("/admin/users/") || path === "/admin/audit") {
      const denied = requireAdmin(); if (denied) return denied;

      if (method === "GET" && path === "/admin/users") return out((await callAdmin(env, "listUsers")).data);
      if (method === "GET" && path === "/admin/audit") {
        const q = url.searchParams;
        return out((await callAdmin(env, "auditList", {
          from: Date.parse(q.get("from") || "") || 0, to: Date.parse(q.get("to") || "") || 0,
          userId: q.get("user") || "", limit: q.get("limit") })).data);
      }
      if (method === "POST" && path === "/admin/users") { // davet: e-posta servisi yok → bağlantı kodu döner
        const body = await readBody(request, 4096);
        const created = await callAdmin(env, "createUser", {
          email: String(body.email || "").trim().toLowerCase(), name: body.name, role: body.role, passHash: null, actor });
        if (created.status !== 200) return out(created.data, created.status);
        const setupToken = await signToken(env.SESSION_SECRET, {
          v: 1, scope: "setpw", uid: created.data.user.id, pv: 0, exp: Math.floor(Date.now() / 1000) + 7 * 86400 });
        return out({ ...created.data, setupToken });
      }
      const userMatch = path.match(/^\/admin\/users\/([0-9a-f-]{36})(\/reset)?$/i);
      if (userMatch && method === "POST" && userMatch[2]) {
        const user = (await callAdmin(env, "getUser", { id: userMatch[1] })).data.row;
        if (!user) return bad("not_found", 404);
        const setupToken = await signToken(env.SESSION_SECRET, {
          v: 1, scope: "setpw", uid: user.id, pv: await passwordMark(user.pass_hash), exp: Math.floor(Date.now() / 1000) + 2 * 86400 });
        await callAdmin(env, "auditAdd", { actor, action: "kullanıcı.sıfırlama", target: user.email });
        return out({ ok: true, setupToken });
      }
      if (userMatch && method === "PATCH") {
        const body = await readBody(request, 4096);
        const updated = await callAdmin(env, "updateUser", {
          id: userMatch[1], role: body.role, active: body.active, name: body.name, actor });
        return out(updated.data, updated.status);
      }
    }

    return bad("not_found", 404);
  } catch (error) {
    if (error && error.code) return bad(error.code, error.status || 400);
    console.error("muse-admin", error);
    return bad("internal_error", 500);
  }
}
