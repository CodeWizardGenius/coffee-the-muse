/* =========================================================
   Coffee The Muse — Durable Objects
   Kart, token, personel kilidi, masa sayacı ve yedek kod indeksi
   ========================================================= */
import { verifyToken, verifyPin, dayKey, opsDayKey, addDays, presenceCode } from "./crypto.js";
import { tableBackup } from "./backup-tables.js";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE_PATTERN = /^[A-Z0-9]{8,16}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

const fail = (error, status = 400, extra = {}) => json({ ok: false, error, ...extra }, status);

async function readJson(request) {
  const text = await request.text();
  if (text.length > 8192) throw new Error("body_too_large");
  if (!text) return {};
  return JSON.parse(text);
}

function normalizeCode(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
}

/* =========================================================
   CardDO — kart başına SQLite
   ========================================================= */
export class CardDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;

    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS card (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        card_id TEXT NOT NULL DEFAULT '',
        stamps INTEGER NOT NULL DEFAULT 0,
        total_stamps INTEGER NOT NULL DEFAULT 0,
        total_redeemed INTEGER NOT NULL DEFAULT 0,
        last_stamp_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        type TEXT NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS used_tokens (
        nonce TEXT PRIMARY KEY,
        used_at INTEGER NOT NULL
      )
    `);
    // Kasadaki adisyon başına kazanılan damga ve kullanılan ikram (ref: adisyon kimliği)
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS pos_refs (
        ref TEXT PRIMARY KEY,
        earned INTEGER NOT NULL,
        redeemed INTEGER NOT NULL
      )
    `);
    if (!this.sql.exec("PRAGMA table_info(history)").toArray().some((column) => column.name === "ref")) {
      this.sql.exec("ALTER TABLE history ADD COLUMN ref TEXT NOT NULL DEFAULT ''");
    }
    this.sql.exec("INSERT OR IGNORE INTO card (id, created_at) VALUES (1, ?)", Date.now());

    this.queue = Promise.resolve();
  }

  fetch(request) {
    const run = () => this.handle(request);
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  state() {
    const row = this.sql.exec("SELECT * FROM card WHERE id = 1").toArray()[0];
    const history = this.sql.exec("SELECT ts, type FROM history ORDER BY id DESC LIMIT 50").toArray();
    // Kasadan bir seferde birden çok damga gelebilir; 9'u aşan kısım ikramdan sonra karta kalır.
    const balance = Number(row?.stamps) || 0;

    return {
      ok: true,
      cardId: row?.card_id || null,
      stamps: Math.min(9, Math.max(0, balance)),
      balance,
      goal: 9,
      rewardReady: balance >= 9,
      totalStamps: Number(row?.total_stamps) || 0,
      totalRedeemed: Number(row?.total_redeemed) || 0,
      lastStampAt: Number(row?.last_stamp_at) || 0,
      createdAt: Number(row?.created_at) || 0,
      history: history.map((entry) => ({ ts: Number(entry.ts), type: entry.type }))
    };
  }

  /** Yedeğe giren hâli; hiç damga almamış kart null döner. */
  snapshot() {
    const rows = (query) => [...this.sql.exec(query).raw()];
    const [card] = rows("SELECT card_id, stamps, total_stamps, total_redeemed, last_stamp_at, created_at FROM card");
    const history = rows("SELECT ts, type, ref FROM history ORDER BY id"), refs = rows("SELECT ref, earned, redeemed FROM pos_refs ORDER BY ref");
    return card[2] || history.length || refs.length ? { card, history, refs } : null;
  }

  /** was: bugünkü hâl yedekle aynı mı. exact değilse yalnızca verisi kaybolmuş kart geri gelir. */
  bringBack({ data, exact, apply }) {
    const now = this.snapshot(), was = JSON.stringify(now) === JSON.stringify(data) ? "same" : now ? "changed" : "missing";
    if (apply && (was === "missing" || (was === "changed" && exact))) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM history"); this.sql.exec("DELETE FROM pos_refs");
        if (!data) { this.sql.exec("UPDATE card SET stamps = 0, total_stamps = 0, total_redeemed = 0, last_stamp_at = 0"); return; }
        this.sql.exec("UPDATE card SET card_id = ?, stamps = ?, total_stamps = ?, total_redeemed = ?, last_stamp_at = ?, created_at = ?", ...data.card);
        for (const h of data.history) this.sql.exec("INSERT INTO history (ts, type, ref) VALUES (?, ?, ?)", ...h);
        for (const r of data.refs) this.sql.exec("INSERT INTO pos_refs (ref, earned, redeemed) VALUES (?, ?, ?)", ...r);
      });
    }
    return json({ ok: true, was });
  }

  async handle(request) {
    const url = new URL(request.url);

    // Yalnızca BackupDO çağırır; index.js bu iki yolu dışarı açmaz.
    if (url.pathname === "/backup") return json({ data: this.snapshot() });
    if (url.pathname === "/restore") return this.bringBack(await request.json());

    let body = {};
    if (request.method === "POST") {
      try {
        body = await readJson(request);
      } catch {
        return fail("invalid_body", 400);
      }
    }

    const cardId = String(body.cardId || "");
    if (cardId) {
      if (!UUID_PATTERN.test(cardId)) return fail("invalid_card", 400);
      this.sql.exec(
        "UPDATE card SET card_id = ? WHERE id = 1 AND (card_id = '' OR card_id IS NULL)",
        cardId
      );
    }

    if (request.method === "GET" && url.pathname === "/state") {
      return json(this.state());
    }

    if (request.method === "POST" && url.pathname === "/stamp") {
      return this.stamp(body);
    }

    if (request.method === "POST" && url.pathname === "/redeem") {
      if (request.headers.get("X-Muse-Staff") !== "1") return fail("forbidden", 403);
      return this.redeem();
    }

    // Yalnızca PosDO çağırır; index.js bu yolu dışarı açmaz.
    if (request.method === "POST" && url.pathname === "/pos-sync") {
      return this.posSync(body);
    }

    return fail("not_found", 404);
  }

  /* Bir adisyonun karta etkisini MUTLAK değerle yazar: aynı istek yinelenirse hiçbir şey değişmez,
     adisyon geri alınırsa 0/0 gönderilir. check: yeni ikram için yeterli damga aranır. */
  posSync(body) {
    const ref = String(body.ref || "");
    const earned = Number(body.earned);
    const redeemed = Number(body.redeemed);
    if (!UUID_PATTERN.test(ref) || !Number.isInteger(earned) || earned < 0 || !(redeemed === 0 || redeemed === 1)) {
      return fail("invalid_request", 400);
    }

    return this.ctx.storage.transactionSync(() => {
      const old = this.sql.exec("SELECT earned, redeemed FROM pos_refs WHERE ref = ?", ref).toArray()[0] || { earned: 0, redeemed: 0 };
      const addEarned = earned - Number(old.earned);
      const addRedeemed = redeemed - Number(old.redeemed);
      if (!addEarned && !addRedeemed) return json(this.state());

      const balance = Number(this.sql.exec("SELECT stamps FROM card WHERE id = 1").toArray()[0]?.stamps) || 0;
      if (body.check && addRedeemed > 0 && balance < 9) return fail("reward_not_ready", 409);

      const now = Date.now();
      this.sql.exec(
        `UPDATE card SET stamps = stamps + ?, total_stamps = total_stamps + ?, total_redeemed = total_redeemed + ?,
         last_stamp_at = CASE WHEN ? > 0 THEN ? ELSE last_stamp_at END WHERE id = 1`,
        addEarned - 9 * addRedeemed, addEarned, addRedeemed, addEarned, now
      );
      if (addEarned) {
        this.sql.exec("DELETE FROM history WHERE ref = ? AND type = 'stamp'", ref);
        for (let i = 0; i < Math.min(earned, 50); i += 1) this.sql.exec("INSERT INTO history (ts, type, ref) VALUES (?, 'stamp', ?)", now, ref);
      }
      if (addRedeemed > 0) this.sql.exec("INSERT INTO history (ts, type, ref) VALUES (?, 'redeem', ?)", now, ref);
      if (addRedeemed < 0) this.sql.exec("DELETE FROM history WHERE ref = ? AND type = 'redeem'", ref);

      if (earned || redeemed) this.sql.exec("INSERT INTO pos_refs (ref, earned, redeemed) VALUES (?, ?, ?) ON CONFLICT(ref) DO UPDATE SET earned = excluded.earned, redeemed = excluded.redeemed", ref, earned, redeemed);
      else this.sql.exec("DELETE FROM pos_refs WHERE ref = ?", ref);
      return json(this.state());
    });
  }

  async stamp(body) {
    const token = String(body.token || "");
    const now = Date.now();

    const payload = await verifyToken(this.env.STAMP_SECRET, token);
    if (!payload || payload.v !== 1 || !payload.n) {
      return fail("invalid_token", 401);
    }

    if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) * 1000 < now) {
      return fail("token_expired", 401);
    }

    const nonce = String(payload.n);
    const usedOnCard = this.sql.exec("SELECT 1 FROM used_tokens WHERE nonce = ?", nonce).toArray().length;
    if (usedOnCard) return fail("token_used", 409);

    const row = this.sql.exec("SELECT * FROM card WHERE id = 1").toArray()[0];
    const stamps = Number(row?.stamps) || 0;

    if (stamps >= 9) {
      return fail("reward_ready", 409, { message: "Önce hazır olan ikramı kullanın." });
    }

    const cooldownSeconds = Math.max(60, Number(this.env.STAMP_COOLDOWN_SECONDS) || 600);
    const lastStampAt = Number(row?.last_stamp_at) || 0;
    const elapsed = now - lastStampAt;

    if (lastStampAt && elapsed < cooldownSeconds * 1000) {
      return fail("cooldown", 429, {
        retryAfter: Math.ceil((cooldownSeconds * 1000 - elapsed) / 1000)
      });
    }

    // Token tek kullanımlıktır ve tüm kartlar için ortaktır.
    const tokenId = this.env.TOKENS.idFromName(nonce);
    const tokenStub = this.env.TOKENS.get(tokenId);
    const claim = await tokenStub.fetch("https://token/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nonce, exp: Number(payload.exp) })
    });

    if (claim.status === 409) return fail("token_used", 409);
    if (!claim.ok) return fail("token_service_unavailable", 503);

    const nextStamps = stamps + 1;
    this.sql.exec(
      "UPDATE card SET stamps = ?, total_stamps = total_stamps + 1, last_stamp_at = ? WHERE id = 1",
      nextStamps,
      now
    );
    this.sql.exec("INSERT INTO history (ts, type) VALUES (?, 'stamp')", now);
    this.sql.exec("INSERT OR IGNORE INTO used_tokens (nonce, used_at) VALUES (?, ?)", nonce, now);

    return json(this.state());
  }

  redeem() {
    const row = this.sql.exec("SELECT * FROM card WHERE id = 1").toArray()[0];
    const stamps = Number(row?.stamps) || 0;

    if (stamps < 9) {
      return fail("reward_not_ready", 409);
    }

    const now = Date.now();
    this.sql.exec(
      "UPDATE card SET stamps = stamps - 9, total_redeemed = total_redeemed + 1 WHERE id = 1"
    );
    this.sql.exec("INSERT INTO history (ts, type) VALUES (?, 'redeem')", now);

    return json(this.state());
  }
}

/* =========================================================
   TokenDO — token başına tek kullanım
   ========================================================= */
export class TokenDO {
  constructor(ctx, env) {
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS claims (
        nonce TEXT PRIMARY KEY,
        claimed_at INTEGER NOT NULL
      )
    `);
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (request.method !== "POST" || url.pathname !== "/claim") {
      return fail("not_found", 404);
    }

    let body;
    try {
      body = await readJson(request);
    } catch {
      return fail("invalid_body", 400);
    }

    const nonce = String(body.nonce || "");
    if (!nonce || nonce.length > 80) return fail("invalid_nonce", 400);

    const now = Date.now();
    this.sql.exec("DELETE FROM claims WHERE claimed_at < ?", now - 86400000);

    const existing = this.sql.exec("SELECT 1 FROM claims WHERE nonce = ?", nonce).toArray().length;
    if (existing) return fail("token_used", 409);

    this.sql.exec("INSERT INTO claims (nonce, claimed_at) VALUES (?, ?)", nonce, now);
    return json({ ok: true });
  }
}

/* =========================================================
   AuthDO — personel PIN kilidi
   ========================================================= */
export class AuthDO {
  constructor(ctx, env) {
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS auth (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        fails INTEGER NOT NULL DEFAULT 0,
        locked_until INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.sql.exec("INSERT OR IGNORE INTO auth (id) VALUES (1)");
    this.queue = Promise.resolve();
  }

  fetch(request) {
    const run = () => this.handle(request);
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  async handle(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/login") {
      return fail("not_found", 404);
    }

    let body;
    try {
      body = await readJson(request);
    } catch {
      return fail("invalid_body", 400);
    }

    const pin = String(body.pin || "");
    if (!pin || pin.length > 64) return fail("invalid_pin", 400);

    const now = Date.now();
    const row = this.sql.exec("SELECT * FROM auth WHERE id = 1").toArray()[0];
    let lockedUntil = Number(row?.locked_until) || 0;

    if (lockedUntil > now) {
      return fail("locked", 429, { retryAfter: Math.ceil((lockedUntil - now) / 1000) });
    }

    if (lockedUntil && lockedUntil <= now) {
      this.sql.exec("UPDATE auth SET fails = 0, locked_until = 0 WHERE id = 1");
      lockedUntil = 0;
    }

    const valid = await verifyPin(pin, this.env.STAFF_PIN_HASH);
    if (!valid) {
      const fails = (Number(row?.fails) || 0) + 1;
      if (fails >= 5) {
        const until = now + 15 * 60 * 1000;
        this.sql.exec("UPDATE auth SET fails = ?, locked_until = ? WHERE id = 1", fails, until);
        return fail("locked", 429, { retryAfter: 900 });
      }

      this.sql.exec("UPDATE auth SET fails = ? WHERE id = 1", fails);
      return fail("invalid_pin", 401, { remaining: 5 - fails });
    }

    this.sql.exec("UPDATE auth SET fails = 0, locked_until = 0 WHERE id = 1");
    return json({ ok: true });
  }
}

/* =========================================================
   StatsDO — günlük masa taramaları
   ========================================================= */

export class StatsDO {
  constructor(ctx, env) {
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS scans (
        day TEXT NOT NULL,
        masa INTEGER NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, masa)
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        day TEXT NOT NULL,
        event TEXT NOT NULL,
        masa INTEGER NOT NULL DEFAULT 0,
        count INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (day, event, masa)
      )
    `);
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/scan") {
      let body;
      try {
        body = await readJson(request);
      } catch {
        return fail("invalid_body", 400);
      }

      const day = String(body.day || "");
      const masa = Number(body.masa);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isInteger(masa) || masa < 1 || masa > 99) {
        return fail("invalid_scan", 400);
      }

      this.sql.exec(
        `INSERT INTO scans (day, masa, count) VALUES (?, ?, 1)
         ON CONFLICT(day, masa) DO UPDATE SET count = count + 1`,
        day,
        masa
      );
      this.sql.exec("DELETE FROM scans WHERE day < ?", body.cleanupBefore || "0000-00-00");

      return json({ ok: true });
    }

    if (request.method === "POST" && url.pathname === "/event") {
      let body;
      try {
        body = await readJson(request);
      } catch {
        return fail("invalid_body", 400);
      }

      const day = String(body.day || "");
      const event = String(body.event || "");
      const masa = Number(body.masa) || 0;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !/^[a-z_]{3,40}$/.test(event) ||
        !Number.isInteger(masa) ||
        masa < 0 ||
        masa > 99
      ) {
        return fail("invalid_event", 400);
      }

      this.sql.exec(
        `INSERT INTO events (day, event, masa, count) VALUES (?, ?, ?, 1)
         ON CONFLICT(day, event, masa) DO UPDATE SET count = count + 1`,
        day,
        event,
        masa
      );
      this.sql.exec("DELETE FROM events WHERE day < ?", body.cleanupBefore || "0000-00-00");

      return json({ ok: true });
    }

    if (request.method === "GET" && url.pathname === "/events") {
      const since = String(url.searchParams.get("since") || "0000-00-00");
      const rows = this.sql
        .exec(
          "SELECT day, event, masa, count FROM events WHERE day >= ? ORDER BY day DESC, event ASC, masa ASC LIMIT 2000",
          since
        )
        .toArray();

      return json({
        ok: true,
        rows: rows.map((row) => ({
          day: row.day,
          event: row.event,
          masa: Number(row.masa),
          count: Number(row.count)
        }))
      });
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      const since = String(url.searchParams.get("since") || "0000-00-00");
      const rows = this.sql
        .exec("SELECT day, masa, count FROM scans WHERE day >= ? ORDER BY day DESC, masa ASC LIMIT 2000", since)
        .toArray();

      return json({
        ok: true,
        rows: rows.map((row) => ({ day: row.day, masa: Number(row.masa), count: Number(row.count) }))
      });
    }

    return fail("not_found", 404);
  }
}

/* =========================================================
   OpsDO — işletme içi operasyon (tek örnek: "main")
   Masa çağrıları, "bugün yok" işaretleri, günlük durum ve ayarlar.
   Kişisel veri tutmaz: yalnızca masa no + talep tipi + zaman.
   ========================================================= */
const REQUEST_TYPES = new Set(["waiter", "bill"]);
const ITEM_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_AVAILABILITY_ROWS = 200;
const GLOBAL_REQUESTS_PER_MINUTE = 40;
const REQUEST_RETENTION_DAYS = 120;
const OPEN_REQUEST_EXPIRE_MS = 4 * 3600 * 1000;

const PRESENCE_FAIL_WINDOW_MS = 15 * 60 * 1000;
const PRESENCE_FAILS_PER_CLIENT = 10;
const PRESENCE_FAILS_GLOBAL = 60;

export const OPS_DEFAULT_SETTINGS = Object.freeze({
  requestsEnabled: true,
  presenceRequired: true,
  cooldownSeconds: 120,
  dailyLimit: 20,
  resetHour: 4,
  soldoutMode: "show"
});

const clampInt = (value, min, max, fallback) => {
  const number = Number(value);
  if (!Number.isInteger(number)) return fallback;
  return Math.min(Math.max(number, min), max);
};

export function sanitizeSettings(input = {}, base = OPS_DEFAULT_SETTINGS) {
  return {
    requestsEnabled: typeof input.requestsEnabled === "boolean" ? input.requestsEnabled : base.requestsEnabled,
    presenceRequired: typeof input.presenceRequired === "boolean" ? input.presenceRequired : base.presenceRequired,
    cooldownSeconds: clampInt(input.cooldownSeconds, 30, 1800, base.cooldownSeconds),
    dailyLimit: clampInt(input.dailyLimit, 1, 200, base.dailyLimit),
    resetHour: clampInt(input.resetHour, 0, 23, base.resetHour),
    soldoutMode: input.soldoutMode === "hide" || input.soldoutMode === "show" ? input.soldoutMode : base.soldoutMode
  };
}

const cleanText = (value, max) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

/* "Bugün yok" işaretleri her sabah sıfırlandığı için yedeğe girmez. */
// Masa çağrıları yedeğe girmez: gizlilik sayfası 120 günde silindiklerini söylüyor
const OPS_BACKUP = [{ table: "kv", key: ["key"] }];

export class OpsDO {
  constructor(ctx, env) {
    this.env = env;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.timeZone = env.TIME_ZONE || "Europe/Istanbul";

    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS requests (
        id TEXT PRIMARY KEY,
        masa INTEGER NOT NULL,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        day TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        closed_at INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.sql.exec("CREATE INDEX IF NOT EXISTS requests_masa_type ON requests (masa, type, created_at)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS requests_status ON requests (status, created_at)");
    // Hatalı kod denemeleri yalnızca bellekte tutulur; IP adresi diske yazılmaz.
    this.presenceFails = [];
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS availability (
        item_id TEXT PRIMARY KEY,
        available INTEGER NOT NULL,
        ops_day TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);

    this.queue = Promise.resolve();
  }

  fetch(request) {
    const run = () => this.handle(request);
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  getKv(key) {
    const row = this.sql.exec("SELECT value FROM kv WHERE key = ?", key).toArray()[0];
    if (!row) return null;
    try {
      return JSON.parse(row.value);
    } catch {
      return null;
    }
  }

  setKv(key, value) {
    this.sql.exec(
      `INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      JSON.stringify(value),
      Date.now()
    );
  }

  settings() {
    return sanitizeSettings(this.getKv("settings") || {});
  }

  today(now = new Date()) {
    return dayKey(now, this.timeZone);
  }

  opsDay(now = new Date(), settings = this.settings()) {
    return opsDayKey(now, this.timeZone, settings.resetHour);
  }

  async handle(request) {
    const url = new URL(request.url);
    if (url.hostname === "backup") return tableBackup(this.storage, request, OPS_BACKUP);
    let body = {};
    if (request.method === "POST") {
      try {
        body = await readJson(request);
      } catch {
        return fail("invalid_body", 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return fail("invalid_body", 400);
    }

    const route = `${request.method} ${url.pathname}`;
    switch (route) {
      case "POST /request":
        return this.createRequest(body);
      case "POST /presence/code":
        return this.checkPresenceCode(body);
      case "GET /requests":
        return this.listRequests();
      case "POST /requests/close":
        return this.closeRequest(body);
      case "GET /availability":
        return json(this.availability());
      case "POST /availability":
        return this.setAvailability(body);
      case "GET /status":
        return json(this.status());
      case "POST /status":
        return this.setStatus(body);
      case "GET /settings":
        return json({ ok: true, settings: this.settings() });
      case "POST /settings":
        return this.saveSettings(body);
      case "GET /daily":
        return json(this.daily());
      case "POST /daily":
        return this.setDaily(body);
      case "GET /report":
        return this.report(url);
      default:
        return fail("not_found", 404);
    }
  }

  /* ---------------- Masa çağrıları ---------------- */
  createRequest(body) {
    const masa = Number(body.masa);
    const type = String(body.type || "");
    if (!Number.isInteger(masa) || masa < 1 || masa > 99) return fail("invalid_masa", 400);
    if (!REQUEST_TYPES.has(type)) return fail("invalid_type", 400);

    const settings = this.settings();
    if (!settings.requestsEnabled) return fail("disabled", 403);
    if (settings.presenceRequired && body.present !== true) return fail("presence_required", 403);

    const now = Date.now();
    const day = this.today(new Date(now));

    // Temizlik: eski kayıtlar silinir, unutulmuş açık talepler düşer.
    this.sql.exec("DELETE FROM requests WHERE day < ?", addDays(day, -REQUEST_RETENTION_DAYS));
    this.sql.exec(
      "UPDATE requests SET status = 'expired', closed_at = ? WHERE status = 'open' AND created_at < ?",
      now,
      now - OPEN_REQUEST_EXPIRE_MS
    );

    const cooldownMs = settings.cooldownSeconds * 1000;
    const last = this.sql
      .exec("SELECT created_at FROM requests WHERE masa = ? AND type = ? ORDER BY created_at DESC LIMIT 1", masa, type)
      .toArray()[0];
    const elapsed = last ? now - Number(last.created_at) : Infinity;
    if (elapsed < cooldownMs) {
      return fail("cooldown", 429, { retryAfter: Math.ceil((cooldownMs - elapsed) / 1000) });
    }

    const dailyCount = Number(
      this.sql.exec("SELECT COUNT(*) AS n FROM requests WHERE masa = ? AND day = ?", masa, day).toArray()[0]?.n || 0
    );
    if (dailyCount >= settings.dailyLimit) {
      return fail("daily_limit", 429, { retryAfter: 3600 });
    }

    const recentGlobal = Number(
      this.sql.exec("SELECT COUNT(*) AS n FROM requests WHERE created_at > ?", now - 60000).toArray()[0]?.n || 0
    );
    if (recentGlobal >= GLOBAL_REQUESTS_PER_MINUTE) {
      return fail("busy", 429, { retryAfter: 30 });
    }

    const id = crypto.randomUUID();
    this.sql.exec(
      "INSERT INTO requests (id, masa, type, status, day, created_at) VALUES (?, ?, ?, 'open', ?, ?)",
      id,
      masa,
      type,
      day,
      now
    );

    return json({ ok: true, id, retryAfter: settings.cooldownSeconds });
  }

  /* Kafede olduğunu günün koduyla kanıtlama (konum izni vermeyenler için) */
  async checkPresenceCode(body) {
    const now = Date.now();
    const client = String(body.client || "");
    this.presenceFails = this.presenceFails.filter((entry) => entry.at > now - PRESENCE_FAIL_WINDOW_MS);
    const own = this.presenceFails.filter((entry) => entry.client === client);
    if (own.length >= PRESENCE_FAILS_PER_CLIENT || this.presenceFails.length >= PRESENCE_FAILS_GLOBAL) {
      const oldest = (own.length >= PRESENCE_FAILS_PER_CLIENT ? own : this.presenceFails)[0].at;
      return fail("locked", 429, { retryAfter: Math.max(1, Math.ceil((oldest + PRESENCE_FAIL_WINDOW_MS - now) / 1000)) });
    }
    if (String(body.code || "") !== (await presenceCode(this.env.STAMP_SECRET, this.opsDay()))) {
      this.presenceFails.push({ client, at: now });
      return fail("invalid_code", 403);
    }
    return json({ ok: true });
  }

  async listRequests() {
    const now = Date.now();
    const today = this.today(new Date(now));
    const weekStart = addDays(today, -6);

    this.sql.exec(
      "UPDATE requests SET status = 'expired', closed_at = ? WHERE status = 'open' AND created_at < ?",
      now,
      now - OPEN_REQUEST_EXPIRE_MS
    );

    const open = this.sql
      .exec("SELECT id, masa, type, created_at FROM requests WHERE status = 'open' ORDER BY created_at ASC LIMIT 200")
      .toArray()
      .map((row) => ({ id: row.id, masa: Number(row.masa), type: row.type, createdAt: Number(row.created_at) }));

    const counts = (since) => {
      const rows = this.sql
        .exec("SELECT type, COUNT(*) AS n FROM requests WHERE day >= ? GROUP BY type", since)
        .toArray();
      const result = { waiter: 0, bill: 0, total: 0 };
      rows.forEach((row) => {
        if (REQUEST_TYPES.has(row.type)) result[row.type] = Number(row.n) || 0;
      });
      result.total = result.waiter + result.bill;
      return result;
    };

    const settings = this.settings();
    const code = settings.presenceRequired ? await presenceCode(this.env.STAMP_SECRET, this.opsDay()) : "";
    return json({ ok: true, now, today, open, presenceCode: code, counts: { today: counts(today), week: counts(weekStart) } });
  }

  closeRequest(body) {
    const id = String(body.id || "");
    if (!UUID_PATTERN.test(id)) return fail("invalid_id", 400);

    const row = this.sql.exec("SELECT status FROM requests WHERE id = ?", id).toArray()[0];
    if (!row) return fail("not_found", 404);
    if (row.status === "open") {
      this.sql.exec("UPDATE requests SET status = 'closed', closed_at = ? WHERE id = ?", Date.now(), id);
    }
    return json({ ok: true, id });
  }

  /* ---------------- Bugün yok ---------------- */
  availability() {
    const settings = this.settings();
    const opsDay = this.opsDay(new Date(), settings);
    // Önceki işletme günlerinin işaretleri geçersizdir (04:00'te otomatik sıfırlama).
    this.sql.exec("DELETE FROM availability WHERE ops_day <> ?", opsDay);
    const unavailable = this.sql
      .exec("SELECT item_id FROM availability WHERE available = 0 ORDER BY item_id LIMIT ?", MAX_AVAILABILITY_ROWS)
      .toArray()
      .map((row) => row.item_id);
    return { ok: true, opsDay, resetHour: settings.resetHour, mode: settings.soldoutMode, unavailable };
  }

  setAvailability(body) {
    const itemId = String(body.itemId || "");
    if (!ITEM_PATTERN.test(itemId)) return fail("invalid_item", 400);
    if (typeof body.available !== "boolean") return fail("invalid_available", 400);

    const opsDay = this.opsDay();
    this.sql.exec("DELETE FROM availability WHERE ops_day <> ?", opsDay);

    if (body.available) {
      this.sql.exec("DELETE FROM availability WHERE item_id = ?", itemId);
    } else {
      const count = Number(this.sql.exec("SELECT COUNT(*) AS n FROM availability").toArray()[0]?.n || 0);
      const exists = this.sql.exec("SELECT 1 FROM availability WHERE item_id = ?", itemId).toArray().length;
      if (!exists && count >= MAX_AVAILABILITY_ROWS) return fail("too_many_items", 400);
      this.sql.exec(
        `INSERT INTO availability (item_id, available, ops_day, updated_at) VALUES (?, 0, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET available = 0, ops_day = excluded.ops_day, updated_at = excluded.updated_at`,
        itemId,
        opsDay,
        Date.now()
      );
    }

    return json(this.availability());
  }

  /* ---------------- Günlük durum ---------------- */
  status() {
    const today = this.today();
    const settings = this.settings();
    const stored = this.getKv("status");
    const active = Boolean(stored && stored.date === today);
    return {
      ok: true,
      date: today,
      override: active,
      closedToday: active ? Boolean(stored.closed) : null,
      message: active ? String(stored.message || "") : "",
      requestsEnabled: settings.requestsEnabled,
      presenceRequired: settings.presenceRequired
    };
  }

  setStatus(body) {
    if (typeof body.closed !== "boolean") return fail("invalid_status", 400);
    const message = cleanText(body.message, 160);
    const today = this.today();

    if (body.clear === true) {
      this.sql.exec("DELETE FROM kv WHERE key = 'status'");
    } else {
      this.setKv("status", { date: today, closed: body.closed, message: body.closed ? message : "" });
    }
    return json(this.status());
  }

  saveSettings(body) {
    const next = sanitizeSettings(body, this.settings());
    this.setKv("settings", next);
    return json({ ok: true, settings: next });
  }

  /* ---------------- Günün önerisi ve duyuru ---------------- */
  daily() {
    const stored = this.getKv("daily");
    if (!stored || typeof stored !== "object") {
      return { ok: true, override: false, daily: null };
    }
    return { ok: true, override: true, daily: stored };
  }

  setDaily(body) {
    if (body.clear === true) {
      this.sql.exec("DELETE FROM kv WHERE key = 'daily'");
      return json(this.daily());
    }

    const itemId = String(body.itemId || "").trim();
    if (itemId && !ITEM_PATTERN.test(itemId)) return fail("invalid_item", 400);

    const note = cleanText(body.note, 160);
    const announcementText = cleanText(body.announcement, 160);
    const announcementActive = Boolean(announcementText) && body.announcementActive !== false;

    if (!itemId && !announcementActive) {
      this.sql.exec("DELETE FROM kv WHERE key = 'daily'");
      return json(this.daily());
    }

    const today = this.today();
    const record = {
      date: today,
      suggestion: itemId
        ? { itemId, eyebrow: "Günün önerisi", note }
        : null,
      announcement: {
        active: announcementActive,
        text: announcementActive ? announcementText : ""
      }
    };
    this.setKv("daily", record);
    return json(this.daily());
  }

  /* ---------------- Rapor (kişisel veri yok) ---------------- */
  report(url) {
    const days = clampInt(url.searchParams.get("days"), 1, 31, 7);
    const today = this.today();
    const yesterday = addDays(today, -1);
    const weekStart = addDays(today, -6);
    const since = addDays(today, -(days - 1));

    const rows = this.sql
      .exec("SELECT day, type, created_at FROM requests WHERE day >= ? ORDER BY day DESC, created_at ASC LIMIT 5000", since)
      .toArray();

    const byDay = new Map();
    const byHour = new Array(24).fill(0);
    const summary = { yesterday: 0, today: 0, week: 0 };
    const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: this.timeZone, hour: "2-digit", hourCycle: "h23" });

    rows.forEach((row) => {
      const entry = byDay.get(row.day) || { day: row.day, waiter: 0, bill: 0, total: 0 };
      if (row.type === "waiter") entry.waiter += 1;
      else if (row.type === "bill") entry.bill += 1;
      entry.total += 1;
      byDay.set(row.day, entry);

      if (row.day === today) summary.today += 1;
      if (row.day === yesterday) summary.yesterday += 1;
      if (row.day >= weekStart) summary.week += 1;

      const h = Number(hourFmt.format(new Date(Number(row.created_at))));
      if (Number.isInteger(h) && h >= 0 && h < 24) byHour[h] += 1;
    });

    const daily = Array.from(byDay.values()).sort((a, b) => (a.day < b.day ? 1 : -1));
    const hours = byHour
      .map((count, hour) => ({ hour, count }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count || a.hour - b.hour);

    return json({ ok: true, today, yesterday, since, days, summary, daily, hours });
  }
}

/* =========================================================
   IndexDO — kısa yedek kodu → kart kimliği
   ========================================================= */
export class IndexDO {
  constructor(ctx, env) {
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS codes (
        code TEXT PRIMARY KEY,
        card_id TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
    this.sql.exec("CREATE INDEX IF NOT EXISTS codes_card ON codes (card_id)");
    this.storage = ctx.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);

    // Yalnızca BackupDO çağırır; index.js bu iki yolu dışarı açmaz.
    if (url.pathname === "/codes") {
      const q = url.searchParams;
      return json({ rows: [...this.sql.exec("SELECT code, card_id, created_at FROM codes WHERE code > ? ORDER BY code LIMIT ?", q.get("after"), Number(q.get("limit"))).raw()] });
    }
    if (url.pathname === "/restore") {
      const { rows, apply } = await request.json();
      return json({ missing: this.storage.transactionSync(() => rows.filter(([code, card, at]) => {
        if (!CODE_PATTERN.test(code) || !UUID_PATTERN.test(card) || this.sql.exec("SELECT 1 FROM codes WHERE code = ?", code).toArray().length) return false;
        if (apply) this.sql.exec("INSERT INTO codes (code, card_id, created_at) VALUES (?, ?, ?)", code, card, Number(at));
        return true;
      }).length) });
    }

    let body;
    if (request.method === "POST") {
      try {
        body = await readJson(request);
      } catch {
        return fail("invalid_body", 400);
      }
    }

    if (request.method === "POST" && url.pathname === "/register") {
      const code = normalizeCode(body.backupCode);
      const cardId = String(body.cardId || "");

      if (!CODE_PATTERN.test(code) || !UUID_PATTERN.test(cardId)) {
        return fail("invalid_register", 400);
      }

      const existing = this.sql.exec("SELECT card_id FROM codes WHERE code = ?", code).toArray()[0];
      if (existing) {
        if (existing.card_id === cardId) return json({ ok: true });
        return fail("code_taken", 409);
      }

      try {
        this.sql.exec(
          "INSERT INTO codes (code, card_id, created_at) VALUES (?, ?, ?)",
          code,
          cardId,
          Date.now()
        );
      } catch {
        return fail("code_taken", 409);
      }
      return json({ ok: true });
    }

    /* Kasa: okutulan QR (kart kimliği), kartın üstündeki 8 haneli numara ya da yedek kod */
    if (request.method === "POST" && url.pathname === "/find") {
      const query = normalizeCode(body.query);
      const hex = String(body.query || "").slice(0, 80).toLowerCase().replace(/[^a-z0-9]/g, "");
      let rows = [];
      if (/^[0-9a-f]{32}$/.test(hex)) {
        const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
        rows = this.sql.exec("SELECT DISTINCT card_id FROM codes WHERE card_id = ?", id).toArray();
      } else {
        if (/^[0-9a-f]{8}$/.test(hex)) {
          rows = this.sql.exec("SELECT DISTINCT card_id FROM codes WHERE card_id >= ? AND card_id < ? LIMIT 2", hex, `${hex}g`).toArray();
        }
        if (!rows.length && CODE_PATTERN.test(query)) {
          rows = this.sql.exec("SELECT card_id FROM codes WHERE code = ?", query).toArray();
        }
      }
      if (rows.length > 1) return fail("card_ambiguous", 409);
      if (!rows.length) return fail("card_not_found", 404);
      return json({ ok: true, cardId: rows[0].card_id });
    }

    if (request.method === "POST" && url.pathname === "/resolve") {
      const code = normalizeCode(body.backupCode);
      if (!CODE_PATTERN.test(code)) return fail("invalid_code", 400);

      const row = this.sql.exec("SELECT card_id FROM codes WHERE code = ?", code).toArray()[0];
      if (!row) return fail("code_not_found", 404);

      return json({ ok: true, cardId: row.card_id });
    }

    return fail("not_found", 404);
  }
}
