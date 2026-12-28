#!/usr/bin/env node
/* =========================================================
   Yayındaki Site Menüsü → data/menu.json (yedek) ve menu.html
   Kullanım: npm run sync-menu
   Fiyat yazılmaz: kasada değişince yedekte eski fiyat kalmasın. Site fiyatı sunucudan okur,
   sunucuya ulaşamazsa "Fiyat için sorunuz" yazar.
   ========================================================= */
import fs from "node:fs";

const base = process.env.MUSE_WORKER_URL || fs.readFileSync("assets/js/config.js", "utf8").match(/workerUrl: "([^"]+)"/)[1];
const response = await fetch(`${base}/content/menu`);
const menu = response.ok ? (await response.json()).content : null;
if (!menu?.items?.length || !menu.categories?.length) {
  console.error("HATA: Yayında menü bulunamadı, dosyalar değiştirilmedi.");
  process.exit(1);
}

const { _todo, ...rest } = menu;
const items = menu.items.map(({ sizes, ...item }) => ({ ...item, price: null, available: true }));
const updated = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
fs.writeFileSync("data/menu.json", `${JSON.stringify({ ...rest, updated, items }, null, 2)}\n`);
await import("./render-menu.mjs");
