/* =========================================================
   Coffee The Muse — Durable Objects
   Kart, token, personel kilidi, masa sayacı ve yedek kod indeksi
   ========================================================= */
import { verifyToken, verifyPin } from "./crypto.js";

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
    const stamps = Number(row?.stamps) || 0;

    return {
      ok: true,
      cardId: row?.card_id || null,
      stamps,
      goal: 9,
      rewardReady: stamps >= 9,
      totalStamps: Number(row?.total_stamps) || 0,
      totalRedeemed: Number(row?.total_redeemed) || 0,
      lastStampAt: Number(row?.last_stamp_at) || 0,
      createdAt: Number(row?.created_at) || 0,
      history: history.map((entry) => ({ ts: Number(entry.ts), type: entry.type }))
    };
  }

  async handle(request) {
    const url = new URL(request.url);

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

    return fail("not_found", 404);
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
      "UPDATE card SET stamps = 0, total_redeemed = total_redeemed + 1 WHERE id = 1"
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
  }

  async fetch(request) {
    const url = new URL(request.url);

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
