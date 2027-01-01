/* =========================================================
   Coffee The Muse — Kasa işlem kaydı (PosDO içindeki "events" tablosu)
   - Kayıt, anlattığı değişiklikle AYNI işlemde yazılır: biri olmadan öteki olmaz
   - Kaydedilmemiş sepet hareketleri istemciden toplu gelir (pos.js > op_log)
   - Kayıtlar 12 ay saklanır; satışlar (orders, lines, payments) silinmez
   ========================================================= */
const KEEP_MS = 365 * 86400000;
const PAGE = 100;
/** Bir istekte bakılan en çok kayıt: seyrek bir süzgeç bütün yılı okuyup ücretsiz planın günlük sınırını bitirmesin. */
const SCAN = 5000;

/** İstemcinin yazabildiği türler; geri kalan her şeyi kasa kendisi yazar. */
export const CART_TYPES = ["cart_add", "cart_qty", "cart_remove"];
export const QUICK = "Hızlı satış";

export class PosLog {
  constructor(sql) {
    this.sql = sql;
    this.purged = 0;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
        user_id TEXT NOT NULL, user_name TEXT NOT NULL, account TEXT NOT NULL, device TEXT NOT NULL,
        type TEXT NOT NULL, order_id TEXT NOT NULL, table_id TEXT NOT NULL, table_to TEXT NOT NULL, table_name TEXT NOT NULL,
        product_id TEXT NOT NULL, product TEXT NOT NULL, old_value TEXT NOT NULL, new_value TEXT NOT NULL, note TEXT NOT NULL, ref TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_ts ON events (ts);
      CREATE UNIQUE INDEX IF NOT EXISTS events_ref ON events (ref) WHERE ref <> '';
    `);
  }

  /** Her değişiklik kayıt bıraktığı için son kaydın numarası, kasa durumunun da sürüm numarasıdır. */
  rev() { return this.sql.exec("SELECT COALESCE(MAX(id), 0) AS rev FROM events").one().rev; }

  /** who: { id, name, account, device }. ref: yinelenen istek ikinci kez yazılmasın diye istemcinin verdiği kimlik. */
  write(who, type, { order, tableId, tableName, tableTo, productId, product, from, to, note, ts, ref } = {}) {
    const now = Date.now();
    this.sql.exec(`INSERT INTO events
      (ts, user_id, user_name, account, device, type, order_id, table_id, table_to, table_name, product_id, product, old_value, new_value, note, ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ref) WHERE ref <> '' DO NOTHING`,
      ts || now, who.id, who.name, who.account, who.device, type, order?.id || "", order?.table_id || tableId || "", tableTo || "", order?.table_name || tableName || "",
      productId || "", product || "", String(from ?? ""), String(to ?? ""), note || "", ref || "");
    if (now - this.purged < 86400000) return;
    this.purged = now;
    this.sql.exec("DELETE FROM events WHERE ts < ?", now - KEEP_MS);
  }

  /** En yeniden eskiye. next: devamı varsa kaldığı yer (ts, id); aranan kayıt bulunmasa da dolu olabilir.
      hide: kayıtları gösterilmeyecek kişiler (admin.js ekler). Yedekten dönüş kimliksiz yazılır ama onu yalnızca süper yönetici yapar: o da gizlenir. */
  list({ from, to, userId, tableId, productId, types, before, hide }) {
    const start = Number(from) || 0;
    const last = before && Number.isFinite(before.ts) && Number.isFinite(before.id) ? before : null;
    const end = Math.min(Number(to) || Number.MAX_SAFE_INTEGER, last ? last.ts : Number.MAX_SAFE_INTEGER);
    const kinds = Array.isArray(types) && types.length ? new Set(types) : null;
    const wanted = (r) => !(hide && (hide.includes(r.user_id) || r.type === "restore")) && (!userId || r.user_id === userId) && (!productId || r.product_id === productId) && (!kinds || kinds.has(r.type))
      && (!tableId || (tableId === "quick" ? !r.table_id && r.table_name === QUICK : r.table_id === tableId || r.table_to === tableId));

    const items = []; let seen = 0; let next = null; let at = null;
    for (const r of this.sql.exec("SELECT * FROM events WHERE ts >= ? AND ts <= ? ORDER BY ts DESC, id DESC", start, end)) {
      if (last && r.ts === last.ts && r.id >= last.id) continue;
      if (items.length === PAGE || seen === SCAN) { next = at; break; }
      seen += 1; at = { ts: r.ts, id: r.id };
      if (wanted(r)) items.push({ id: r.id, ts: r.ts, userId: r.user_id, userName: r.user_name, account: r.account, device: r.device, type: r.type,
        tableName: r.table_name, product: r.product, from: r.old_value, to: r.new_value, note: r.note });
    }
    return { items, next };
  }
}
