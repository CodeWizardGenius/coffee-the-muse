/* =========================================================
   Coffee The Muse — Cihaz raporu
   - Bilgisayarlar (admin/electron/device.cjs) ve telefon sürümü (admin/src/lib/deviceInfo.ts) açılışta ve 5 dakikada bir
     durumunu yollar. Cihazlar sayfası açıkken istenir (ask): açık ekranlar 10 saniyede bir sorduğu masa çağrılarının yanıtında görür
   - DeviceStore: AdminDO içindeki tablolar. Ölçümler ve hatalar 30 gün saklanır
   - Günlük özet ve acil uyarılar WhatsApp'a gider (checkDevices, cron); yalnızca bilgisayarlar için
   ========================================================= */
import { dayKey } from "./crypto.js";
import { callAdmin, sendWhatsApp, whatsappReady } from "./notify.js";

const KEEP_MS = 30 * 86400000;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;
const MAX_DEVICES = 200;
const DIGEST_HOUR = 10; // günlük özet bu saatten sonra, bir kez
const LIVE_MS = 7 * 60000; // 5 dakikada bir haber gelir
const LIVE_OLD_MS = 20 * 60000; // 0.1.29 ve öncesi: 15 dakikada bir
const SAMPLE_MS = 10 * 60000;
const WEB_KEEP_MS = 90 * DAY_MS; // tarayıcı verisi silinince telefon yeni bir cihaz olarak gelir, eskisi listede kalmasın
const ASK_MS = 30000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** crash: uygulama ya da ekranı çöktü, hang: dondu, part: yardımcı süreç, ui: ekrandaki kod hatası */
const ERROR_TYPES = ["crash", "hang", "part", "ui"];

const err = (code, status = 400) => Object.assign(new Error(code), { code, status });
const text = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const num = (value, max) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null);
const gb = (mb) => `${(mb / 1024).toLocaleString("tr-TR", { maximumFractionDigits: mb < 10240 ? 1 : 0 })} GB`;
const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};

const MAC = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const IP = /^[0-9a-f.:]{3,45}$/i;
const one = (value, list) => (list.includes(value) ? value : null);
/** Ayrıntılar tek sütunda durur (JSON). Cihazın veremediği değer null'dır, ekranda "Desteklenmiyor" görünür. */
const infoOf = (i, role) => (i && typeof i === "object" ? {
  source: one(i.source, ["app", "web"]), kind: one(i.kind, ["desktop", "laptop", "tablet", "phone"]), role,
  model: text(i.model, 80) || null, browser: text(i.browser, 60) || null, arch: text(i.arch, 20) || null, screen: text(i.screen, 40) || null,
  realCores: num(i.realCores, 512), ramAbout: i.ramAbout === true, upMin: num(i.upMin, 1e7), ramFree: num(i.ramFree, 1e8), cpuNow: num(i.cpuNow, 100),
  battery: i.battery === "none" ? "none" : num(i.battery, 100), charging: typeof i.charging === "boolean" ? i.charging : null,
  localIp: IP.test(i.localIp) ? i.localIp : null, mac: MAC.test(i.mac) ? i.mac.toUpperCase() : null, adapter: text(i.adapter, 80) || null,
  net: one(i.net, ["wifi", "ethernet", "cellular"]), speed: num(i.speed, 1e6), latency: num(i.latency, 60000)
} : null);

/** urgent: günlük özeti beklemeden haber verilir. */
function problemsOf(d, newest) {
  const list = [];
  if (d.disk_free !== null && d.disk_total && (d.disk_free < 5120 || d.disk_free / d.disk_total < 0.05)) list.push({ key: "disk", urgent: true, text: `Disk dolmak üzere: ${gb(d.disk_free)} boş` });
  if (d.hour.n >= 3 && d.hour.ram >= 92) list.push({ key: "ram", urgent: true, text: `Bellek dolu: son bir saat ortalaması %${d.hour.ram}` });
  if (d.hour.n >= 3 && d.hour.cpu >= 90) list.push({ key: "cpu", urgent: true, text: `İşlemci sürekli dolu: son bir saat ortalaması %${d.hour.cpu}` });
  if (d.recent.crash) list.push({ key: "crash", urgent: true, text: `Uygulama son 24 saatte ${d.recent.crash} kez çöktü` });
  if (d.recent.hang) list.push({ key: "hang", urgent: false, text: `Uygulama son 24 saatte ${d.recent.hang} kez dondu` });
  if (d.start_ms > 60000) list.push({ key: "start", urgent: false, text: `Uygulama geç açıldı: ${Math.round(d.start_ms / 1000)} saniye` });
  if (older(d.version, newest)) list.push({ key: "version", urgent: false, text: `Eski sürüm: ${d.version} (yenisi ${newest})` });
  return list;
}

export class DeviceStore {
  constructor(sql, env) {
    this.sql = sql;
    this.timeZone = env.TIME_ZONE || "Europe/Istanbul";
    this.purged = 0;
    sql.exec(`
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, os TEXT NOT NULL, bits INTEGER, cpu TEXT NOT NULL, cores INTEGER, ram INTEGER,
        version TEXT NOT NULL, user_name TEXT NOT NULL, started_at INTEGER NOT NULL, start_ms INTEGER,
        disk_free INTEGER, disk_total INTEGER, ram_pct INTEGER, cpu_pct INTEGER, app_mb INTEGER, pc_hours INTEGER,
        first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS device_samples (
        device_id TEXT NOT NULL, ts INTEGER NOT NULL, ram_pct INTEGER, cpu_pct INTEGER, app_mb INTEGER,
        PRIMARY KEY (device_id, ts)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS device_errors (
        id TEXT PRIMARY KEY, device_id TEXT NOT NULL, ts INTEGER NOT NULL, type TEXT NOT NULL, message TEXT NOT NULL, count INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS device_errors_ts ON device_errors (device_id, ts);
    `);
    // 0.1.30: ayrıntılı donanım ve ağ bilgisi, telefonlar
    if (!sql.exec("PRAGMA table_info(devices)").toArray().some((c) => c.name === "info")) {
      sql.exec("ALTER TABLE devices ADD COLUMN info TEXT");
      sql.exec("ALTER TABLE devices ADD COLUMN ip TEXT NOT NULL DEFAULT ''"); // internete çıktığı adres; cihaz değil sunucu yazar
    }
    this.askedAt = 0;
  }

  ask() { this.askedAt = Date.now(); }
  get asked() { return Date.now() - this.askedAt < ASK_MS; }

  /** Aynı hata numarası yeniden gelirse sayısı güncellenir: yanıt yolda kaybolsa da iki kez yazılmaz. */
  report(b, userName, role, ip) {
    const id = String(b.id || "").toLowerCase();
    if (!UUID.test(id) || !text(b.version, 20)) throw err("invalid_body");
    const known = this.sql.exec("SELECT 1 FROM devices WHERE id = ?", id).toArray().length;
    if (!known && this.sql.exec("SELECT COUNT(*) AS c FROM devices").one().c >= MAX_DEVICES) throw err("device_limit", 409);
    const now = Date.now();
    const info = infoOf(b.info, role), web = info?.source === "web";
    const ago = num(b.startedAgo, 400 * DAY_MS) ?? 0; // bilgisayarın saati yanlış olabilir, süre gelir
    this.sql.exec(`INSERT INTO devices (id, name, os, bits, cpu, cores, ram, version, user_name, started_at, start_ms, disk_free, disk_total, ram_pct, cpu_pct, app_mb, pc_hours, first_seen, last_seen, info, ip)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET
        name = excluded.name, os = excluded.os, bits = excluded.bits, cpu = excluded.cpu, cores = excluded.cores, ram = excluded.ram, version = excluded.version,
        user_name = excluded.user_name, started_at = excluded.started_at, start_ms = excluded.start_ms, disk_free = excluded.disk_free, disk_total = excluded.disk_total,
        ram_pct = excluded.ram_pct, cpu_pct = excluded.cpu_pct, app_mb = excluded.app_mb, pc_hours = excluded.pc_hours, last_seen = excluded.last_seen,
        info = excluded.info, ip = excluded.ip`,
      id, text(b.name, 60) || "Bilgisayar", text(b.os, 80), num(b.bits, 128), text(b.cpu, 80), num(b.cores, 512), num(b.ram, 1e8), text(b.version, 20), text(userName, 80),
      now - ago, num(b.startMs, HOUR_MS), num(b.diskFree, 1e10), num(b.diskTotal, 1e10), num(b.ramPct, 100), num(b.cpuPct, 100), num(b.appMb, 1e7), num(b.pcHours, 1e6), now, now, info && JSON.stringify(info), IP.test(ip) ? ip : "");
    const last = this.sql.exec("SELECT MAX(ts) AS ts FROM device_samples WHERE device_id = ?", id).one().ts;
    if (!web && now - last >= SAMPLE_MS) this.sql.exec("INSERT OR REPLACE INTO device_samples (device_id, ts, ram_pct, cpu_pct, app_mb) VALUES (?, ?, ?, ?, ?)", id, now, num(b.ramPct, 100), num(b.cpuPct, 100), num(b.appMb, 1e7));
    for (const e of (Array.isArray(b.errors) ? b.errors : []).slice(0, 20)) {
      if (!UUID.test(String(e?.id || "")) || !ERROR_TYPES.includes(e.type)) continue;
      this.sql.exec(`INSERT INTO device_errors (id, device_id, ts, type, message, count) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET ts = excluded.ts, count = excluded.count WHERE device_id = excluded.device_id`,
        e.id, id, now - (num(e.ago, KEEP_MS) ?? 0), e.type, text(e.message, 200), num(e.count, 100000) || 1);
    }
    if (now - this.purged < DAY_MS) return;
    this.purged = now;
    this.sql.exec("DELETE FROM device_samples WHERE ts < ?", now - KEEP_MS);
    this.sql.exec("DELETE FROM device_errors WHERE ts < ?", now - KEEP_MS);
    this.sql.exec("DELETE FROM devices WHERE last_seen < ? AND info LIKE '%\"source\":\"web\"%'", now - WEB_KEEP_MS);
  }

  /** full: son 7 günün günlük ortalamaları ve hata listesi de gelir (Cihazlar sayfası). */
  list(full) {
    const now = Date.now();
    const rows = this.sql.exec("SELECT * FROM devices ORDER BY last_seen DESC").toArray().map((d) => ({ ...d, info: d.info ? JSON.parse(d.info) : null }));
    const web = (d) => d.info?.source === "web"; // telefon sürümü bilgisayarlardan önce yenilenir
    const newest = rows.reduce((v, d) => (!web(d) && now - d.last_seen < 7 * DAY_MS && older(v, d.version) ? d.version : v), "0");
    return rows.map((d) => {
      const h = this.sql.exec("SELECT COUNT(*) AS n, ROUND(AVG(ram_pct)) AS ram, ROUND(AVG(cpu_pct)) AS cpu FROM device_samples WHERE device_id = ? AND ts >= ?", d.id, now - HOUR_MS).one();
      const recent = {};
      for (const e of this.sql.exec("SELECT type, SUM(count) AS c FROM device_errors WHERE device_id = ? AND ts >= ? GROUP BY type", d.id, now - DAY_MS)) recent[e.type] = e.c;
      const device = { ...d, live: now - d.last_seen < (d.info ? LIVE_MS : LIVE_OLD_MS), hour: h, recent };
      device.problems = web(d) ? [] : problemsOf(device, newest);
      if (full) {
        device.errors = this.sql.exec("SELECT id, ts, type, message, count FROM device_errors WHERE device_id = ? ORDER BY ts DESC LIMIT 20", d.id).toArray();
        device.days = this.days(d.id, now);
      }
      return device;
    });
  }

  days(id, now) {
    const days = new Map();
    for (const s of this.sql.exec("SELECT ts, ram_pct, cpu_pct, app_mb FROM device_samples WHERE device_id = ? AND ts >= ? ORDER BY ts DESC", id, now - 7 * DAY_MS)) {
      const key = dayKey(new Date(s.ts), this.timeZone);
      const d = days.get(key) ?? { day: key, n: 0, ram: 0, cpu: 0, app: 0 };
      d.n += 1; d.ram += s.ram_pct ?? 0; d.cpu += s.cpu_pct ?? 0; d.app = Math.max(d.app, s.app_mb ?? 0);
      days.set(key, d);
    }
    return [...days.values()].map((d) => ({ day: d.day, reports: d.n, ram: Math.round(d.ram / d.n), cpu: Math.round(d.cpu / d.n), app: d.app }));
  }

  forget(id) {
    const row = this.sql.exec("SELECT name FROM devices WHERE id = ?", String(id || "")).toArray()[0];
    if (!row) throw err("not_found", 404);
    for (const table of ["device_samples", "device_errors"]) this.sql.exec(`DELETE FROM ${table} WHERE device_id = ?`, id);
    this.sql.exec("DELETE FROM devices WHERE id = ?", id);
    return row.name;
  }
}

/** Son 24 saatte açılmış bilgisayarların kısa özeti; hiçbiri açılmadıysa null. Sorunlu olanlar başta. */
export function deviceSummary(devices, now = Date.now()) {
  const seen = devices.filter((d) => d.info?.source !== "web" && now - d.last_seen < DAY_MS).sort((a, b) => b.problems.length - a.problems.length);
  if (!seen.length) return null;
  const bad = seen.filter((d) => d.problems.length).length;
  const line = (d) => `${d.name}: ${d.problems.length ? d.problems.map((p) => p.text).join(", ")
    : [`sürüm ${d.version}`, d.ram_pct !== null && `bellek %${d.ram_pct}`, d.disk_free !== null && `disk ${gb(d.disk_free)} boş`].filter(Boolean).join(", ")}`;
  return { title: "Günlük cihaz özeti", text: `${bad ? `${bad} bilgisayarda sorun var.` : seen.length > 1 ? `${seen.length} bilgisayar, sorun yok.` : "Sorun yok."} ${seen.map(line).join(". ")}.` };
}

/* Cron: her 15 dakikada. Aynı gün aynı uyarı ve özet bir kez gider; gönderilemezse sonraki turda yeniden denenir. */
export async function checkDevices(env, now = Date.now()) {
  if (!env.ADMIN || !whatsappReady(env)) return;
  const zone = env.TIME_ZONE || "Europe/Istanbul";
  const day = dayKey(new Date(now), zone);
  const { devices } = await callAdmin(env, "deviceList");
  const once = async (ref, title, text) => {
    if ((await callAdmin(env, "notifySent", { ref })).sent) return;
    try { await sendWhatsApp(env, { kind: "devices", ref, title, text }); } catch { /* sonraki turda tekrar denenir */ }
  };
  for (const d of devices) if (d.live) for (const p of d.problems) if (p.urgent) await once(`alert:${d.id}:${p.key}:${day}`, `Bilgisayar uyarısı: ${d.name}`, p.text);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date(now)));
  const summary = hour >= DIGEST_HOUR ? deviceSummary(devices, now) : null;
  if (summary) await once(`digest:${day}`, summary.title, summary.text);
}
