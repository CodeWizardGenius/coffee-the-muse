/* =========================================================
   Coffee The Muse — Kasa (masa, adisyon, ödeme, rapor)
   - PosDO: tek örnek ("main"), senkron SQLite; tutarlar KURUŞ cinsinden tam sayıdır
   - /admin/pos/:işlem uçlarını admin.js oturum kontrolünden sonra buraya aktarır
   - Muse Kart: damga ve ikramın doğrusu ADİSYONDUR. Değişen her adisyon card_sync'e yazılır, karta (CardDO) mutlak
     değerle gönderilir; gönderilemezse alarm yeniden dener. Böylece damga ne kaybolur ne iki kez yazılır.
   - İstemci her satır ve ödeme için kimlik (UUID) üretir: bağlantı kopup istek yinelenirse ikinci kez yazılmaz
   ========================================================= */
import { opsDayKey } from "./crypto.js";
import { SEED_PRODUCTS, SEED_TABLES } from "./pos-seed.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IMAGE = 200 * 1024; // istemci 400 piksellik kare WebP gönderir
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = ["cash", "card", "other"];
const MAX_AMOUNT = 100000000; // 1.000.000 TL
const RESET_HOUR = 4; // gece yarısından sonraki satış önceki güne yazılır

/** İşlem → yalnızca yönetici mi? Burada olmayan işlem dışarıdan çağrılamaz. */
export const POS_OPS = {
  state: false, order: false, add: false, quick: false, qty: false, note: false, discount: false, pay: false, move: false, stock: false,
  card_find: false, card: false, reward: false, customers: true,
  report: true, undo: true, product: true, table: true, image: true
};

const RETRY_MS = 5 * 60 * 1000;
/** Damga kazandıran ürün varsayılanı: kahveler; ekstra shot/şurup değil. Sonradan Kasa Ürünleri'nden değişir. */
const isCoffee = (name, category) => /^(Soğuk )?Kahveler$/.test(category) && !/^Ekstra /.test(name);

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const int = (value, min, max, code) => {
  if (!Number.isInteger(value) || value < min || value > max) throw err(code);
  return value;
};
const uuid = (value) => { if (!UUID.test(String(value || ""))) throw err("invalid_id"); return String(value); };

export class PosDO {
  constructor(ctx, env) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.ctx = ctx;
    this.env = env;
    this.queue = Promise.resolve(); // karta giden istekler sırayla
    this.timeZone = env.TIME_ZONE || "Europe/Istanbul";
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS tables (id TEXT PRIMARY KEY, name TEXT NOT NULL, area TEXT NOT NULL, sort INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price INTEGER NOT NULL,
        available INTEGER NOT NULL DEFAULT 1, sort INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, table_id TEXT, table_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
        guests INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '',
        discount_kind TEXT NOT NULL DEFAULT 'tl', discount INTEGER NOT NULL DEFAULT 0,
        day TEXT NOT NULL, opened_at INTEGER NOT NULL, opened_by TEXT NOT NULL,
        closed_at INTEGER NOT NULL DEFAULT 0, closed_by TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS lines (
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL, product_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
        price INTEGER NOT NULL, qty INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, created_by TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL, method TEXT NOT NULL, amount INTEGER NOT NULL,
        void INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, created_by TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_open_order ON orders (table_id) WHERE status = 'open' AND table_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS orders_day ON orders (day, status);
      CREATE INDEX IF NOT EXISTS lines_order ON lines (order_id);
      CREATE INDEX IF NOT EXISTS payments_order ON payments (order_id);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, data BLOB NOT NULL);
    `);
    // 0.1.15: ürün fotoğrafı (eski kayıtlarda sütun yok)
    if (!this.all("PRAGMA table_info(products)").some((c) => c.name === "image")) {
      this.sql.exec("ALTER TABLE products ADD COLUMN image TEXT NOT NULL DEFAULT ''");
    }
    this.storage.transactionSync(() => this.seed());
    // 0.1.15: Muse Kart
    if (!this.all("PRAGMA table_info(orders)").some((c) => c.name === "card_id")) {
      this.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE products ADD COLUMN stamp INTEGER NOT NULL DEFAULT 0");
        for (const p of this.all("SELECT id, name, category FROM products")) if (isCoffee(p.name, p.category)) this.sql.exec("UPDATE products SET stamp = 1 WHERE id = ?", p.id);
        this.sql.exec("ALTER TABLE lines ADD COLUMN stamp INTEGER NOT NULL DEFAULT 0");
        this.sql.exec("UPDATE lines SET stamp = COALESCE((SELECT stamp FROM products p WHERE p.id = lines.product_id), 0)");
        this.sql.exec("ALTER TABLE orders ADD COLUMN reward_line TEXT NOT NULL DEFAULT ''");
        this.sql.exec("ALTER TABLE orders ADD COLUMN card_id TEXT NOT NULL DEFAULT ''");
        this.sql.exec("CREATE INDEX orders_card ON orders (card_id) WHERE card_id <> ''");
        this.sql.exec("CREATE TABLE card_sync (order_id TEXT NOT NULL, card_id TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (order_id, card_id))");
      });
    }
  }

  all(query, ...args) { return this.sql.exec(query, ...args).toArray(); }
  one(query, ...args) { return this.all(query, ...args)[0]; }

  seed() {
    if (this.one("SELECT 1 FROM kv WHERE key = 'seeded'")) return;
    let sort = 0;
    for (const [area, names] of SEED_TABLES) {
      for (const name of names) this.sql.exec("INSERT INTO tables (id, name, area, sort) VALUES (?, ?, ?, ?)", crypto.randomUUID(), name, area, ++sort);
    }
    sort = 0;
    for (const [category, items] of Object.entries(SEED_PRODUCTS)) {
      for (const [name, price] of Object.entries(items)) {
        this.sql.exec("INSERT INTO products (id, name, category, price, sort) VALUES (?, ?, ?, ?, ?)", crypto.randomUUID(), name, category, price * 100, ++sort);
      }
    }
    this.sql.exec("INSERT INTO kv (key, value) VALUES ('seeded', '1')");
  }

  async fetch(request) {
    const op = new URL(request.url).pathname.slice(1);
    if (request.method === "GET") { // fotoğraf: adresi tahmin edilemez, içeriği değişmez
      const row = op.startsWith("image/") && this.one("SELECT data FROM images WHERE id = ?", op.slice(6));
      return row ? new Response(row.data) : json({ ok: false, error: "not_found" }, 404);
    }
    if (!Object.hasOwn(POS_OPS, op)) return json({ ok: false, error: "not_found" }, 404);
    try {
      const { body, actor } = await request.json();
      const result = typeof this[`run_${op}`] === "function"
        ? await this[`run_${op}`](body || {}, actor)
        : this.storage.transactionSync(() => this[`op_${op}`](body || {}, actor));
      return json({ ok: true, ...result });
    } catch (error) {
      if (error && error.code && error.status) return json({ ok: false, error: error.code }, error.status);
      console.error("pos-do", error);
      return json({ ok: false, error: "internal_error" }, 500);
    } finally { this.kick(); }
  }

  /* ---- Muse Kart eşitleme ---- */
  serial(fn) {
    const result = this.queue.then(fn, fn);
    this.queue = result.catch(() => undefined);
    return result;
  }

  /** Adisyonun karta etkisi değişmiş olabilir; değişiklikle AYNI işlemde çağrılır. */
  dirty(orderId, cardId) {
    if (cardId) this.sql.exec("INSERT INTO card_sync (order_id, card_id, seq) VALUES (?, ?, 1) ON CONFLICT(order_id, card_id) DO UPDATE SET seq = seq + 1", orderId, cardId);
  }

  kick() {
    if (!this.one("SELECT 1 FROM card_sync")) return;
    this.storage.setAlarm(Date.now() + RETRY_MS);
    this.ctx.waitUntil(this.serial(() => this.flush()));
  }

  async alarm() {
    await this.serial(() => this.flush());
    if (this.one("SELECT 1 FROM card_sync")) this.storage.setAlarm(Date.now() + RETRY_MS);
  }

  cardFetch(cardId, path, body) {
    return this.env.CARDS.get(this.env.CARDS.idFromName(cardId)).fetch(`https://card/${path}`,
      body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
  }

  /** Yalnızca serial() içinden çağrılır. Gönderilemeyen satır kalır, diğerlerini engellemez. */
  async flush() {
    for (const row of this.all("SELECT * FROM card_sync")) {
      try {
        for (let left = 5; left > 0; left -= 1) { // gönderirken adisyon yine değiştiyse yeniden
          const { seq } = this.one("SELECT seq FROM card_sync WHERE order_id = ? AND card_id = ?", row.order_id, row.card_id);
          const o = this.one("SELECT * FROM orders WHERE id = ? AND card_id = ?", row.order_id, row.card_id);
          const earned = o && o.status === "paid" ? this.view(o).stamps : 0;
          const redeemed = o && o.reward_line && (o.status === "paid" || o.status === "open") ? 1 : 0;
          const res = await this.cardFetch(row.card_id, "pos-sync", { cardId: row.card_id, ref: row.order_id, earned, redeemed });
          if (!res.ok) throw new Error(`card ${res.status}`);
          if (this.sql.exec("DELETE FROM card_sync WHERE order_id = ? AND card_id = ? AND seq = ?", row.order_id, row.card_id, seq).rowsWritten) break;
        }
      } catch (error) { console.error("pos-card-sync", error); }
    }
  }

  async findCard(query) {
    let res; let data;
    try {
      res = await this.env.INDEX.get(this.env.INDEX.idFromName("codes")).fetch("https://index/find", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: String(query || "").slice(0, 80) }) });
      data = await res.json();
    } catch { throw err("card_unavailable", 503); }
    if (!res.ok) throw err(data.error || "card_unavailable", res.status);
    return data.cardId;
  }

  /** Önce karttan ikramı ayırır, sonra kasaya yazar. Kasaya yazılamazsa eşitleme damgaları karta geri verir. */
  claim(orderId, cardId, commit) {
    return this.serial(async () => {
      this.storage.transactionSync(() => this.dirty(orderId, cardId));
      this.storage.setAlarm(Date.now() + RETRY_MS);
      let res; let data;
      try { res = await this.cardFetch(cardId, "pos-sync", { cardId, ref: orderId, earned: 0, redeemed: 1, check: true }); data = await res.json(); }
      catch { throw err("card_unavailable", 503); }
      if (!res.ok) throw err(data.error || "card_unavailable", res.status);
      return this.storage.transactionSync(commit);
    });
  }

  setReward(orderId, lineId) {
    const line = this.one("SELECT * FROM lines WHERE id = ? AND order_id = ? AND qty > 0 AND stamp = 1", uuid(lineId), orderId);
    if (!line) throw err("reward_line_missing", 409);
    this.sql.exec("UPDATE orders SET reward_line = ? WHERE id = ?", line.id, orderId);
    return line;
  }

  /** Müşterinin damgası ve kafedeki geçmişi */
  async run_card_find({ query }) {
    const cardId = await this.findCard(query);
    let state;
    try { const res = await this.cardFetch(cardId, "state"); state = await res.json(); } catch { throw err("card_unavailable", 503); }
    const paid = "status = 'paid' AND card_id = ?";
    const sums = this.one(`SELECT COUNT(DISTINCT day) AS visits, MAX(closed_at) AS last FROM orders WHERE ${paid}`, cardId);
    const usual = this.all(`SELECT name FROM lines WHERE qty > 0 AND order_id IN (SELECT id FROM orders WHERE ${paid}) GROUP BY product_id ORDER BY SUM(qty) DESC, MAX(created_at) DESC LIMIT 3`, cardId).map((r) => r.name);
    return { card: { id: cardId, stamps: state.stamps, balance: state.balance, rewardReady: state.rewardReady, lastStampAt: state.lastStampAt, visits: sums.visits, lastVisit: sums.last || 0, usual } };
  }

  /** Adisyona kart bağlar ya da (cardId boşsa) kaldırır */
  async run_card({ orderId, cardId }) {
    const next = cardId ? await this.findCard(uuid(cardId)) : "";
    return this.serial(() => this.storage.transactionSync(() => {
      const order = this.openOrder(orderId);
      if (order.card_id !== next) {
        this.dirty(order.id, order.card_id);
        this.sql.exec("UPDATE orders SET card_id = ?, reward_line = '' WHERE id = ?", next, order.id);
      }
      return { order: this.view(this.openOrder(order.id)) };
    }));
  }

  /** 10. kahve ikramı: lineId'deki kahvenin bir adedi ücretsiz olur; lineId boşsa ikram geri alınır */
  async run_reward({ orderId, lineId }, actor) {
    const order = this.openOrder(orderId);
    if (!lineId) {
      return this.serial(() => this.storage.transactionSync(() => {
        const now = this.openOrder(order.id);
        this.sql.exec("UPDATE orders SET reward_line = '' WHERE id = ?", now.id);
        this.dirty(now.id, now.card_id);
        return { order: this.view(this.openOrder(now.id)), audit: now.reward_line ? `${now.table_name}: ikram geri alındı` : "" };
      }));
    }
    if (!order.card_id) throw err("card_missing", 409);
    return this.claim(order.id, order.card_id, () => {
      const now = this.openOrder(order.id);
      if (now.card_id !== order.card_id) throw err("order_changed", 409);
      const line = this.setReward(now.id, lineId);
      return { ...this.settle(now.id, actor), audit: `${now.table_name}: ${line.name} (${line.price / 100} ₺)` };
    });
  }

  today() { return opsDayKey(new Date(), this.timeZone, RESET_HOUR); }

  /* ---- Okuma ---- */
  view(order) {
    const lines = this.all("SELECT id, product_id AS productId, name, category, price, qty, note, stamp, created_at AS createdAt, created_by AS createdBy FROM lines WHERE order_id = ? AND qty > 0 ORDER BY created_at, rowid", order.id);
    const payments = this.all("SELECT id, method, amount, ts, created_by AS createdBy FROM payments WHERE order_id = ? AND void = 0 ORDER BY ts, rowid", order.id);
    const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    const free = order.reward_line ? lines.find((l) => l.id === order.reward_line) : null;
    const reward = free ? free.price : 0;
    const base = subtotal - reward;
    const discount = order.discount_kind === "pct" ? Math.round(base * order.discount / 100) : Math.min(order.discount, base);
    const stamps = order.card_id ? lines.reduce((sum, l) => sum + (l.stamp ? l.qty : 0), 0) - (free ? 1 : 0) : 0;
    const paid = payments.reduce((sum, p) => sum + p.amount, 0);
    return {
      id: order.id, tableId: order.table_id, tableName: order.table_name, status: order.status, guests: order.guests, note: order.note,
      discountKind: order.discount_kind, discountValue: order.discount, openedAt: order.opened_at, openedBy: order.opened_by,
      closedAt: order.closed_at, closedBy: order.closed_by, day: order.day,
      cardId: order.card_id, reward, rewardLineId: free ? free.id : "", stamps, // stamps: kapanınca karta eklenecek
      lines, payments, subtotal, discount, total: base - discount, paid, due: base - discount - paid
    };
  }

  openOrder(id) {
    const order = this.one("SELECT * FROM orders WHERE id = ?", uuid(id));
    if (!order) throw err("not_found", 404);
    if (order.status !== "open") throw err("order_closed", 409);
    return order;
  }

  op_state() {
    return {
      day: this.today(),
      tables: this.all("SELECT id, name, area FROM tables WHERE active = 1 ORDER BY sort"),
      products: this.all("SELECT id, name, category, price, available, image, stamp FROM products WHERE active = 1 ORDER BY sort").map((p) => ({ ...p, available: !!p.available, stamp: !!p.stamp })),
      open: this.all("SELECT * FROM orders WHERE status = 'open' ORDER BY opened_at").map((o) => this.view(o))
    };
  }

  op_order({ id }) {
    const order = this.one("SELECT * FROM orders WHERE id = ?", uuid(id));
    if (!order) throw err("not_found", 404);
    return { order: this.view(order) };
  }

  /* ---- Sipariş ---- */
  insertOrder(id, table, guests, actor) {
    this.sql.exec("INSERT INTO orders (id, table_id, table_name, guests, day, opened_at, opened_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, table ? table.id : null, table ? table.name : "Hızlı satış", guests, this.today(), Date.now(), actor);
    return this.one("SELECT * FROM orders WHERE id = ?", id);
  }

  insertLines(orderId, lines, actor) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw err("invalid_lines");
    for (const line of lines) {
      const id = uuid(line.id);
      if (this.one("SELECT 1 FROM lines WHERE id = ?", id)) continue; // yinelenen istek
      const product = this.one("SELECT * FROM products WHERE id = ? AND active = 1", String(line.productId || ""));
      if (!product) throw err("product_missing", 409);
      if (!product.available) throw err("product_unavailable", 409);
      this.sql.exec("INSERT INTO lines (id, order_id, product_id, name, category, price, qty, note, created_at, created_by, stamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, orderId, product.id, product.name, product.category, product.price, int(line.qty, 1, 999, "invalid_qty"), text(line.note, 120), Date.now(), actor, product.stamp);
    }
  }

  op_add({ tableId, lines, guests }, actor) {
    // Aynı istek daha önce yazıldıysa (yanıt kaybolduysa) yeni adisyon açılmaz, eldeki döner.
    const first = Array.isArray(lines) && lines[0] ? this.one("SELECT order_id FROM lines WHERE id = ?", uuid(lines[0].id)) : null;
    if (first) return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", first.order_id)) };
    const table = this.one("SELECT * FROM tables WHERE id = ? AND active = 1", String(tableId || ""));
    if (!table) throw err("table_missing", 404);
    const order = this.one("SELECT * FROM orders WHERE table_id = ? AND status = 'open'", table.id)
      || this.insertOrder(crypto.randomUUID(), table, 1, actor);
    if (guests !== undefined) this.sql.exec("UPDATE orders SET guests = ? WHERE id = ?", int(guests, 1, 99, "invalid_guests"), order.id);
    this.insertLines(order.id, lines, actor);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)) };
  }

  /** Hızlı satış: masasız adisyon açılır ve aynı anda tamamı ödenir. */
  async run_quick(body, actor) {
    const cardId = body.cardId ? await this.findCard(uuid(body.cardId)) : "";
    const commit = () => this.quick({ ...body, cardId }, actor);
    // Yinelenen istekte satış zaten yazılmıştır: ikram yeniden ayrılmaz
    if (!cardId || !body.rewardLineId || this.one("SELECT 1 FROM orders WHERE id = ?", uuid(body.id))) return this.storage.transactionSync(commit);
    return this.claim(uuid(body.id), cardId, commit);
  }

  quick({ id, lines, method, expected, cardId, rewardLineId }, actor) {
    const orderId = uuid(id);
    const existing = this.one("SELECT * FROM orders WHERE id = ?", orderId);
    if (existing) return { order: this.view(existing) };
    if (!METHODS.includes(method)) throw err("invalid_method");
    const order = this.insertOrder(orderId, null, 1, actor);
    this.insertLines(order.id, lines, actor);
    if (cardId) this.sql.exec("UPDATE orders SET card_id = ? WHERE id = ?", cardId, order.id);
    const free = cardId && rewardLineId ? this.setReward(order.id, rewardLineId) : null;
    const { total } = this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id));
    if (total !== expected) throw err("price_changed", 409);
    if (total > 0) this.sql.exec("INSERT INTO payments (id, order_id, method, amount, ts, created_by) VALUES (?, ?, ?, ?, ?, ?)", crypto.randomUUID(), order.id, method, total, Date.now(), actor);
    this.close(order.id, "paid", actor);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)), audit: free ? `Hızlı satış: ${free.name} (${free.price / 100} ₺) ikram` : "" };
  }

  close(id, status, actor) {
    this.dirty(id, this.one("SELECT card_id FROM orders WHERE id = ?", id).card_id);
    this.sql.exec("UPDATE orders SET status = ?, closed_at = ?, closed_by = ?, day = ? WHERE id = ?", status, Date.now(), actor, this.today(), id);
  }

  /** Değişiklikten sonra: ödenen tutar toplamı aşamaz; boş kalan adisyon iptal, tamamı ödenmiş adisyon kapalı olur. */
  settle(id, actor) {
    const order = this.view(this.one("SELECT * FROM orders WHERE id = ?", id));
    if (order.due < 0) throw err("paid_exceeds_total", 409);
    if (!order.lines.length) this.close(id, "cancelled", actor);
    else if (order.due === 0 && order.paid > 0) this.close(id, "paid", actor);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", id)) };
  }

  /** from: ekranda görünen adet. Başka cihaz bu arada değiştirdiyse üzerine yazılmaz. */
  op_qty({ orderId, lineId, qty, from }, actor) {
    const order = this.openOrder(orderId);
    const line = this.one("SELECT * FROM lines WHERE id = ? AND order_id = ?", uuid(lineId), order.id);
    if (!line) throw err("not_found", 404);
    int(qty, 0, 999, "invalid_qty");
    if (line.qty !== from) throw err("order_changed", 409);
    this.sql.exec("UPDATE lines SET qty = ? WHERE id = ?", qty, line.id);
    if (!qty && order.reward_line === line.id) { // ikram edilen kahve silindi: damgalar karta döner
      this.sql.exec("UPDATE orders SET reward_line = '' WHERE id = ?", order.id);
      this.dirty(order.id, order.card_id);
    }
    return { ...this.settle(order.id, actor), audit: qty < line.qty ? `${order.table_name}: ${line.name} ${line.qty} → ${qty}` : "" };
  }

  op_note({ orderId, note, guests }) {
    const order = this.openOrder(orderId);
    this.sql.exec("UPDATE orders SET note = ?, guests = ? WHERE id = ?",
      note === undefined ? order.note : text(note, 200), guests === undefined ? order.guests : int(guests, 1, 99, "invalid_guests"), order.id);
    return { order: this.view(this.openOrder(order.id)) };
  }

  op_discount({ orderId, kind, value }, actor) {
    const order = this.openOrder(orderId);
    if (kind !== "pct" && kind !== "tl") throw err("invalid_discount");
    int(value, 0, kind === "pct" ? 100 : MAX_AMOUNT, "invalid_discount");
    this.sql.exec("UPDATE orders SET discount_kind = ?, discount = ? WHERE id = ?", kind, value, order.id);
    const result = this.settle(order.id, actor);
    // %100 indirim (ikram): ödenecek bir şey kalmaz, adisyon ödemesiz kapanır
    if (result.order.status === "open" && result.order.total === 0) this.close(order.id, "paid", actor);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)),
      audit: `${order.table_name}: ${kind === "pct" ? `%${value}` : `${value / 100} ₺`}` };
  }

  op_pay({ orderId, id, method, amount }, actor) {
    const paymentId = uuid(id);
    const done = this.one("SELECT order_id FROM payments WHERE id = ?", paymentId);
    if (done) return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", done.order_id)) };
    const order = this.openOrder(orderId);
    if (!METHODS.includes(method)) throw err("invalid_method");
    int(amount, 1, MAX_AMOUNT, "invalid_amount");
    if (amount > this.view(order).due) throw err("amount_exceeds_due", 409);
    this.sql.exec("INSERT INTO payments (id, order_id, method, amount, ts, created_by) VALUES (?, ?, ?, ?, ?, ?)", paymentId, order.id, method, amount, Date.now(), actor);
    return this.settle(order.id, actor);
  }

  /** Boş masaya taşır; dolu masayla birleştirir (satırlar, ödemeler ve indirim hedefe geçer). */
  op_move({ orderId, tableId }, actor) {
    const order = this.openOrder(orderId);
    const table = this.one("SELECT * FROM tables WHERE id = ? AND active = 1", String(tableId || ""));
    if (!table) throw err("table_missing", 404);
    if (table.id === order.table_id) throw err("same_table");
    const audit = `${order.table_name} → ${table.name}`;
    const target = this.one("SELECT * FROM orders WHERE table_id = ? AND status = 'open'", table.id);
    if (!target) {
      this.sql.exec("UPDATE orders SET table_id = ?, table_name = ? WHERE id = ?", table.id, table.name, order.id);
      return { order: this.view(this.openOrder(order.id)), audit };
    }
    if (order.card_id && target.card_id) throw err("merge_two_cards", 409);
    const discount = this.view(order).discount + this.view(target).discount;
    this.sql.exec("UPDATE lines SET order_id = ? WHERE order_id = ?", target.id, order.id);
    this.sql.exec("UPDATE payments SET order_id = ? WHERE order_id = ?", target.id, order.id);
    this.sql.exec("UPDATE orders SET discount_kind = 'tl', discount = ?, guests = min(99, guests + ?), note = ? WHERE id = ?",
      discount, order.guests, [target.note, order.note].filter(Boolean).join(" · ").slice(0, 200), target.id);
    this.close(order.id, "merged", actor);
    if (order.card_id) {
      this.sql.exec("UPDATE orders SET card_id = ?, reward_line = ? WHERE id = ?", order.card_id, order.reward_line, target.id);
      this.dirty(target.id, order.card_id);
    }
    return { order: this.view(this.openOrder(target.id)), audit: `${audit} (birleştirildi)` };
  }

  /* ---- Yönetim ---- */
  op_stock({ id, available }) {
    if (typeof available !== "boolean") throw err("invalid_available");
    this.sql.exec("UPDATE products SET available = ? WHERE id = ?", available ? 1 : 0, uuid(id));
    return {};
  }

  op_product({ id, name, category, price, remove, stamp }) {
    const old = id ? this.one("SELECT * FROM products WHERE id = ? AND active = 1", uuid(id)) : null;
    if (id && !old) throw err("not_found", 404);
    if (remove) {
      if (!old) throw err("not_found", 404);
      this.sql.exec("UPDATE products SET active = 0, image = '' WHERE id = ?", old.id);
      this.sql.exec("DELETE FROM images WHERE id = ?", old.image);
      return { audit: `${old.name}: silindi` };
    }
    const productId = old ? old.id : crypto.randomUUID();
    const next = { name: text(name, 80), category: text(category, 40), price: int(price, 0, MAX_AMOUNT, "invalid_price") };
    if (!next.name || !next.category) throw err("invalid_product");
    next.stamp = typeof stamp === "boolean" ? +stamp : old ? old.stamp : +isCoffee(next.name, next.category); // eski uygulama bu alanı göndermez
    if (old) this.sql.exec("UPDATE products SET name = ?, category = ?, price = ?, stamp = ? WHERE id = ?", next.name, next.category, next.price, next.stamp, old.id);
    else this.sql.exec("INSERT INTO products (id, name, category, price, stamp, sort) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM products))", productId, next.name, next.category, next.price, next.stamp);
    return { id: productId, audit: old && old.price !== next.price ? `${next.name}: ${old.price / 100} → ${next.price / 100} ₺` : `${next.name}: ${next.price / 100} ₺` };
  }

  /** Fotoğraf ekler, değiştirir ya da (data boşsa) kaldırır. data: base64 WebP */
  op_image({ id, data }) {
    const product = this.one("SELECT * FROM products WHERE id = ? AND active = 1", uuid(id));
    if (!product) throw err("not_found", 404);
    let image = "";
    if (data) {
      let bytes;
      try { bytes = Uint8Array.from(atob(String(data)), (c) => c.charCodeAt(0)); } catch { throw err("invalid_image"); }
      const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
      if (bytes.length > MAX_IMAGE || tag(0) !== "RIFF" || tag(8) !== "WEBP") throw err("invalid_image");
      image = crypto.randomUUID();
      this.sql.exec("INSERT INTO images (id, data) VALUES (?, ?)", image, bytes.buffer);
    }
    this.sql.exec("DELETE FROM images WHERE id = ?", product.image);
    this.sql.exec("UPDATE products SET image = ? WHERE id = ?", image, product.id);
    return { image };
  }

  op_table({ id, name, area, remove }) {
    const old = id ? this.one("SELECT * FROM tables WHERE id = ? AND active = 1", uuid(id)) : null;
    if (id && !old) throw err("not_found", 404);
    if (remove) {
      if (!old) throw err("not_found", 404);
      if (this.one("SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", old.id)) throw err("table_busy", 409);
      this.sql.exec("UPDATE tables SET active = 0 WHERE id = ?", old.id);
      return { audit: `${old.name}: silindi` };
    }
    const next = { name: text(name, 40), area: text(area, 40) };
    if (!next.name || !next.area) throw err("invalid_table");
    if (old) {
      this.sql.exec("UPDATE tables SET name = ?, area = ? WHERE id = ?", next.name, next.area, old.id);
      this.sql.exec("UPDATE orders SET table_name = ? WHERE table_id = ? AND status = 'open'", next.name, old.id);
    } else this.sql.exec("INSERT INTO tables (id, name, area, sort) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM tables))", crypto.randomUUID(), next.name, next.area);
    return { audit: next.name };
  }

  /** Yanlış kapatılan adisyon: masalıysa yeniden açılır, hızlı satışsa iptal edilir. Ödemeleri geçersiz olur. */
  op_undo({ id }, actor) {
    const order = this.one("SELECT * FROM orders WHERE id = ?", uuid(id));
    if (!order) throw err("not_found", 404);
    if (order.status !== "paid") throw err("order_changed", 409);
    const table = order.table_id && this.one("SELECT * FROM tables WHERE id = ? AND active = 1", order.table_id);
    if (order.table_id && !table) throw err("table_missing", 404);
    if (table && this.one("SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", table.id)) throw err("table_busy", 409);
    const { total } = this.view(order);
    this.sql.exec("UPDATE payments SET void = 1 WHERE order_id = ?", order.id);
    this.dirty(order.id, order.card_id);
    if (table) this.sql.exec("UPDATE orders SET status = 'open', closed_at = 0, closed_by = '' WHERE id = ?", order.id);
    else this.close(order.id, "cancelled", actor);
    return { audit: `${order.table_name}: ${total / 100} ₺ ${table ? "yeniden açıldı" : "iptal edildi"}` };
  }

  /** Kartlı müşteriler: kim ne sıklıkla geliyor. Ziyaret = satış yapılan gün. */
  op_customers() {
    const since = opsDayKey(new Date(Date.now() - 29 * 86400000), this.timeZone, RESET_HOUR);
    const rows = this.all(`SELECT o.card_id AS id, COUNT(DISTINCT o.day) AS visits, MIN(o.closed_at) AS first, MAX(o.closed_at) AS last, MAX(o.day) AS lastDay,
        SUM(o.reward_line <> '') AS rewards, COALESCE(SUM((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id AND p.void = 0)), 0) AS spent
      FROM orders o WHERE o.status = 'paid' AND o.card_id <> '' GROUP BY o.card_id ORDER BY last DESC`);
    const recent = rows.filter((r) => r.lastDay >= since);
    const orders = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(card_id <> ''), 0) AS cards FROM orders WHERE status = 'paid' AND day >= ?", since);
    const free = this.one("SELECT COUNT(*) AS n, COALESCE(SUM(l.price), 0) AS amount FROM orders o JOIN lines l ON l.id = o.reward_line WHERE o.status = 'paid' AND o.day >= ?", since);
    return { total: rows.length, active: recent.length, returning: recent.filter((r) => r.visits > 1).length,
      orders: orders.n, cardOrders: orders.cards, rewards: free.n, rewardAmount: free.amount, customers: rows.slice(0, 1000) };
  }

  /** Kapanan adisyonların raporu. Satış, adisyonun KAPANDIĞI güne yazılır. */
  op_report({ from, to }) {
    const a = DAY.test(from) ? from : this.today();
    const b = DAY.test(to) ? to : a;
    const range = "o.status = 'paid' AND o.day >= ? AND o.day <= ?";
    const orders = this.all(`SELECT o.* FROM orders o WHERE ${range} ORDER BY o.closed_at DESC`, a, b).map((o) => this.view(o));
    const sum = (key) => orders.reduce((n, o) => n + o[key], 0);
    const hour = new Intl.DateTimeFormat("en-GB", { timeZone: this.timeZone, hour: "2-digit", hourCycle: "h23" });
    const hours = {}; const days = {};
    for (const o of orders) {
      const h = Number(hour.format(new Date(o.closedAt)));
      hours[h] = (hours[h] || 0) + o.total;
      days[o.day] = (days[o.day] || 0) + o.total;
    }
    const open = this.all("SELECT * FROM orders WHERE status = 'open'").map((o) => this.view(o));
    return {
      from: a, to: b, count: orders.length, guests: sum("guests"), subtotal: sum("subtotal"), discount: sum("discount"), reward: sum("reward"), total: sum("total"),
      methods: this.all(`SELECT p.method, SUM(p.amount) AS amount, COUNT(*) AS n FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.void = 0 AND ${range} GROUP BY p.method ORDER BY amount DESC`, a, b),
      products: this.all(`SELECT l.name, l.category, SUM(l.qty) AS qty, SUM(l.qty * l.price) AS amount FROM lines l JOIN orders o ON o.id = l.order_id WHERE l.qty > 0 AND ${range} GROUP BY l.product_id ORDER BY qty DESC, amount DESC`, a, b),
      hours, days, openCount: open.length, openDue: open.reduce((n, o) => n + o.due, 0),
      orders: orders.slice(0, 300).map(({ id, tableName, total, discount, closedAt, closedBy, payments, lines }) => ({ id, tableName, total, discount, closedAt, closedBy, methods: [...new Set(payments.map((p) => p.method))], items: lines.map((l) => `${l.qty}× ${l.name}`).join(", ") }))
    };
  }
}
