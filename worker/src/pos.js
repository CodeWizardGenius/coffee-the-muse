/* =========================================================
   Coffee The Muse — Kasa (masa, adisyon, ödeme, rapor)
   - PosDO: tek örnek ("main"), senkron SQLite; tutarlar KURUŞ cinsinden tam sayıdır
   - /admin/pos/:işlem uçlarını admin.js oturum kontrolünden sonra buraya aktarır
   - Muse Kart: damga ve ikramın doğrusu ADİSYONDUR. Değişen her adisyon card_sync'e yazılır, karta (CardDO) mutlak
     değerle gönderilir; gönderilemezse alarm yeniden dener. Böylece damga ne kaybolur ne iki kez yazılır.
   - İstemci her satır ve ödeme için kimlik (UUID) üretir: bağlantı kopup istek yinelenirse ikinci kez yazılmaz
   - Her değişiklik pos-log.js'e kaydedilir (kim, hangi masa, hangi ürün, eski/yeni değer), sonra pos-live.js ile açık
     ekranlara duyurulur. Durumu değiştiren yeni bir işlem yazarken tx() içinde this.log.write çağırın.
   ========================================================= */
import { addDays, opsDayKey } from "./crypto.js";
import { BACKUP_OPS, posBackup } from "./pos-backup.js";
import { PosLive } from "./pos-live.js";
import { CART_TYPES, PosLog, QUICK } from "./pos-log.js";
import { SEED_PRODUCTS, SEED_TABLES } from "./pos-seed.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IMAGE = 200 * 1024; // istemci 400 piksellik kare WebP gönderir
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = { cash: "Nakit", card: "Kart", other: "Diğer" };
const MAX_AMOUNT = 100000000; // 1.000.000 TL
const RESET_HOUR = 4; // gece yarısından sonraki satış önceki güne yazılır

/** İşlem → yalnızca yönetici mi? Burada olmayan işlem dışarıdan çağrılamaz. */
export const POS_OPS = {
  state: false, order: false, add: false, quick: false, qty: false, note: false, discount: false, pay: false, move: false, stock: false,
  card_find: false, card: false, reward: false, log: false, customers: true, gift: false, kitchen: false, ticket: false, kitchen_cats: true,
  report: true, undo: true, product: true, table: true, image: true, events: true, count: true
};
/** Mutfak fişinin aşamaları; "done" ekrandan kalkmıştır */
const STAGES = { new: "Gelen", cooking: "Hazırlanıyor", ready: "Hazır", done: "Teslim edildi" };
/** Hazır yemek teslim edildi denmese de bu süre sonra ekrandan kalkar */
const READY_MS = 30 * 60 * 1000;
/** Mutfağa düşmeyen kategoriler. Kapalılar saklanır: sonradan eklenen kategori mutfağa düşer, sipariş gözden kaçmaz. */
const KITCHEN_OFF = ["Kahveler", "Sıcak İçecekler", "Soğuk Kahveler", "Soğuk İçecekler", "Kokteyller"];

const RETRY_MS = 5 * 60 * 1000;
/** Damga kazandıran ürün varsayılanı: kahveler; ekstra shot/şurup değil. Sonradan Kasa Ürünleri'nden değişir. */
const isCoffee = (name, category) => /^(Soğuk )?Kahveler$/.test(category) && !/^Ekstra /.test(name);

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const int = (value, min, max, code) => {
  if (!Number.isInteger(value) || value < min || value > max) throw err(code);
  return value;
};
const tl = (kurus) => `${(kurus / 100).toLocaleString("tr-TR")} ₺`;
const addLoss = (all, { uid, name, kind, reason, n, amount }) => {
  const sum = all[JSON.stringify([uid, kind, reason])] ||= { uid, name, kind, reason, n: 0, amount: 0 };
  sum.name = name; sum.n += n; sum.amount += amount;
};
/** Seçilen ürünlerin indirim düşülmüş payı. Ödenmemiş ürünlerin hepsi seçildiyse kalanın tamamıdır, kuruş artmaz.
    Aynı hesap uygulamada da vardır: admin/src/lib/pos.ts > shareOf */
const shareOf = (order, items) => {
  const count = (list, key) => list.reduce((sum, x) => sum + x[key], 0);
  if (count(items, "qty") === count(order.lines, "left")) return order.due;
  const gross = items.reduce((sum, i) => sum + i.qty * order.lines.find((l) => l.id === i.lineId).price, 0);
  return Math.min(order.due, Math.round(gross * order.total / (order.total + order.discount)));
};
const cardNo = (id) => id.slice(0, 8).toUpperCase();
const discountText = (kind, value) => (!value ? "yok" : kind === "pct" ? `%${value}` : tl(value));
/** Silme ve indirimin nedeni. 0.1.31 ve öncesi bu alanı hiç göndermez: kasa durmasın diye kabul edilir, raporda "neden yazılmadı" görünür. */
const reasonOf = (value) => {
  if (value === undefined) return "";
  const reason = text(value, 60);
  if (!reason) throw err("reason_required");
  return reason;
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
    this.hour = new Intl.DateTimeFormat("en-GB", { timeZone: this.timeZone, hour: "2-digit", hourCycle: "h23" });
    this.log = new PosLog(this.sql);
    this.live = new PosLive(ctx);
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
      CREATE TABLE IF NOT EXISTS day_sums (day TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS removals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, ts INTEGER NOT NULL, order_id TEXT NOT NULL,
        user_id TEXT NOT NULL, user_name TEXT NOT NULL, product TEXT NOT NULL, qty INTEGER NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS removals_day ON removals (day);
      CREATE TABLE IF NOT EXISTS counts (
        day TEXT PRIMARY KEY, opening INTEGER NOT NULL, cash INTEGER, card INTEGER, z INTEGER, note TEXT NOT NULL,
        sys_cash INTEGER NOT NULL, sys_card INTEGER NOT NULL, sys_total INTEGER NOT NULL, ts INTEGER NOT NULL, user_id TEXT NOT NULL, user_name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tickets (
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL, table_name TEXT NOT NULL, moved TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, created_by TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL, started_at INTEGER NOT NULL DEFAULT 0, ready_at INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS tickets_day ON tickets (day, status);
      CREATE INDEX IF NOT EXISTS tickets_order ON tickets (order_id);
      CREATE TABLE IF NOT EXISTS ticket_items (
        ticket_id TEXT NOT NULL, line_id TEXT NOT NULL, name TEXT NOT NULL, qty INTEGER NOT NULL, cut INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL,
        PRIMARY KEY (ticket_id, line_id));
      CREATE INDEX IF NOT EXISTS ticket_items_line ON ticket_items (line_id);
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
    // 0.1.33: indirimi kim, neden yaptı
    if (!this.all("PRAGMA table_info(orders)").some((c) => c.name === "discount_reason")) {
      this.storage.transactionSync(() => {
        for (const column of ["discount_reason", "discount_uid", "discount_by"]) this.sql.exec(`ALTER TABLE orders ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
      });
    }
    // 0.1.33: tek ürünün ikramı ve ürün seçerek ödeme
    if (!this.all("PRAGMA table_info(lines)").some((c) => c.name === "free")) {
      this.storage.transactionSync(() => {
        this.sql.exec("ALTER TABLE lines ADD COLUMN free INTEGER NOT NULL DEFAULT 0");
        for (const column of ["free_reason", "free_uid", "free_by"]) this.sql.exec(`ALTER TABLE lines ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
        this.sql.exec("ALTER TABLE payments ADD COLUMN items TEXT NOT NULL DEFAULT ''"); // [{ lineId, qty }]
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
    if (op === "live") return this.live.accept(request, this.log.rev());
    if (request.method === "GET" && op === "menu") return json({ ok: true, products: this.siteMenu() });
    if (BACKUP_OPS.includes(op)) return posBackup(this, op, request); // POS_OPS'ta yok: dışarıdan çağrılamaz
    if (request.method === "GET") { // fotoğraf: adresi tahmin edilemez, içeriği değişmez
      const row = op.startsWith("image/") && this.one("SELECT data FROM images WHERE id = ?", op.slice(6));
      return row ? new Response(row.data) : json({ ok: false, error: "not_found" }, 404);
    }
    if (op === "drop") { this.live.drop((await request.json()).uid); return json({ ok: true }); }
    if (!Object.hasOwn(POS_OPS, op)) return json({ ok: false, error: "not_found" }, 404);
    try {
      const { body, actor, by } = await request.json();
      const who = { id: "", account: "", device: "", ...by, name: actor };
      const result = typeof this[`run_${op}`] === "function"
        ? await this[`run_${op}`](body || {}, who)
        : this.tx(() => this[`op_${op}`](body || {}, who));
      return json({ ok: true, ...result });
    } catch (error) {
      if (error && error.code && error.status) return json({ ok: false, error: error.code }, error.status);
      console.error("pos-do", error);
      return json({ ok: false, error: "internal_error" }, 500);
    } finally { this.kick(); }
  }

  /** Değişiklik ve kaydı birlikte yazılır, ardından açık ekranlara gönderilir. İşlemler touch() ile neyin değiştiğini söyler. */
  tx(fn) {
    const changed = this.changed = { orders: new Set(), tickets: new Set(), lists: false };
    const result = this.storage.transactionSync(fn);
    if (changed.lists) this.menuCache = null;
    if (!changed.lists && !changed.orders.size && !changed.tickets.size) return result;
    const rev = this.log.rev();
    if (changed.lists) this.live.send({ t: "reload", rev }, "kitchen");
    else if (changed.tickets.size) this.live.send({ t: "kitchen", rev, tickets: [...changed.tickets].map((id) => this.ticket(id)) }, "kitchen");
    if (changed.lists || changed.orders.size) this.live.send(changed.lists ? { t: "reload", rev } : { t: "orders", rev, orders: [...changed.orders].map((id) =>
      result.order?.id === id ? result.order : this.view(this.one("SELECT * FROM orders WHERE id = ?", id))) });
    return { ...result, rev };
  }
  touch(orderId) { this.changed.orders.add(orderId); }

  /** Sitedeki menü için ürünlerin fiyatı ve durumu. Liste değişene kadar bellekten verilir: site ziyaretleri veritabanını okumaz. */
  siteMenu() {
    return this.menuCache ??= Object.fromEntries(this.all("SELECT id, price, available FROM products WHERE active = 1")
      .map((p) => [p.id, { price: p.price, available: !!p.available }]));
  }

  webSocketMessage() { /* ekranlar yalnızca dinler */ }
  webSocketClose() { /* bağlantı listesini çalışma ortamı tutar */ }
  webSocketError() { /* ekran kendisi yeniden bağlanır */ }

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
      return this.tx(commit);
    });
  }

  setReward(order, lineId, who) {
    const line = this.one("SELECT * FROM lines WHERE id = ? AND order_id = ? AND qty > free AND stamp = 1", uuid(lineId), order.id);
    if (!line) throw err("reward_line_missing", 409);
    this.sql.exec("UPDATE orders SET reward_line = ? WHERE id = ?", line.id, order.id);
    this.log.write(who, "reward", { order, productId: line.product_id, product: line.name, to: tl(line.price) });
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
  async run_card({ orderId, cardId }, who) {
    const next = cardId ? await this.findCard(uuid(cardId)) : "";
    return this.serial(() => this.tx(() => {
      const order = this.openOrder(orderId);
      if (order.card_id !== next) {
        this.log.write(who, "card", { order, from: order.card_id && cardNo(order.card_id), to: next && cardNo(next) });
        this.touch(order.id);
        this.dirty(order.id, order.card_id);
        this.sql.exec("UPDATE orders SET card_id = ?, reward_line = '' WHERE id = ?", next, order.id);
      }
      return { order: this.view(this.openOrder(order.id)) };
    }));
  }

  /** 10. kahve ikramı: lineId'deki kahvenin bir adedi ücretsiz olur; lineId boşsa ikram geri alınır */
  async run_reward({ orderId, lineId }, who) {
    const order = this.openOrder(orderId);
    if (!lineId) {
      return this.serial(() => this.tx(() => {
        const now = this.openOrder(order.id);
        const line = now.reward_line && this.one("SELECT * FROM lines WHERE id = ?", now.reward_line);
        if (line) this.log.write(who, "reward_undo", { order: now, productId: line.product_id, product: line.name, from: tl(line.price) });
        this.sql.exec("UPDATE orders SET reward_line = '' WHERE id = ?", now.id);
        this.touch(now.id);
        this.dirty(now.id, now.card_id);
        return { order: this.view(this.openOrder(now.id)) };
      }));
    }
    if (!order.card_id) throw err("card_missing", 409);
    return this.claim(order.id, order.card_id, () => {
      const now = this.openOrder(order.id);
      if (now.card_id !== order.card_id) throw err("order_changed", 409);
      this.setReward(now, lineId, who);
      return this.settle(now.id, who);
    });
  }

  today() { return opsDayKey(new Date(), this.timeZone, RESET_HOUR); }

  /* ---- Okuma ---- */
  view(order) {
    const lines = this.all("SELECT id, product_id AS productId, name, category, price, qty, note, stamp, free, free_reason AS freeReason, free_uid AS freeUid, free_by AS freeBy, created_at AS createdAt, created_by AS createdBy FROM lines WHERE order_id = ? AND qty > 0 ORDER BY created_at, rowid", order.id);
    const payments = this.all("SELECT id, method, amount, ts, created_by AS createdBy, items FROM payments WHERE order_id = ? AND void = 0 ORDER BY ts, rowid", order.id);
    const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
    const won = order.reward_line ? lines.find((l) => l.id === order.reward_line) : null;
    const reward = won ? won.price : 0;
    const gift = lines.reduce((sum, l) => sum + l.price * l.free, 0);
    const base = subtotal - reward - gift;
    // left: henüz tek tek ödenmemiş adet (ürün seçerek ödeme bunlardan seçer)
    const settled = {};
    for (const p of payments) for (const i of p.items ? JSON.parse(p.items) : []) settled[i.lineId] = (settled[i.lineId] || 0) + i.qty;
    for (const l of lines) l.left = Math.max(0, l.qty - l.free - (l === won ? 1 : 0) - (settled[l.id] || 0));
    for (const p of payments) delete p.items;
    const discount = order.discount_kind === "pct" ? Math.round(base * order.discount / 100) : Math.min(order.discount, base);
    const stamps = order.card_id ? lines.reduce((sum, l) => sum + (l.stamp ? l.qty - l.free : 0), 0) - (won ? 1 : 0) : 0; // ikram edilen kahve damga kazandırmaz
    const paid = payments.reduce((sum, p) => sum + p.amount, 0);
    return {
      id: order.id, tableId: order.table_id, tableName: order.table_name, status: order.status, guests: order.guests, note: order.note,
      discountKind: order.discount_kind, discountValue: order.discount, discountReason: order.discount_reason, openedAt: order.opened_at, openedBy: order.opened_by,
      closedAt: order.closed_at, closedBy: order.closed_by, day: order.day,
      cardId: order.card_id, reward, rewardLineId: won ? won.id : "", stamps, // stamps: kapanınca karta eklenecek
      gift, readyAt: order.status === "open" ? this.readyAt(order.id) : 0, lines, payments, subtotal, discount, total: base - discount, paid, due: base - discount - paid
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
      rev: this.log.rev(),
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
  insertOrder(id, table, who) {
    this.sql.exec("INSERT INTO orders (id, table_id, table_name, day, opened_at, opened_by) VALUES (?, ?, ?, ?, ?, ?)",
      id, table ? table.id : null, table ? table.name : QUICK, this.today(), Date.now(), who.name);
    const order = this.one("SELECT * FROM orders WHERE id = ?", id);
    if (table) this.log.write(who, "open", { order });
    return order;
  }

  insertLines(order, lines, who) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw err("invalid_lines");
    const fresh = [];
    for (const line of lines) {
      const id = uuid(line.id);
      if (this.one("SELECT 1 FROM lines WHERE id = ?", id)) continue; // yinelenen istek
      const product = this.one("SELECT * FROM products WHERE id = ? AND active = 1", String(line.productId || ""));
      if (!product) throw err("product_missing", 409);
      if (!product.available) throw err("product_unavailable", 409);
      const qty = int(line.qty, 1, 999, "invalid_qty"), note = text(line.note, 120);
      this.sql.exec("INSERT INTO lines (id, order_id, product_id, name, category, price, qty, note, created_at, created_by, stamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, order.id, product.id, product.name, product.category, product.price, qty, note, Date.now(), who.name, product.stamp);
      this.log.write(who, "add", { order, productId: product.id, product: product.name, from: 0, to: qty, note });
      fresh.push({ id, name: product.name, category: product.category, qty, note });
    }
    this.cook(order, fresh, who);
  }

  op_add({ tableId, lines, guests }, who) {
    // Aynı istek daha önce yazıldıysa (yanıt kaybolduysa) yeni adisyon açılmaz, eldeki döner.
    const first = Array.isArray(lines) && lines[0] ? this.one("SELECT order_id FROM lines WHERE id = ?", uuid(lines[0].id)) : null;
    if (first) return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", first.order_id)) };
    const table = this.one("SELECT * FROM tables WHERE id = ? AND active = 1", String(tableId || ""));
    if (!table) throw err("table_missing", 404);
    const order = this.one("SELECT * FROM orders WHERE table_id = ? AND status = 'open'", table.id)
      || this.insertOrder(crypto.randomUUID(), table, who);
    this.touch(order.id);
    if (guests !== undefined) this.setGuests(order, guests, who);
    this.insertLines(order, lines, who);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)) };
  }

  /** Kaydedilmemiş sepetteki hareketler. Ürün o arada silindiyse kayıt atlanır; kuyruk hiçbir satırda takılmaz. */
  op_log({ items }, who) {
    if (!Array.isArray(items) || items.length > 200) throw err("invalid_items");
    const qty = (n) => Number.isInteger(n) && n >= 0 && n <= 999;
    for (const { id, type, productId, tableId, from, to, ago, note } of items) {
      const product = this.one("SELECT id, name FROM products WHERE id = ?", String(productId || ""));
      const table = tableId ? this.one("SELECT id, name FROM tables WHERE id = ?", String(tableId)) : { id: "", name: QUICK };
      if (!UUID.test(id) || !CART_TYPES.includes(type) || !product || !table || !qty(from) || !qty(to)) continue;
      // Bilgisayarın saati yanlış olabilir: zaman, "kaç ms önce" bilgisinden hesaplanır
      this.log.write(who, type, { tableId: table.id, tableName: table.name, productId: product.id, product: product.name, from, to, note: text(note, 60),
        ts: Date.now() - Math.min(Math.max(Number(ago) || 0, 0), 7 * 86400000), ref: id });
    }
    return {};
  }

  op_events(filter) { return this.log.list(filter); }

  /** Hızlı satış: masasız adisyon açılır ve aynı anda tamamı ödenir. */
  async run_quick(body, who) {
    const cardId = body.cardId ? await this.findCard(uuid(body.cardId)) : "";
    const commit = () => this.quick({ ...body, cardId }, who);
    // Yinelenen istekte satış zaten yazılmıştır: ikram yeniden ayrılmaz
    if (!cardId || !body.rewardLineId || this.one("SELECT 1 FROM orders WHERE id = ?", uuid(body.id))) return this.tx(commit);
    return this.claim(uuid(body.id), cardId, commit);
  }

  quick({ id, lines, method, expected, cardId, rewardLineId }, who) {
    const orderId = uuid(id);
    const existing = this.one("SELECT * FROM orders WHERE id = ?", orderId);
    if (existing) return { order: this.view(existing) };
    if (!Object.hasOwn(METHODS, method)) throw err("invalid_method");
    const order = this.insertOrder(orderId, null, who);
    this.insertLines(order, lines, who);
    if (cardId) {
      this.sql.exec("UPDATE orders SET card_id = ? WHERE id = ?", cardId, order.id);
      this.log.write(who, "card", { order, to: cardNo(cardId) });
      if (rewardLineId) this.setReward(order, rewardLineId, who);
    }
    const { total } = this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id));
    if (total !== expected) throw err("price_changed", 409);
    if (total > 0) this.takePayment(order, crypto.randomUUID(), method, total, who);
    this.close(order.id, "paid", who);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)) };
  }

  takePayment(order, id, method, amount, who, items = [], names = "") {
    this.sql.exec("INSERT INTO payments (id, order_id, method, amount, ts, created_by, items) VALUES (?, ?, ?, ?, ?, ?, ?)", id, order.id, method, amount, Date.now(), who.name, items.length ? JSON.stringify(items) : "");
    this.log.write(who, "pay", { order, to: tl(amount), note: [METHODS[method], names].filter(Boolean).join(" · ") });
  }

  close(id, status, who) {
    const order = this.one("SELECT * FROM orders WHERE id = ?", id);
    this.dirty(id, order.card_id);
    this.touch(id);
    this.sql.exec("UPDATE orders SET status = ?, closed_at = ?, closed_by = ?, day = ? WHERE id = ?", status, Date.now(), who.name, this.today(), id);
    if (status === "paid") this.log.write(who, "close", { order, to: tl(this.view(order).total) });
    if (status === "cancelled") this.log.write(who, "cancel", { order });
  }

  /** Değişiklikten sonra: ödenen tutar toplamı aşamaz; boş kalan adisyon iptal, tamamı ödenmiş adisyon kapalı olur. */
  settle(id, who) {
    this.touch(id);
    const order = this.view(this.one("SELECT * FROM orders WHERE id = ?", id));
    if (order.due < 0) throw err("paid_exceeds_total", 409);
    if (!order.lines.length) this.close(id, "cancelled", who);
    else if (order.due === 0 && order.paid > 0) this.close(id, "paid", who);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", id)) };
  }

  /** from: ekranda görünen adet. Başka cihaz bu arada değiştirdiyse üzerine yazılmaz. */
  op_qty({ orderId, lineId, qty, from, reason }, who) {
    const order = this.openOrder(orderId);
    const line = this.one("SELECT * FROM lines WHERE id = ? AND order_id = ?", uuid(lineId), order.id);
    if (!line) throw err("not_found", 404);
    int(qty, 0, 999, "invalid_qty");
    if (line.qty !== from) throw err("order_changed", 409);
    if (qty === line.qty) return { order: this.view(order) };
    const less = line.qty - qty, why = less > 0 ? reasonOf(reason) : "";
    // Kalan adet ikramı karşılamıyorsa ikram da azalır; Muse Kart'ın kahvesi ayrıdır
    const free = Math.min(line.free, Math.max(0, qty - (order.reward_line === line.id ? 1 : 0)));
    this.sql.exec("UPDATE lines SET qty = ?, free = ? WHERE id = ?", qty, free, line.id);
    if (less > 0) this.cut(line.id, less);
    else this.cook(order, [{ id: line.id, name: line.name, category: line.category, qty: -less, note: line.note }], who);
    if (less > 0) this.sql.exec("INSERT INTO removals (day, ts, order_id, user_id, user_name, product, qty, amount, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      this.today(), Date.now(), order.id, who.id, who.name, line.name, less, less * line.price, why);
    this.log.write(who, qty ? "qty" : "remove", { order, productId: line.product_id, product: line.name, from: line.qty, to: qty, note: [line.note, why && `Neden: ${why}`].filter(Boolean).join(" · ") });
    if (!qty && order.reward_line === line.id) { // ikram edilen kahve silindi: damgalar karta döner
      this.sql.exec("UPDATE orders SET reward_line = '' WHERE id = ?", order.id);
      this.dirty(order.id, order.card_id);
    }
    return this.settle(order.id, who);
  }

  /** Satırdaki free adet ikram olur; 0 ikramı geri alır. from: ekranda görünen ikram adedi */
  op_gift({ orderId, lineId, free, from, reason }, who) {
    const order = this.openOrder(orderId);
    const line = this.one("SELECT * FROM lines WHERE id = ? AND order_id = ?", uuid(lineId), order.id);
    if (!line) throw err("not_found", 404);
    int(free, 0, 999, "invalid_qty");
    const why = free ? reasonOf(reason ?? "") : "";
    if (line.free !== from || free > line.qty - (order.reward_line === line.id ? 1 : 0)) throw err("order_changed", 409);
    if (free === line.free && why === line.free_reason) return { order: this.view(order) };
    this.sql.exec("UPDATE lines SET free = ?, free_reason = ?, free_uid = ?, free_by = ? WHERE id = ?", free, why, free ? who.id : "", free ? who.name : "", line.id);
    this.log.write(who, free ? "gift" : "gift_undo", { order, productId: line.product_id, product: line.name, from: line.free ? `${line.free} adet` : "", to: free ? `${free} adet` : "", note: why && `Neden: ${why}` });
    return this.settle(order.id, who);
  }

  setGuests(order, guests, who) {
    int(guests, 1, 99, "invalid_guests");
    if (guests === order.guests) return;
    this.sql.exec("UPDATE orders SET guests = ? WHERE id = ?", guests, order.id);
    this.log.write(who, "guests", { order, from: order.guests, to: guests });
    this.touch(order.id);
  }

  op_note({ orderId, note, guests }, who) {
    const order = this.openOrder(orderId);
    if (guests !== undefined) this.setGuests(order, guests, who);
    const next = note === undefined ? order.note : text(note, 200);
    if (next !== order.note) {
      this.sql.exec("UPDATE orders SET note = ? WHERE id = ?", next, order.id);
      this.log.write(who, "note", { order, from: order.note, to: next });
      this.touch(order.id);
    }
    return { order: this.view(this.openOrder(order.id)) };
  }

  op_discount({ orderId, kind, value, reason }, who) {
    const order = this.openOrder(orderId);
    if (kind !== "pct" && kind !== "tl") throw err("invalid_discount");
    int(value, 0, kind === "pct" ? 100 : MAX_AMOUNT, "invalid_discount");
    // Zaten ücretsiz olan adisyon (Muse Kart ya da ürün ikramı) yalnızca kapanır, yeni bir indirim yazılmaz
    if (this.view(order).total || !value || reason !== undefined) {
      const why = value ? reasonOf(reason) : "";
      this.sql.exec("UPDATE orders SET discount_kind = ?, discount = ?, discount_reason = ?, discount_uid = ?, discount_by = ? WHERE id = ?",
        kind, value, why, value ? who.id : "", value ? who.name : "", order.id);
      const before = discountText(order.discount_kind, order.discount), after = discountText(kind, value);
      if (before !== after || why !== order.discount_reason) this.log.write(who, "discount", { order, from: before, to: after, note: why && `Neden: ${why}` });
    }
    const result = this.settle(order.id, who);
    // %100 indirim (ikram): ödenecek bir şey kalmaz, adisyon ödemesiz kapanır
    if (result.order.status === "open" && result.order.total === 0) this.close(order.id, "paid", who);
    return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", order.id)) };
  }

  /** items: ürün seçerek ödendiyse hangi satırdan kaç adet. Tutarı sunucu da hesaplar; adisyon bu arada değiştiyse tutmaz. */
  op_pay({ orderId, id, method, amount, items }, who) {
    const paymentId = uuid(id);
    const done = this.one("SELECT order_id FROM payments WHERE id = ?", paymentId);
    if (done) return { order: this.view(this.one("SELECT * FROM orders WHERE id = ?", done.order_id)) };
    const order = this.openOrder(orderId);
    if (!Object.hasOwn(METHODS, method)) throw err("invalid_method");
    int(amount, 1, MAX_AMOUNT, "invalid_amount");
    const now = this.view(order), picked = [], names = [];
    if (amount > now.due) throw err("amount_exceeds_due", 409);
    if (items !== undefined) {
      if (!Array.isArray(items) || !items.length || items.length > 200) throw err("invalid_items");
      for (const { lineId, qty } of items) {
        const line = now.lines.find((l) => l.id === lineId);
        int(qty, 1, 999, "invalid_items");
        if (!line || qty > line.left || picked.some((i) => i.lineId === lineId)) throw err("order_changed", 409);
        picked.push({ lineId, qty }); names.push(`${qty}× ${line.name}`);
      }
      if (amount !== shareOf(now, picked)) throw err("order_changed", 409);
    }
    this.takePayment(order, paymentId, method, amount, who, picked, names.join(", "));
    return this.settle(order.id, who);
  }

  /** Boş masaya taşır; dolu masayla birleştirir (satırlar, ödemeler ve indirim hedefe geçer). */
  op_move({ orderId, tableId }, who) {
    const order = this.openOrder(orderId);
    const table = this.one("SELECT * FROM tables WHERE id = ? AND active = 1", String(tableId || ""));
    if (!table) throw err("table_missing", 404);
    if (table.id === order.table_id) throw err("same_table");
    const target = this.one("SELECT * FROM orders WHERE table_id = ? AND status = 'open'", table.id);
    this.log.write(who, "move", { order, tableTo: table.id, from: order.table_name, to: table.name, note: target ? "Dolu masayla birleştirildi" : "" });
    this.touch(order.id);
    // Mutfaktaki yemek yeni masaya gider; ilk yazılan masa kartta kalır
    for (const t of this.all("SELECT id, table_name, moved FROM tickets WHERE order_id = ? AND status <> 'done'", order.id)) {
      const first = t.moved || t.table_name;
      this.sql.exec("UPDATE tickets SET table_name = ?, moved = ? WHERE id = ?", table.name, first === table.name ? "" : first, t.id);
      this.changed.tickets.add(t.id);
    }
    if (!target) {
      this.sql.exec("UPDATE orders SET table_id = ?, table_name = ? WHERE id = ?", table.id, table.name, order.id);
      return { order: this.view(this.openOrder(order.id)) };
    }
    this.touch(target.id);
    if (order.card_id && target.card_id) throw err("merge_two_cards", 409);
    const discount = this.view(order).discount + this.view(target).discount;
    this.sql.exec("UPDATE lines SET order_id = ? WHERE order_id = ?", target.id, order.id);
    this.sql.exec("UPDATE payments SET order_id = ? WHERE order_id = ?", target.id, order.id);
    this.sql.exec("UPDATE tickets SET order_id = ? WHERE order_id = ?", target.id, order.id);
    this.sql.exec("UPDATE orders SET discount_kind = 'tl', discount = ?, guests = min(99, guests + ?), note = ? WHERE id = ?",
      discount, order.guests, [target.note, order.note].filter(Boolean).join(" · ").slice(0, 200), target.id);
    // Birleşen indirim tek kişiye yazılır: hedef masada indirim yoksa taşınan masanınkine
    if (!target.discount && order.discount) this.sql.exec("UPDATE orders SET discount_reason = ?, discount_uid = ?, discount_by = ? WHERE id = ?",
      order.discount_reason, order.discount_uid, order.discount_by, target.id);
    this.close(order.id, "merged", who);
    if (order.card_id) {
      this.sql.exec("UPDATE orders SET card_id = ?, reward_line = ? WHERE id = ?", order.card_id, order.reward_line, target.id);
      this.dirty(target.id, order.card_id);
    }
    return { order: this.view(this.openOrder(target.id)) };
  }

  /* ---- Mutfak ---- */
  kitchenOff() { const row = this.one("SELECT value FROM kv WHERE key = 'kitchen_off'"); return row ? JSON.parse(row.value) : KITCHEN_OFF; }

  /** Birlikte kaydedilen ürünler mutfağa tek fiş olarak düşer; kapalı kategoriler atlanır. */
  cook(order, lines, who) {
    const off = this.kitchenOff(), items = lines.filter((l) => !off.includes(l.category));
    if (!items.length) return;
    const id = crypto.randomUUID(), day = this.today();
    if (this.swept !== day) { // günde bir kez: eski fişlere bir daha bakılmaz
      this.swept = day;
      const old = addDays(day, -7);
      this.sql.exec("DELETE FROM ticket_items WHERE ticket_id IN (SELECT id FROM tickets WHERE day < ?)", old);
      this.sql.exec("DELETE FROM tickets WHERE day < ?", old);
    }
    this.sql.exec("INSERT INTO tickets (id, order_id, table_name, day, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, order.id, order.table_name, day, who.name, Date.now());
    for (const l of items) this.sql.exec("INSERT INTO ticket_items (ticket_id, line_id, name, qty, note) VALUES (?, ?, ?, ?, ?)", id, l.id, l.name, l.qty, l.note);
    this.changed.tickets.add(id);
  }

  /** Silinen ürün mutfakta üstü çizili kalır; en son gelen fişten başlanır. */
  cut(lineId, count) {
    for (const i of this.all("SELECT i.ticket_id, i.qty, i.cut FROM ticket_items i JOIN tickets t ON t.id = i.ticket_id WHERE i.line_id = ? AND t.status <> 'done' ORDER BY t.created_at DESC", lineId)) {
      const n = Math.min(count, i.qty - i.cut);
      if (n <= 0) continue;
      count -= n;
      this.sql.exec("UPDATE ticket_items SET cut = cut + ? WHERE ticket_id = ? AND line_id = ?", n, i.ticket_id, lineId);
      this.changed.tickets.add(i.ticket_id);
    }
  }

  ticket(id) {
    const t = this.one("SELECT id, table_name AS tableName, moved, created_by AS createdBy, status, created_at AS createdAt, started_at AS startedAt, ready_at AS readyAt FROM tickets WHERE id = ?", id);
    return { ...t, items: this.all("SELECT line_id AS lineId, name, qty, cut, note FROM ticket_items WHERE ticket_id = ? ORDER BY rowid", id) };
  }

  /** Masanın teslim bekleyen yemeği en son ne zaman hazır oldu; yoksa 0 */
  readyAt(orderId) { return this.one("SELECT COALESCE(MAX(ready_at), 0) AS at FROM tickets WHERE order_id = ? AND status = 'ready' AND ready_at > ?", orderId, Date.now() - READY_MS).at; }

  op_kitchen() {
    return {
      rev: this.log.rev(), now: Date.now(), readyMs: READY_MS, off: this.kitchenOff(),
      categories: this.all("SELECT category FROM products WHERE active = 1 GROUP BY category ORDER BY MIN(sort)").map((r) => r.category),
      tickets: this.all("SELECT id FROM tickets WHERE day = ? AND status <> 'done' AND (status <> 'ready' OR ready_at > ?) ORDER BY created_at", this.today(), Date.now() - READY_MS).map((r) => this.ticket(r.id))
    };
  }

  /** from: ekranda görünen aşama. Fiş geri de alınabilir. */
  op_ticket({ id, status, from }, who) {
    const t = this.one("SELECT * FROM tickets WHERE id = ?", uuid(id));
    if (!t) throw err("not_found", 404);
    if (!Object.hasOwn(STAGES, status)) throw err("invalid_status");
    if (t.status === status) return { ticket: this.ticket(t.id) }; // yinelenen istek
    if (t.status !== from) throw err("ticket_changed", 409);
    const now = Date.now();
    this.sql.exec("UPDATE tickets SET status = ?, started_at = ?, ready_at = ? WHERE id = ?", status,
      status === "new" ? 0 : t.started_at || now, status === "ready" ? now : status === "done" ? t.ready_at : 0, t.id);
    this.log.write(who, "kitchen", { order: { id: t.order_id, table_name: t.table_name }, from: STAGES[t.status], to: STAGES[status],
      note: this.ticket(t.id).items.map((i) => (i.qty > i.cut ? `${i.qty - i.cut}× ${i.name}` : `${i.name} (iptal)`)).join(", ").slice(0, 200) });
    this.changed.tickets.add(t.id);
    if (this.one("SELECT 1 FROM orders WHERE id = ? AND status = 'open'", t.order_id)) this.touch(t.order_id); // masada "hazır" yazısı
    return { ticket: this.ticket(t.id) };
  }

  op_kitchen_cats({ off }, who) {
    if (!Array.isArray(off) || off.length > 100) throw err("invalid_items");
    const next = [...new Set(off.map((c) => text(c, 40)).filter(Boolean))], before = this.kitchenOff();
    if (JSON.stringify([...next].sort()) === JSON.stringify([...before].sort())) return { off: next };
    this.sql.exec("INSERT INTO kv (key, value) VALUES ('kitchen_off', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
    const names = (list) => list.join(", ").slice(0, 100);
    this.listed(who, "kitchen_cats", { note: [names(before.filter((c) => !next.includes(c))) && `Açıldı: ${names(before.filter((c) => !next.includes(c)))}`,
      names(next.filter((c) => !before.includes(c))) && `Kapandı: ${names(next.filter((c) => !before.includes(c)))}`].filter(Boolean).join(" · ") });
    return { off: next };
  }

  /* ---- Yönetim ---- */
  /** Ürün ya da masa listesi değişti: ekranlar listeyi baştan okur */
  listed(who, type, fields) { this.changed.lists = true; this.log.write(who, type, fields); }

  op_stock({ id, available }, who) {
    if (typeof available !== "boolean") throw err("invalid_available");
    const product = this.one("SELECT * FROM products WHERE id = ? AND active = 1", uuid(id));
    if (!product) throw err("not_found", 404);
    if (!!product.available === available) return {};
    this.sql.exec("UPDATE products SET available = ? WHERE id = ?", available ? 1 : 0, product.id);
    this.listed(who, "stock", { productId: product.id, product: product.name, from: available ? "tükendi" : "var", to: available ? "var" : "tükendi" });
    return {};
  }

  op_product({ id, name, category, price, remove, stamp }, who) {
    const old = id ? this.one("SELECT * FROM products WHERE id = ? AND active = 1", uuid(id)) : null;
    if (id && !old) throw err("not_found", 404);
    if (remove) {
      if (!old) throw err("not_found", 404);
      this.sql.exec("UPDATE products SET active = 0, image = '' WHERE id = ?", old.id);
      this.sql.exec("DELETE FROM images WHERE id = ?", old.image);
      this.listed(who, "product_del", { productId: old.id, product: old.name, from: tl(old.price) });
      return {};
    }
    const productId = old ? old.id : crypto.randomUUID();
    const next = { name: text(name, 80), category: text(category, 40), price: int(price, 0, MAX_AMOUNT, "invalid_price") };
    if (!next.name || !next.category) throw err("invalid_product");
    next.stamp = typeof stamp === "boolean" ? +stamp : old ? old.stamp : +isCoffee(next.name, next.category); // eski uygulama bu alanı göndermez
    if (old) this.sql.exec("UPDATE products SET name = ?, category = ?, price = ?, stamp = ? WHERE id = ?", next.name, next.category, next.price, next.stamp, old.id);
    else this.sql.exec("INSERT INTO products (id, name, category, price, stamp, sort) VALUES (?, ?, ?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM products))", productId, next.name, next.category, next.price, next.stamp);
    const other = old ? [old.name !== next.name && `Eski adı: ${old.name}`, old.category !== next.category && `${old.category} → ${next.category}`,
      old.stamp !== next.stamp && (next.stamp ? "Damga kazandırır" : "Damga kazandırmaz")].filter(Boolean).join(" · ") : next.category;
    if (!old || other || old.price !== next.price) this.listed(who, old ? "product" : "product_new", { productId, product: next.name, from: old ? tl(old.price) : "", to: tl(next.price), note: other });
    return { id: productId };
  }

  /** Fotoğraf ekler, değiştirir ya da (data boşsa) kaldırır. data: base64 WebP */
  op_image({ id, data }, who) {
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
    this.listed(who, "photo", { productId: product.id, product: product.name, from: product.image ? "var" : "yok", to: image ? "var" : "yok" });
    return { image };
  }

  op_table({ id, name, area, remove }, who) {
    const old = id ? this.one("SELECT * FROM tables WHERE id = ? AND active = 1", uuid(id)) : null;
    if (id && !old) throw err("not_found", 404);
    if (remove) {
      if (!old) throw err("not_found", 404);
      if (this.one("SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", old.id)) throw err("table_busy", 409);
      this.sql.exec("UPDATE tables SET active = 0 WHERE id = ?", old.id);
      this.listed(who, "table_del", { tableId: old.id, tableName: old.name });
      return {};
    }
    const next = { name: text(name, 40), area: text(area, 40) };
    if (!next.name || !next.area) throw err("invalid_table");
    if (old) {
      this.sql.exec("UPDATE tables SET name = ?, area = ? WHERE id = ?", next.name, next.area, old.id);
      this.sql.exec("UPDATE orders SET table_name = ? WHERE table_id = ? AND status = 'open'", next.name, old.id);
      this.sql.exec("UPDATE tickets SET table_name = ? WHERE status <> 'done' AND order_id IN (SELECT id FROM orders WHERE table_id = ? AND status = 'open')", next.name, old.id);
    }
    const tableId = old ? old.id : crypto.randomUUID();
    if (!old) this.sql.exec("INSERT INTO tables (id, name, area, sort) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM tables))", tableId, next.name, next.area);
    this.listed(who, old ? "table" : "table_new", { tableId, tableName: next.name, from: old ? `${old.area} · ${old.name}` : "", to: `${next.area} · ${next.name}` });
    return {};
  }

  /** Yanlış kapatılan adisyon: masalıysa yeniden açılır, hızlı satışsa iptal edilir. Ödemeleri geçersiz olur. */
  op_undo({ id }, who) {
    const order = this.one("SELECT * FROM orders WHERE id = ?", uuid(id));
    if (!order) throw err("not_found", 404);
    if (order.status !== "paid") throw err("order_changed", 409);
    const table = order.table_id && this.one("SELECT * FROM tables WHERE id = ? AND active = 1", order.table_id);
    if (order.table_id && !table) throw err("table_missing", 404);
    if (table && this.one("SELECT 1 FROM orders WHERE table_id = ? AND status = 'open'", table.id)) throw err("table_busy", 409);
    const { total } = this.view(order);
    this.sql.exec("UPDATE payments SET void = 1 WHERE order_id = ?", order.id);
    this.sql.exec("DELETE FROM day_sums WHERE day = ?", order.day);
    this.log.write(who, "undo", { order, from: tl(total), note: table ? "Adisyon yeniden açıldı" : "Satış iptal edildi" });
    this.touch(order.id);
    this.dirty(order.id, order.card_id);
    if (table) this.sql.exec("UPDATE orders SET status = 'open', closed_at = 0, closed_by = '' WHERE id = ?", order.id);
    else {
      for (const l of this.all("SELECT id, qty FROM lines WHERE order_id = ? AND qty > 0", order.id)) this.cut(l.id, l.qty);
      this.close(order.id, "cancelled", who);
    }
    return {};
  }

  /** Gün sonu kasa sayımı. Günü kilitlemez: yeniden sayılınca üzerine yazılır, eskisi işlem kaydında kalır.
      sys_*: sayım anında beklenen tutarlar; sonradan satış girilirse ya da geri alınırsa fark değişmiş görünmesin. */
  op_count({ day, opening, cash, card, z, note }, who) {
    if (!DAY.test(day) || day > this.today()) throw err("invalid_day");
    const money = (value) => (value === null || value === undefined ? null : int(value, 0, MAX_AMOUNT, "invalid_amount"));
    const next = { opening: money(opening) ?? 0, cash: money(cash), card: money(card), z: money(z) };
    if (next.cash === null && next.card === null && next.z === null) throw err("count_empty");
    const old = this.one("SELECT * FROM counts WHERE day = ?", day);
    const sum = this.daySums(day, day)[0]?.[1];
    const sys = { sys_cash: sum?.methods.cash?.amount || 0, sys_card: sum?.methods.card?.amount || 0, sys_total: sum?.total || 0 };
    this.sql.exec("INSERT OR REPLACE INTO counts (day, opening, cash, card, z, note, sys_cash, sys_card, sys_total, ts, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      day, next.opening, next.cash, next.card, next.z, text(note, 200), sys.sys_cash, sys.sys_card, sys.sys_total, Date.now(), who.id, who.name);
    const gaps = (c) => [["Nakit", c.cash, c.opening + c.sys_cash], ["Kart", c.card, c.sys_card], ["Z raporu", c.z, c.sys_total]]
      .filter(([, value]) => value !== null).map(([name, value, expected]) => `${name} ${tl(value)} (fark ${tl(value - expected)})`).join(", ");
    this.log.write(who, "count", { from: old ? gaps(old) : "", to: gaps({ ...next, ...sys }), note: [day.split("-").reverse().join("."), text(note, 200)].filter(Boolean).join(" · ") });
    return {};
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

  /** Bir günün kapanan satışlarının toplamı. losses: kim, neden, ne kadar sildi (remove), indirdi (discount) ya da ikram etti (free: bütün adisyon, gift: tek ürün) */
  daySum(day) {
    const sum = { count: 0, guests: 0, subtotal: 0, discount: 0, reward: 0, gift: 0, total: 0, methods: {}, products: {}, hours: {}, losses: {} };
    // Silme yapıldığı güne, indirim adisyonun kapandığı güne yazılır
    for (const r of this.all("SELECT user_id, user_name, qty, amount, reason FROM removals WHERE day = ? ORDER BY id", day)) addLoss(sum.losses, { uid: r.user_id, name: r.user_name, kind: "remove", reason: r.reason, n: r.qty, amount: r.amount });
    for (const row of this.all("SELECT * FROM orders WHERE day = ? AND status = 'paid'", day)) {
      const o = this.view(row), hour = Number(this.hour.format(new Date(o.closedAt)));
      sum.count += 1;
      for (const key of ["guests", "subtotal", "discount", "reward", "gift", "total"]) sum[key] += o[key];
      for (const l of o.lines) if (l.free) addLoss(sum.losses, { uid: l.freeUid, name: l.freeBy, kind: "gift", reason: l.freeReason, n: l.free, amount: l.free * l.price });
      if (o.discount > 0) addLoss(sum.losses, { uid: row.discount_uid, name: row.discount_by, kind: o.total ? "discount" : "free", reason: row.discount_reason, n: 1, amount: o.discount });
      sum.hours[hour] = (sum.hours[hour] || 0) + o.total;
      for (const p of o.payments) { const m = sum.methods[p.method] ||= { amount: 0, n: 0 }; m.amount += p.amount; m.n += 1; }
      for (const l of o.lines) { const p = sum.products[l.productId] ||= { qty: 0, amount: 0 }; p.name = l.name; p.category = l.category; p.qty += l.qty; p.amount += l.qty * l.price; }
    }
    return sum;
  }

  /** Biten günün toplamı saklanır: yıllık rapor her açılışta bütün adisyonları okuyup ücretsiz planın günlük sınırını doldurmasın.
      Bitmiş bir günü yalnızca op_undo değiştirir, o da saklanan toplamı siler. */
  daySums(from, to) {
    const today = this.today(), first = this.one("SELECT MIN(day) AS day FROM orders").day;
    const kept = new Map(this.all("SELECT day, data FROM day_sums WHERE day >= ? AND day <= ?", from, to).map((r) => [r.day, r.data]));
    const sums = [];
    if (!first) return sums;
    for (let day = from > first ? from : first; day <= to && day <= today; day = addDays(day, 1)) {
      const old = kept.get(day), sum = old ? JSON.parse(old) : this.daySum(day);
      if (!old && day < today) this.sql.exec("INSERT INTO day_sums (day, data) VALUES (?, ?)", day, JSON.stringify(sum));
      if (sum.count || Object.keys(sum.losses || {}).length) sums.push([day, sum]);
    }
    return sums;
  }

  /** Kapanan adisyonların raporu. Satış, adisyonun KAPANDIĞI güne yazılır. brief: adisyon listesi olmadan (Panel) */
  op_report({ from, to, brief }) {
    const a = DAY.test(from) ? from : this.today();
    const b = DAY.test(to) ? to : a;
    const all = { count: 0, guests: 0, subtotal: 0, discount: 0, reward: 0, gift: 0, total: 0 }, methods = {}, products = {}, hours = {}, days = {}, losses = {};
    for (const [day, sum] of this.daySums(a, b)) {
      for (const key of Object.keys(all)) all[key] += sum[key] || 0; // gift, 0.1.33'ten önce saklanan günlerde yoktur
      if (sum.count) days[day] = sum.total;
      for (const loss of Object.values(sum.losses || {})) addLoss(losses, loss); // losses de öyle
      for (const [h, v] of Object.entries(sum.hours)) hours[h] = (hours[h] || 0) + v;
      for (const [method, v] of Object.entries(sum.methods)) { const m = methods[method] ||= { method, amount: 0, n: 0 }; m.amount += v.amount; m.n += v.n; }
      for (const [id, v] of Object.entries(sum.products)) { const p = products[id] ||= { qty: 0, amount: 0 }; p.name = v.name; p.category = v.category; p.qty += v.qty; p.amount += v.amount; }
    }
    const open = this.all("SELECT * FROM orders WHERE status = 'open'").map((o) => this.view(o));
    const orders = brief ? [] : this.all("SELECT * FROM orders WHERE status = 'paid' AND day >= ? AND day <= ? ORDER BY day DESC, closed_at DESC LIMIT 300", a, b).map((o) => this.view(o));
    return {
      counts: this.all(`SELECT day, opening, cash, card, z, note, sys_cash AS sysCash, sys_card AS sysCard, sys_total AS sysTotal, ts, user_name AS userName
        FROM counts WHERE day >= ? AND day <= ? ORDER BY day DESC`, a, b),
      lastOpening: this.one("SELECT opening FROM counts WHERE day < ? ORDER BY day DESC LIMIT 1", b)?.opening ?? 0,
      from: a, to: b, today: this.today(), ...all, hours, days, losses: Object.values(losses), openCount: open.length, openDue: open.reduce((n, o) => n + o.due, 0),
      methods: Object.values(methods).sort((x, y) => y.amount - x.amount),
      products: Object.values(products).sort((x, y) => y.qty - x.qty || y.amount - x.amount),
      orders: orders.map(({ id, tableName, total, discount, closedAt, closedBy, payments, lines }) => ({ id, tableName, total, discount, closedAt, closedBy, methods: [...new Set(payments.map((p) => p.method))], items: lines.map((l) => `${l.qty}× ${l.name}`).join(", ") }))
    };
  }
}
