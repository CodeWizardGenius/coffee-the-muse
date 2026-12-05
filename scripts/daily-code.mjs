// Coffee The Muse — loyalty.html günlük kodları (personel için)
// Kullanım: node scripts/daily-code.mjs [gün sayısı, varsayılan 7]
// Kod: SHA-256("YYYY-AA-GG|" + loyaltySalt) → ilk 4 bayt → mod 1.000.000 → 6 hane.
// assets/js/loyalty.js ile aynı hesaplamayı yapar.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const configPath = new URL("../assets/js/config.js", import.meta.url);
const config = await readFile(configPath, "utf8");
const salt = config.match(/loyaltySalt:\s*"([^"]*)"/)?.[1]?.trim();

if (!salt) {
  console.error("config.js içinde loyaltySalt boş. Önce bir değer girin.");
  process.exit(1);
}

const days = Math.min(62, Math.max(1, Number.parseInt(process.argv[2], 10) || 7));
const dateKey = (date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const label = (date) =>
  new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", day: "numeric", month: "long" }).format(date);

const code = (key) => {
  const digest = createHash("sha256").update(`${key}|${salt}`).digest();
  return String(digest.readUInt32BE(0) % 1000000).padStart(6, "0");
};

console.log("Coffee The Muse — günün kodları (Europe/Istanbul)\n");
for (let index = 0; index < days; index += 1) {
  const date = new Date(Date.now() + index * 86400000);
  const key = dateKey(date);
  console.log(`${key}  ${code(key)}  ${label(date)}${index === 0 ? "  ← bugün" : ""}`);
}
