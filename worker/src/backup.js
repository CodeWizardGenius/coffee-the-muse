/* =========================================================
   Coffee The Muse — Yedekleme (BackupDO, tek örnek "main")
   - Her gece kasa, Muse Kartlar, kullanıcılar ve site içeriği R2'deki kapalı "muse-yedek" deposuna yazılır.
     Depo herkese açık /media/ yolundan okunamaz; dosyalar yalnızca /admin/backups ile iner.
   - İş, alarm ile adım adım yürür: her adım bir dosyadır. Yarıda kalan adım yeniden denenir, üçüncüde iş durur.
   - Kasa ay ay, hareketler 50.000'er, kartlar 250'şer yazılır: tek istekte bellek ve alt istek sınırı aşılmaz.
   - Düzen: <kimlik>/<ad>.jsonl (deflate-raw), foto/<kimlik>.webp (bir kez yazılır), bilgi/<kimlik>.json (en son yazılır:
     bu dosyası olmayan yedek yarımdır ve silinir)
   - Yedekte olmayanlar: site fotoğrafları (muse-media), WhatsApp mesajları (180 günde silinen kişisel veri), cihaz ölçümleri.
   ========================================================= */
import { addDays, dayKey } from "./crypto.js";
import { crc32, deflate, unzip, zip } from "./zip.js";

const DAY_MS = 86400000;
const KEEP_DAYS = 30;
const KEEP_MONTHLY_DAYS = 365; // her ayın ilk gece yedeği
const CARDS = 250;
const PHOTOS = 200;
/** Ücretsiz planda günde 5 milyon satır okunur; sınır dolarsa kasa da durur. Yedek bundan fazlasını okumaz. */
const MAX_READ = 2500000;
/** Ücretsiz planda günde 100 bin satır yazılır ve bir kayıt dizinleriyle 3-4 satır tutar. RESTORE_LIMIT ile artırılır. */
const RESTORE_LIMIT = 20000;
const MAX_UPLOAD = 60 * 1024 * 1024;
const FRESH_MS = 30 * 60000; // karşılaştırma bu kadar süre geçerli
const FILE = /^(yonetim|ayarlar|kasa|kasa-\d{4}-\d{2}|kasa-hareket-\d{4,6}|kartlar-\d{3,5})\.jsonl$/;
const PHOTO = /^foto\/([0-9a-f-]{36})\.webp$/;
const ID = /^\d{4}-\d{2}-\d{2}_\d{6}$/;
/** Geri yüklemede ayrı ayrı seçilen bölümler */
const PARTS = { kasa: /^kasa/, kart: /^kartlar/, site: /^(yonetim|ayarlar)$/ };
const EMPTY_MONTH = '{"table":"orders","columns":["id"]}\n{"table":"lines","columns":["id","order_id"]}\n{"table":"payments","columns":["id","order_id"]}\n';

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const running = (job) => !!job && !job.done;
const pool = async (items, size, fn) => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) await fn(items[next++]); }));
};
const must = async (res) => { if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`); return res; };

export class BackupDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.bucket = env.BACKUPS;
    this.timeZone = env.TIME_ZONE || "Europe/Istanbul";
    this.hour = Number(env.BACKUP_HOUR ?? 5); // kasa günü 04:00'te biter
    this.uploading = "";
    this.sql.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  }

  get(key) { const row = this.sql.exec("SELECT value FROM kv WHERE key = ?", key).toArray()[0]; return row ? JSON.parse(row.value) : null; }
  set(key, value) { this.sql.exec("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value)); }

  async fetch(request) {
    const url = new URL(request.url), op = url.pathname.slice(1);
    try {
      if (op === "zip") return await this.zip(url.searchParams.get("id"), url.searchParams.has("all"));
      if (op === "upload") return Response.json({ ok: true, ...(await this.upload(await request.arrayBuffer(), decodeURIComponent(request.headers.get("x-by") || ""))) });
      const ops = { state: () => this.state(), start: (b) => this.start("manual", b.by), compare: (b) => this.compare(b), restore: (b) => this.restore(b), tick: () => this.tick() };
      if (!Object.hasOwn(ops, op)) throw err("not_found", 404);
      return Response.json({ ok: true, ...(await ops[op](await request.json())) });
    } catch (error) {
      if (error?.code && error.status) return Response.json({ ok: false, error: error.code }, { status: error.status });
      console.error("backup-do", error);
      return Response.json({ ok: false, error: "internal_error" }, { status: 500 });
    }
  }

  /* ---- Durum ---- */
  clock(ts) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: this.timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(ts).map((x) => [x.type, x.value]));
    return { id: `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}${p.second}`, hour: Number(p.hour), parts: [p.year, p.month, p.day, p.hour, p.minute].map(Number) };
  }

  async keys(options) {
    const objects = [], folders = [];
    let cursor;
    do {
      const page = await this.bucket.list({ ...options, cursor });
      objects.push(...page.objects); folders.push(...(page.delimitedPrefixes || []));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return { objects, folders };
  }

  /** En yeniden eskiye. Özet, dosyanın üst verisindedir: liste için dosyalar tek tek açılmaz. */
  async items() {
    const { objects } = await this.keys({ prefix: "bilgi/", include: ["customMetadata"] });
    return objects.map((o) => JSON.parse(decodeURIComponent(o.customMetadata.info))).sort((a, b) => b.added - a.added);
  }

  async state() {
    if (!this.bucket) throw err("backup_not_configured", 503);
    const items = await this.items(), job = this.get("job"), own = items.filter((i) => i.kind !== "upload");
    return { items, hour: this.hour, late: !own.some((i) => Date.now() - i.ts < 36 * 3600000),
      job: job && { type: job.type, id: job.id, from: job.from, parts: job.parts, exact: job.exact, running: running(job), error: job.error, steps: job.n, stage: job.steps[0]?.[0] || "", tables: job.tables, ts: job.ts, limit: this.limit() } };
  }
  limit() { return Number(this.env.RESTORE_LIMIT) || RESTORE_LIMIT; }

  /* ---- İşi başlatma ---- */
  begin(job) {
    if (!this.bucket) throw err("backup_not_configured", 503);
    if (running(this.get("job")) || this.uploading) throw err("backup_busy", 409);
    const ts = Date.now();
    this.save({ id: this.clock(ts).id, ts, n: 0, tries: 0, done: false, error: "", files: [], photos: [], counts: {}, read: 0, tables: {}, ...job });
    this.ctx.storage.setAlarm(ts);
    return {};
  }
  save(job) { this.set("job", { ...job, beat: Date.now() }); }

  start(kind, by = "") { return this.begin({ type: "backup", kind, by, steps: this.backupSteps() }); }
  backupSteps() { return [["data", "yonetim"], ["data", "ayarlar"], ["till"], ["cards", "", 1], ["finish"]]; }

  /** 15 dakikada bir çağrılır (index.js > scheduled). Hiç yedek yoksa saati beklemez. */
  tick() {
    const now = Date.now(), job = this.get("job"), day = dayKey(new Date(now), this.timeZone), auto = this.get("auto") || {};
    if (running(job)) { if (now - job.beat > 10 * 60000) this.ctx.storage.setAlarm(now); return {}; }
    if (!this.bucket || this.uploading || auto.done === day || (auto.done && this.clock(now).hour < this.hour)) return {};
    const n = auto.day === day ? auto.n : 0;
    if (n >= 3) return {}; // uygulama "yedek alınamadı" uyarısı gösterir
    this.set("auto", { ...auto, day, n: n + 1 });
    return this.start("auto");
  }

  async compare({ id, parts }) {
    await this.info(id);
    return this.begin({ type: "compare", from: id, parts: this.partsOf(parts), steps: [["plan"]] });
  }

  /** Yalnızca aynı yedeğin ve bölümlerin yeni karşılaştırması varsa başlar: kullanıcı neyin değişeceğini görmüş olur. */
  async restore({ id, parts, exact, by }) {
    const last = this.get("job"), chosen = this.partsOf(parts);
    if (running(last)) throw err("backup_busy", 409);
    if (last?.type !== "compare" || last.error || last.from !== id || String(last.parts) !== String(chosen) || Date.now() - last.beat > FRESH_MS) throw err("compare_first", 409);
    const writes = Object.values(last.tables).reduce((n, t) => n + (exact ? t.missing + t.changed + t.extra : t.fill), 0);
    if (writes > this.limit()) throw err("restore_too_big", 409);
    await this.info(id);
    return this.begin({ type: "restore", kind: "safety", from: id, parts: chosen, exact: !!exact, by, steps: [...this.backupSteps(), ["plan", true]] });
  }

  partsOf(parts) {
    const chosen = Object.keys(PARTS).filter((p) => Array.isArray(parts) && parts.includes(p));
    if (!chosen.length) throw err("invalid_body");
    return chosen;
  }

  async info(id) {
    const object = ID.test(String(id || "")) && await this.bucket.get(`bilgi/${id}.json`);
    if (!object) throw err("not_found", 404);
    return object.json();
  }

  /* ---- Adımlar ---- */
  async alarm() {
    const job = this.get("job");
    if (!running(job)) return;
    if (job.tries >= 3) { this.save({ ...job, done: true, error: job.error || "backup_failed" }); return; }
    this.save({ ...job, tries: job.tries + 1 }); // önce yazılır: adım nesneyi düşürürse de sayılsın
    const [name, ...args] = job.steps[0];
    try {
      const more = await this[`step_${name}`](job, ...args);
      const steps = [...(more || []), ...job.steps.slice(1)];
      this.save({ ...job, steps, tries: 0, error: "", n: job.n + 1, done: !steps.length });
      if (steps.length) this.ctx.storage.setAlarm(Date.now());
    } catch (error) {
      console.error("backup-step", name, args[0] || "", error);
      const clean = this.get("job"), stop = !!error?.code; // yarım kalan adımın sayıları işe karışmaz
      this.save({ ...clean, error: error?.code || "backup_failed", done: stop });
      if (!stop) this.ctx.storage.setAlarm(Date.now() + clean.tries * 15000);
    }
  }

  /** Dosyanın verisini tutan nesne */
  source(name) {
    const { ADMIN, OPS, POS } = this.env;
    const [space, id] = name === "yonetim" ? [ADMIN, "main"] : name === "ayarlar" ? [OPS, "main"] : [POS, "main"];
    return space.get(space.idFromName(id));
  }
  pos(path, init) { return this.source("kasa").fetch(`https://pos/${path}`, init).then(must); }
  card(id, path, body) {
    return this.env.CARDS.get(this.env.CARDS.idFromName(id)).fetch(`https://card/${path}`, body && { method: "POST", body: JSON.stringify(body) }).then(must);
  }
  index(path, body) { return this.env.INDEX.get(this.env.INDEX.idFromName("codes")).fetch(`https://index/${path}`, body && { method: "POST", body: JSON.stringify(body) }).then(must); }

  async put(id, name, raw) {
    const body = await deflate(raw);
    await this.bucket.put(`${id}/${name}.jsonl`, body);
    return { name, raw: raw.length, size: body.length, crc: crc32(raw) };
  }

  async step_data(job, name) {
    const res = await must(await this.source(name).fetch(`https://backup/backup?part=${name}`));
    const { rows, read } = JSON.parse(res.headers.get("x-backup"));
    job.read += read;
    if (job.read > MAX_READ) throw err("backup_too_big");
    for (const [table, n] of Object.entries(rows)) if (["orders", "products", "users"].includes(table)) job.counts[table] = (job.counts[table] || 0) + n;
    job.files.push(await this.put(job.id, name, new Uint8Array(await res.arrayBuffer())));
  }

  /** Kasanın hangi aylardan oluştuğu ancak burada bilinir. */
  async step_till(job) {
    const { months, logs, images } = await (await this.pos("backup-info")).json();
    const { objects } = await this.keys({ prefix: "foto/", include: ["customMetadata"] });
    const have = new Map(objects.map((o) => [o.key.slice(5, -5), [o.size, Number(o.customMetadata.crc)]]));
    job.photos = images.filter((id) => have.has(id)).map((id) => [id, ...have.get(id)]);
    const fresh = images.filter((id) => !have.has(id)), photos = [];
    for (let i = 0; i < fresh.length; i += PHOTOS) photos.push(["photos", fresh.slice(i, i + PHOTOS)]);
    return [["data", "kasa"], ...months.map((m) => ["data", `kasa-${m}`]), ...logs.map((n) => ["data", `kasa-hareket-${String(n).padStart(4, "0")}`]), ...photos];
  }

  async step_photos(job, ids) {
    await pool(ids, 6, async (id) => { job.photos.push(await this.putPhoto(id, new Uint8Array(await (await this.pos(`image/${id}`)).arrayBuffer()))); });
  }
  async putPhoto(id, bytes) {
    const crc = crc32(bytes);
    await this.bucket.put(`foto/${id}.webp`, bytes, { customMetadata: { crc: String(crc) } });
    return [id, bytes.length, crc];
  }

  /** Satır: [yedek kodu, kart kimliği, kayıt zamanı, kartın içeriği (hiç kullanılmadıysa null)] */
  async step_cards(job, after, n) {
    const { rows } = await (await this.index(`codes?limit=${CARDS}&after=${after}`)).json();
    if (!rows.length) return;
    const cards = new Map(rows.map((r) => [r[1], null]));
    await pool([...cards.keys()], 6, async (id) => { cards.set(id, (await (await this.card(id, "backup")).json()).data); });
    job.counts.cards = (job.counts.cards || 0) + cards.size;
    job.files.push(await this.put(job.id, `kartlar-${String(n).padStart(3, "0")}`, new TextEncoder().encode(rows.map((r) => `${JSON.stringify([...r, cards.get(r[1])])}\n`).join(""))));
    if (rows.length === CARDS) return [["cards", rows.at(-1)[0], n + 1]];
  }

  async step_finish(job) {
    await this.finish({ id: job.id, ts: job.ts, added: job.ts, kind: job.kind, by: job.by || "", files: job.files, photos: job.photos, counts: job.counts });
    if (job.kind === "auto") this.set("auto", { ...this.get("auto"), done: dayKey(new Date(job.ts), this.timeZone) });
    await this.purge(job.from);
  }
  async finish({ files, photos, counts, ...rest }) {
    const info = { ...rest, orders: counts.orders || 0, products: counts.products || 0, cards: counts.cards || 0, users: counts.users || 0,
      size: files.reduce((n, f) => n + f.size, 0) + photos.reduce((n, p) => n + p[1], 0) };
    await this.bucket.put(`bilgi/${info.id}.json`, JSON.stringify({ ...info, files, photos }), { customMetadata: { info: encodeURIComponent(JSON.stringify(info)) } });
    return info;
  }

  /** 30 günden eskiler ve yarım kalanlar silinir; her ayın ilk gece yedeği bir yıl durur. using: o an geri yüklenen yedek */
  async purge(using) {
    const keep = new Set([using]), months = new Set(), now = Date.now();
    for (const i of (await this.items()).reverse()) {
      const month = dayKey(new Date(i.added), this.timeZone).slice(0, 7), first = i.kind === "auto" && !months.has(month), age = (now - i.added) / DAY_MS;
      if (first) months.add(month);
      if (age < KEEP_DAYS || (first && age < KEEP_MONTHLY_DAYS)) keep.add(i.id);
      else if (i.id !== using) await this.bucket.delete(`bilgi/${i.id}.json`);
    }
    const { folders } = await this.keys({ delimiter: "/" });
    for (const id of folders.map((f) => f.slice(0, -1)).filter((f) => ID.test(f) && !keep.has(f))) {
      await this.bucket.delete((await this.keys({ prefix: `${id}/` })).objects.map((o) => o.key));
    }
  }

  /* ---- Karşılaştırma ve geri yükleme ---- */
  /** Kartlar kasadan önce gelir: kasa kendi adisyonlarının damgasını en son karta yeniden yazar.
      Aylar yeniden eskiye gider: masada şimdi açık olan adisyon, eskisi geri gelmeden kalkmış olur. */
  async step_plan(job, apply) {
    const info = await this.info(job.from), names = info.files.map((f) => f.name).filter((n) => job.parts.some((p) => PARTS[p].test(n)));
    const step = apply ? "apply" : "check", month = /^kasa-\d{4}-\d{2}$/, steps = names.filter((n) => !month.test(n)).sort((a, b) => Number(PARTS.kasa.test(a)) - Number(PARTS.kasa.test(b))).map((n) => [step, n]);
    if (job.parts.includes("kasa")) {
      const { months } = await (await this.pos("backup-info")).json(), saved = names.filter((n) => month.test(n));
      const later = months.map((m) => `kasa-${m}`).filter((n) => !saved.includes(n)); // yedekten sonra başlayan aylar
      steps.push(...[...saved, ...(job.exact || !apply ? later : [])].sort().reverse().map((n) => [step, n, later.includes(n)]));
    }
    return apply ? [...steps, ["photosBack"], ["settle", info.ts]] : steps;
  }
  step_check(job, name, empty) { return this.file(job, name, empty, ""); }
  step_apply(job, name, empty) { return this.file(job, name, empty, `&apply${job.exact ? "&exact" : ""}`); }

  async file(job, name, empty, flags) {
    const object = !empty && await this.bucket.get(`${job.from}/${name}.jsonl`);
    if (!empty && !object) throw err("not_found", 404);
    const body = empty ? EMPTY_MONTH : object.body.pipeThrough(new DecompressionStream("deflate-raw"));
    const tables = name.startsWith("kartlar") ? await this.cardsFile(await new Response(body).text(), job.exact, !!flags)
      : (await (await must(await this.source(name).fetch(`https://backup/restore?part=${name}${flags}`, { method: "POST", body }))).json()).tables;
    if (flags) return; // sayılar karşılaştırmada gösterildi
    for (const [table, t] of Object.entries(tables)) {
      const sum = job.tables[table] ||= { missing: 0, fill: 0, changed: 0, extra: 0 };
      for (const k of Object.keys(sum)) sum[k] += t[k];
    }
  }

  /** Yedekten sonra açılan kartlara dokunulmaz. */
  async cardsFile(text, exact, apply) {
    const rows = text.split("\n").filter(Boolean).map((l) => JSON.parse(l)), cards = new Map(rows.map((r) => [r[1], r[3]]));
    const { missing } = await (await this.index("restore", { rows: rows.map((r) => r.slice(0, 3)), apply })).json(), sum = { missing: 0, fill: 0, changed: 0, extra: 0 };
    await pool([...cards], 6, async ([id, data]) => {
      const { was } = await (await this.card(id, "restore", { data, exact, apply })).json();
      if (was === "missing") { sum.missing += 1; sum.fill += 1; } else if (was === "changed") sum.changed += 1;
    });
    return { cards: sum, codes: { missing, fill: missing, changed: 0, extra: 0 } };
  }

  /** Ürünü geri gelen ama fotoğrafı kasadan silinmiş olanlar */
  async step_photosBack(job) {
    if (!job.parts.includes("kasa")) return;
    const { lost } = await (await this.pos("backup-info")).json();
    await pool(lost.slice(0, 400), 6, async (id) => {
      const object = await this.bucket.get(`foto/${id}.webp`);
      if (object) await this.pos(`photo-back?id=${id}`, { method: "POST", body: await object.arrayBuffer() });
    });
  }

  /** Kasa ekranlarını yeniler; yedekten sonraki adisyonların damgası karta yeniden yazılır. */
  async step_settle(job, ts) {
    if (!job.parts.includes("kasa") && !job.parts.includes("kart")) return;
    await this.pos("settle", { method: "POST", body: JSON.stringify({ by: job.by, note: job.from, since: job.parts.includes("kart") ? addDays(dayKey(new Date(ts), this.timeZone), -1) : "", till: job.parts.includes("kasa") }) });
  }

  /* ---- Bilgisayara indirme ve dosyadan yükleme ---- */
  /** all: kullanıcı hesapları, işlem geçmişi ve kasa hareketleri de girer (yalnızca süper yönetici; onun kayıtlarını başkası göremez). */
  async zip(id, all) {
    const info = await this.info(id), when = this.clock(info.ts), enc = new TextEncoder();
    const own = (name, text) => { const bytes = enc.encode(text); return { name, method: 0, crc: crc32(bytes), size: bytes.length, raw: bytes.length, open: () => bytes }; };
    const body = async (key) => { const object = await this.bucket.get(key); if (!object) throw err("not_found", 404); return object.body; };
    const { length, write } = zip([
      own("OKU.txt", `\uFEFFThe Muse Coffee yedeği\r\n${new Date(info.ts).toLocaleString("tr-TR", { timeZone: this.timeZone })}\r\n\r\nBu dosyayı açmadan, olduğu gibi saklayın.\r\nGeri yüklemek için: The Muse Yönetim > Ayarlar > Yedekler > Dosyadan yükle.\r\nİçinde satışlar ve müşteri kartları var; kimseyle paylaşmayın.\r\n`),
      own("bilgi.json", JSON.stringify({ ts: info.ts, orders: info.orders, products: info.products, cards: info.cards, users: all ? info.users : 0 })),
      ...info.files.filter((f) => all || !/^(yonetim|kasa-hareket-)/.test(f.name)).map((f) => ({ ...f, name: `${f.name}.jsonl`, method: 8, open: () => body(`${id}/${f.name}.jsonl`) })),
      ...info.photos.map(([photo, size, crc]) => ({ name: `foto/${photo}.webp`, method: 0, crc, size, raw: size, open: () => body(`foto/${photo}.webp`) }))
    ], when.parts);
    const { readable, writable } = new FixedLengthStream(length);
    this.ctx.waitUntil(write(writable).catch((error) => { console.error("backup-zip", error); return writable.abort(error).catch(() => {}); }));
    return new Response(readable, { headers: { "content-type": "application/zip", "content-length": String(length), "content-disposition": `attachment; filename="muse-yedek-${id}.zip"` } });
  }

  async upload(buffer, by) {
    if (!this.bucket) throw err("backup_not_configured", 503);
    if (running(this.get("job")) || this.uploading) throw err("backup_busy", 409);
    if (buffer.byteLength > MAX_UPLOAD) throw err("body_too_large", 413);
    const now = Date.now(), { id } = this.clock(now);
    this.uploading = id;
    try {
      const entries = unzip(buffer), read = Object.fromEntries(entries), files = [], photos = [];
      let was; try { was = JSON.parse(new TextDecoder().decode(await read["bilgi.json"]())); } catch { throw err("invalid_backup"); }
      if (!Number.isFinite(was.ts)) throw err("invalid_backup");
      for (const [name, open] of entries) {
        const photo = name.match(PHOTO);
        if (FILE.test(name)) files.push(await this.put(id, name.slice(0, -6), await open()));
        else if (photo) photos.push(await this.putPhoto(photo[1], await open()));
      }
      if (!files.length) throw err("invalid_backup");
      const n = (key) => Number(was[key]) || 0;
      return { item: await this.finish({ id, ts: was.ts, added: now, kind: "upload", by, files, photos, counts: { orders: n("orders"), products: n("products"), cards: n("cards"), users: n("users") } }) };
    } finally { this.uploading = ""; }
  }
}

const backups = (env) => env.BACKUP.get(env.BACKUP.idFromName("main"));
export const callBackup = (env, op, body = {}) => backups(env).fetch(`https://backup/${op}`, { method: "POST", body: JSON.stringify(body) });
export const backupZip = (env, id, all) => backups(env).fetch(`https://backup/zip?id=${encodeURIComponent(id)}${all ? "&all" : ""}`);
export const uploadBackup = (env, body, by) => backups(env).fetch("https://backup/upload", { method: "POST", headers: { "x-by": encodeURIComponent(by) }, body });

/** index.js > scheduled */
export async function nightlyBackup(env) {
  if (!env.BACKUP || !env.BACKUPS) return;
  const res = await callBackup(env, "tick");
  if (!res.ok) console.error("backup-tick", res.status);
}
