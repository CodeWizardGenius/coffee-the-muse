#!/usr/bin/env node
/* =========================================================
   data/prices.csv → data/menu.json fiyat aktarımı
   Biçim: id,price  (price tam sayı TL; boşsa null kalır)
   Kullanım: node scripts/apply-prices.mjs [csv-yolu]
   ========================================================= */
import fs from "node:fs";
import path from "node:path";

const menuPath = "data/menu.json";
const csvPath = process.argv[2] || "data/prices.csv";

const fail = (message) => {
  console.error(`HATA: ${message}`);
  process.exit(1);
};

if (!fs.existsSync(menuPath)) fail(`${menuPath} bulunamadı.`);
if (!fs.existsSync(csvPath)) {
  fail(
    `${csvPath} bulunamadı. Dosyayı "id,price" başlığıyla ekleyin; fiyatlar değiştirilmedi.`
  );
}

const parseCsvLine = (line) => {
  const values = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        current += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ",") {
      values.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }

  values.push(current.trim());
  return values;
};

const menu = JSON.parse(fs.readFileSync(menuPath, "utf8"));
const items = new Map((menu.items || []).map((item) => [item.id, item]));
const csv = fs.readFileSync(csvPath, "utf8").replace(/^\uFEFF/, "");
const lines = csv.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));

if (!lines.length) fail(`${csvPath} boş.`);

const header = parseCsvLine(lines[0]).map((value) => value.toLowerCase());
if (header[0] !== "id" || header[1] !== "price") {
  fail('CSV başlığı "id,price" olmalı.');
}

const updates = [];
const unknown = [];
const invalid = [];
const seen = new Set();

for (let index = 1; index < lines.length; index += 1) {
  const [rawId, rawPrice] = parseCsvLine(lines[index]);
  const id = String(rawId || "").trim();
  const priceText = String(rawPrice ?? "").trim();

  if (!id) {
    invalid.push(`${index + 1}. satır: id boş`);
    continue;
  }
  if (seen.has(id)) {
    invalid.push(`${id}: birden fazla satır`);
    continue;
  }
  seen.add(id);

  if (!items.has(id)) {
    unknown.push(id);
    continue;
  }

  if (priceText === "") {
    updates.push({ id, price: null });
    continue;
  }

  if (!/^\d+$/.test(priceText) || Number(priceText) <= 0) {
    invalid.push(`${id}: fiyat pozitif tam sayı olmalı ("${priceText}")`);
    continue;
  }

  updates.push({ id, price: Number(priceText) });
}

const missing = (menu.items || [])
  .filter((item) => !seen.has(item.id))
  .map((item) => item.id);

if (unknown.length) {
  console.error(`Bilinmeyen id'ler (fiyat yazılmadı): ${unknown.join(", ")}`);
}
if (invalid.length) {
  console.error("Geçersiz satırlar:");
  invalid.forEach((value) => console.error(`- ${value}`));
}
if (missing.length) {
  console.warn(`CSV'de olmayan ürünler (fiyatları değişmedi): ${missing.join(", ")}`);
}

if (unknown.length || invalid.length) {
  fail("Hatalar düzeltilmeden menu.json değiştirilmedi.");
}

let nullable = 0;
for (const update of updates) {
  const item = items.get(update.id);
  item.price = update.price;
  if (update.price === null) nullable += 1;
}

const now = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
}).format(new Date());

menu.updated = now;
fs.writeFileSync(menuPath, `${JSON.stringify(menu, null, 2)}\n`);

console.log(`Tamam: ${updates.length} ürün işlendi (${nullable} boş/satışta değil).`);
console.log(`Güncellenen dosya: ${path.normalize(menuPath)}`);
