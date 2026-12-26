/* =========================================================
   Coffee The Muse — WhatsApp alıcıları ve gönderim geçmişi (AdminDO içinde)
   - Alıcılar uygulamadan yönetilir; hiç dokunulmadıysa WHATSAPP_NOTIFY_TO secret'ındaki numaralar geçerlidir
   - Geçmişte "ok" Meta'nın mesajı kabul ettiği anlamına gelir; telefona ulaştığını göstermez
   ========================================================= */
const KEY = "notifyRecipients";
const KEEP_MS = 90 * 86400000;
const KEEP_ROWS = 500;
const MAX_RECIPIENTS = 5; // Meta test numarası en çok 5 alıcıya gönderir

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const nameText = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 40);

/** "0551 …", "551 …", "+90 551 …" → "90551…" ; tanınmazsa boş */
export function phoneOf(value) {
  let n = String(value ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (/^0\d{10}$/.test(n)) n = `9${n}`;
  else if (/^5\d{9}$/.test(n)) n = `90${n}`;
  return /^[1-9]\d{9,14}$/.test(n) ? n : "";
}

export class NotifyStore {
  constructor(sql, env) {
    this.sql = sql;
    this.env = env;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS notify_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL,
        phone TEXT NOT NULL, name TEXT NOT NULL, title TEXT NOT NULL, ok INTEGER NOT NULL, code INTEGER NOT NULL,
        template INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS notify_log_ts ON notify_log (ts);
      CREATE UNIQUE INDEX IF NOT EXISTS notify_log_ref ON notify_log (ref, phone) WHERE ref <> '';
    `);
  }

  recipients() {
    const row = this.sql.exec("SELECT value FROM kv WHERE key = ?", KEY).toArray()[0];
    if (row) return JSON.parse(row.value);
    const phones = String(this.env.WHATSAPP_NOTIFY_TO || "").split(",").map(phoneOf).filter(Boolean);
    return [...new Set(phones)].map((phone) => ({ phone, name: "", reviews: true, devices: true }));
  }

  /** action: add | set | remove. Dönen metin İşlem Geçmişi içindir. */
  change({ action, phone: raw, name, reviews, devices }) {
    const list = this.recipients();
    const phone = phoneOf(raw);
    if (!phone) throw err("invalid_phone");
    const at = list.findIndex((r) => r.phone === phone);
    if (action === "add") {
      if (at >= 0) throw err("recipient_exists", 409);
      if (list.length >= MAX_RECIPIENTS) throw err("recipient_limit", 409);
      list.push({ phone, name: nameText(name), reviews: true, devices: true });
    } else {
      if (at < 0) throw err("not_found", 404);
      if (action === "remove") list.splice(at, 1);
      else if (action === "set") {
        const r = list[at];
        list[at] = { phone, name: name === undefined ? r.name : nameText(name),
          reviews: typeof reviews === "boolean" ? reviews : r.reviews, devices: typeof devices === "boolean" ? devices : r.devices };
      } else throw err("invalid_body");
    }
    this.sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", KEY, JSON.stringify(list));
    return list;
  }

  /** ref doluysa aynı bildirimin yeni denemesi eski satırı günceller: geçmiş her 15 dakikada bir satırla dolmasın. */
  write(rows) {
    const now = Date.now();
    for (const r of rows) this.sql.exec(`INSERT INTO notify_log (ts, kind, ref, phone, name, title, ok, code, template)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ref, phone) WHERE ref <> '' DO UPDATE SET
        ts = excluded.ts, name = excluded.name, title = excluded.title, ok = excluded.ok, code = excluded.code, template = excluded.template, tries = tries + 1`,
      now, r.kind, r.ref || "", r.phone, r.name || "", String(r.title || "").slice(0, 120), r.ok ? 1 : 0, Number(r.code) || 0, r.template ? 1 : 0);
    this.sql.exec("DELETE FROM notify_log WHERE ts < ? OR id <= (SELECT MAX(id) FROM notify_log) - ?", now - KEEP_MS, KEEP_ROWS);
  }

  list(limit = 100) {
    return this.sql.exec("SELECT id, ts, kind, phone, name, title, ok, code, template, tries FROM notify_log ORDER BY ts DESC, id DESC LIMIT ?", limit).toArray()
      .map((r) => ({ ...r, ok: !!r.ok, template: !!r.template }));
  }

  /** Bu bildirim en az bir alıcıya gitti mi? */
  sent(ref) { return this.sql.exec("SELECT 1 FROM notify_log WHERE ref = ? AND ok = 1 LIMIT 1", ref).toArray().length > 0; }
}
