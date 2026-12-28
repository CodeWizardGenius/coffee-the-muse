/* =========================================================
   Coffee The Muse — Tabloyu yedek dosyasına çevirir ve geri yükler (ağa ve R2'ye dokunmaz)
   - Dosya satır satır JSON'dur: her tablo { table, columns } satırıyla başlar, ardından her kayıt bir dizi olarak gelir
   - Tablo tanımı (spec): { table, key: [sütun], where?, args?, keep?, parent?: [tablo, sütun] }
       keep: geri yüklemede var olan kayda dokunulmaz, yalnızca eksikler eklenir (işlem kayıtları, hesaplar)
       parent: "eksikleri tamamla"da yalnızca üst kaydı da eksik olan satır eklenir. Yoksa yedekten sonra
       adisyondan bilerek silinen ürün kapanmış adisyona geri dönerdi.
   ========================================================= */
const cell = (value) => (value instanceof ArrayBuffer ? null : value);

/** Başlıktaki x-backup: { rows: {tablo: kayıt sayısı}, read: okunan satır } */
export function dump(sql, specs) {
  const out = [], rows = {};
  let read = 0;
  for (const s of specs) {
    const cursor = sql.exec(`SELECT * FROM ${s.table} ${s.where || ""}`, ...(s.args || []));
    out.push(JSON.stringify({ table: s.table, columns: cursor.columnNames }));
    let n = 0;
    for (const row of cursor.raw()) { out.push(JSON.stringify(row.map(cell))); n += 1; }
    rows[s.table] = n; read += cursor.rowsRead;
  }
  return new Response(`${out.join("\n")}\n`, { headers: { "content-type": "application/x-ndjson", "x-backup": JSON.stringify({ rows, read }) } });
}

function parse(text) {
  const tables = new Map();
  let current = null;
  for (const line of text.split("\n")) {
    if (!line) continue;
    const value = JSON.parse(line);
    if (Array.isArray(value)) current.rows.push(value);
    else tables.set(value.table, current = { columns: value.columns, rows: [] });
  }
  return tables;
}

/** Önce bütün tablolar okunup karşılaştırılır, sonra yazılır: adisyonu silinen satırlar da bulunabilsin.
    exact: o anki hâline döner (sonradan eklenen silinir, değişen eski hâline gelir). Değilse yalnızca eksikler eklenir.
    Sonuç: { tablo: { missing, fill, changed, extra } }. fill: "eksikleri tamamla"nın ekleyeceği kayıt.
    apply verilirse yazar; touched(tablo, eski, yeni) yazılan her kayıt için çağrılır. */
export function restore(sql, specs, text, { exact = false, apply = false, touched } = {}) {
  const saved = parse(text), diffs = new Map();
  for (const s of specs) {
    const file = saved.get(s.table);
    if (!file) continue; // tablo yokken alınmış eski yedek: bugünküne dokunulmaz
    const cursor = sql.exec(`SELECT * FROM ${s.table} ${s.where || ""}`, ...(s.args || []));
    const now = cursor.columnNames;
    // Sütun adları yalnızca tablodakilerle eşleşirse kullanılır: dosyadan SQL'e yazı geçmez
    const columns = file.columns.filter((c) => now.includes(c));
    const pick = (names, row) => columns.map((c) => row[names.indexOf(c)]);
    const at = s.key.map((k) => columns.indexOf(k));
    const idOf = (values) => JSON.stringify(at.map((i) => values[i]));
    const current = new Map();
    for (const row of cursor.raw()) { const values = pick(now, row).map(cell); current.set(idOf(values), values); }
    const d = { spec: s, columns, idOf, missing: [], fill: [], changed: [], extra: [], ids: new Set() };
    d.hasParent = (values) => !s.parent || !!diffs.get(s.parent[0])?.ids.has(JSON.stringify([values[columns.indexOf(s.parent[1])]]));
    for (const row of file.rows) {
      const values = pick(file.columns, row), id = idOf(values), old = current.get(id);
      current.delete(id);
      if (!old) {
        d.missing.push([null, values]); d.ids.add(id);
        if (d.hasParent(values)) d.fill.push([null, values]);
      } else if (JSON.stringify(old) !== JSON.stringify(values)) d.changed.push([old, values]);
    }
    if (!s.keep) for (const [id, old] of current) d.extra.push([id, old]);
    diffs.set(s.table, d);
  }

  if (apply) {
    const named = (d, values) => values && Object.fromEntries(d.columns.map((c, i) => [c, values[i]]));
    for (const d of diffs.values()) {
      const { table, key, keep } = d.spec, whole = exact && !keep;
      if (whole) for (const [id, old] of d.extra) {
        sql.exec(`DELETE FROM ${table} WHERE ${key.map((k) => `${k} = ?`).join(" AND ")}`, ...JSON.parse(id));
        touched?.(table, named(d, old), null);
      }
      const put = whole ? [...d.changed, ...d.missing] : exact ? d.missing : d.fill;
      const insert = `INSERT OR ${whole ? "REPLACE" : "IGNORE"} INTO ${table} (${d.columns.join(", ")}) VALUES (${d.columns.map(() => "?").join(", ")})`;
      for (const [old, values] of put) {
        if (!exact && !d.hasParent(values)) continue;
        // Yerine başka kayıt geçmişse (masada yeni açık adisyon, aynı e-posta) eklenmez; altındaki satırlar da eklenmesin
        if (!sql.exec(insert, ...values).rowsWritten) { d.ids.delete(d.idOf(values)); continue; }
        touched?.(table, named(d, old), named(d, values));
      }
    }
  }
  return Object.fromEntries([...diffs].map(([table, d]) => [table,
    { missing: d.missing.length, fill: d.fill.length, changed: d.spec.keep ? 0 : d.changed.length, extra: d.extra.length }]));
}

/** Kendi tablolarını yedekleyen nesnelerin (AdminDO, OpsDO, StatsDO) ortak ucu. Yalnızca BackupDO çağırır; index.js dışarı açmaz. */
export async function tableBackup(storage, request, specs, after) {
  const url = new URL(request.url);
  if (url.pathname === "/backup") return dump(storage.sql, specs);
  if (url.pathname !== "/restore") return null;
  const text = await request.text(), apply = url.searchParams.has("apply");
  const tables = storage.transactionSync(() => {
    const result = restore(storage.sql, specs, text, { apply, exact: url.searchParams.has("exact") });
    if (apply) after?.();
    return result;
  });
  return Response.json({ ok: true, tables });
}
