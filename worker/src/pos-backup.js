/* =========================================================
   Coffee The Muse — Kasanın yedeği ve geri yüklenmesi (PosDO içinde çalışır, yalnızca BackupDO çağırır)
   - "kasa": masa, ürün, ayar, kasa sayımı ve silme nedenleri. "kasa-2026-12": o ayın adisyonları.
     "kasa-hareket-0000": işlem kaydının 50.000'lik parçası.
   - Mutfak fişleri (7 günde silinir) ve gün toplamları (yeniden hesaplanır) yedeğe girmez.
   - İşlem ve silme kayıtları geri yüklemede hiç silinmez: kimin ne yaptığı kaybolmaz.
   ========================================================= */
import { addDays } from "./crypto.js";
import { dump, restore } from "./backup-tables.js";

const LOG_PAGE = 50000;
const LISTS = [{ table: "tables", key: ["id"] }, { table: "products", key: ["id"] }, { table: "kv", key: ["key"] }, { table: "counts", key: ["day"] }, { table: "removals", key: ["id"], keep: true }];

const specsOf = (part) => {
  if (part === "kasa") return LISTS;
  const page = part.match(/^kasa-hareket-(\d+)$/);
  if (page) return [{ table: "events", key: ["id"], keep: true, where: "WHERE id >= ? AND id < ?", args: [Number(page[1]) * LOG_PAGE, (Number(page[1]) + 1) * LOG_PAGE] }];
  const month = part.slice(5), args = [`${month}-01`, `${addDays(`${month}-28`, 4).slice(0, 7)}-01`], days = "day >= ? AND day < ?";
  const child = (table) => ({ table, key: ["id"], parent: ["orders", "order_id"], where: `WHERE order_id IN (SELECT id FROM orders WHERE ${days})`, args });
  return [{ table: "orders", key: ["id"], where: `WHERE ${days}`, args }, child("lines"), child("payments")];
};

export const BACKUP_OPS = ["backup-info", "backup", "restore", "photo-back", "settle"];

export async function posBackup(pos, op, request) {
  const q = new URL(request.url).searchParams, part = q.get("part") || "", list = (query) => pos.all(query).map((r) => r.v);
  if (op === "backup") return dump(pos.sql, specsOf(part));
  if (op === "backup-info") {
    const { a, b } = pos.one("SELECT COALESCE(MIN(id), 0) AS a, COALESCE(MAX(id), -1) AS b FROM events"), logs = [];
    for (let n = Math.floor(a / LOG_PAGE); n * LOG_PAGE <= b; n += 1) logs.push(n);
    return Response.json({ logs, months: list("SELECT DISTINCT substr(day, 1, 7) AS v FROM orders ORDER BY v"), images: list("SELECT id AS v FROM images"),
      lost: list("SELECT DISTINCT image AS v FROM products WHERE image <> '' AND image NOT IN (SELECT id FROM images)") });
  }
  if (op === "photo-back") {
    pos.sql.exec("INSERT OR IGNORE INTO images (id, data) VALUES (?, ?)", q.get("id"), await request.arrayBuffer());
    return Response.json({ ok: true });
  }
  try {
    if (op === "settle") {
      const { by, note, since, till } = await request.json();
      pos.tx(() => {
        if (since) for (const o of pos.all("SELECT id, card_id FROM orders WHERE day >= ? AND card_id <> ''", since)) pos.dirty(o.id, o.card_id);
        if (!till) return {};
        pos.sql.exec("DELETE FROM day_sums");
        pos.sql.exec("DELETE FROM images WHERE id NOT IN (SELECT image FROM products)");
        pos.log.write({ id: "", account: "", device: "", name: by }, "restore", { note });
        pos.changed.lists = true;
        return {};
      });
      return Response.json({ ok: true });
    }
    const text = await request.text(), apply = q.has("apply"), specs = specsOf(part), orders = specs[0].table === "orders" && specs[0];
    const tables = pos.storage.transactionSync(() => {
      const before = new Map(apply && orders ? pos.all(`SELECT id, card_id FROM orders ${orders.where} AND card_id <> ''`, ...orders.args).map((o) => [o.id, o.card_id]) : []);
      const seen = new Set();
      const result = restore(pos.sql, specs, text, { apply, exact: q.has("exact"),
        touched: orders ? (table, ...rows) => { for (const r of rows) if (r) seen.add(table === "orders" ? r.id : r.order_id); } : undefined });
      if (!apply) return result;
      // Damgası değişmiş olabilecek kartlar: adisyonun eski ve yeni kartı
      for (const id of seen) { pos.dirty(id, before.get(id)); pos.dirty(id, pos.one("SELECT card_id FROM orders WHERE id = ?", id)?.card_id); }
      if (orders) {
        pos.sql.exec("DELETE FROM ticket_items WHERE ticket_id IN (SELECT id FROM tickets WHERE order_id NOT IN (SELECT id FROM orders))");
        pos.sql.exec("DELETE FROM tickets WHERE order_id NOT IN (SELECT id FROM orders)");
      }
      pos.sql.exec("DELETE FROM day_sums");
      pos.menuCache = null;
      return result;
    });
    return Response.json({ ok: true, tables });
  } finally { pos.kick(); }
}
