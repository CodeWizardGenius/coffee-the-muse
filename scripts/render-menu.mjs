#!/usr/bin/env node
/* =========================================================
   data/menu.json → menü.html statik içerik + Menu JSON-LD
   Kullanım: node scripts/render-menu.mjs
   ========================================================= */
import fs from "node:fs";

const menu = JSON.parse(fs.readFileSync("data/menu.json", "utf8"));
const file = "menu.html";
const siteUrl = "https://codewizardgenius.github.io/coffee-the-muse/";

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
  });

const formatPrice = (price) => {
  if (price === null || price === undefined || price === "") return "";
  const number = Number(price);
  if (!Number.isFinite(number) || number <= 0) return "";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: menu.currency || "TRY",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(number);
};

const categories = (menu.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
const itemsFor = (categoryId) => (menu.items || []).filter((item) => item.category === categoryId);
const temperature = (item) =>
  ({
    sicak: { label: "Sıcak", className: "" },
    soguk: { label: "Soğuk", className: "menu-card__tag--cold" },
    tatli: { label: "Tatlı", className: "menu-card__tag--sweet" },
    karisik: { label: "Karışık", className: "menu-card__tag--mixed" }
  })[item.temperature] || { label: "Sıcak", className: "" };

const allergenChips = (allergens = []) =>
  allergens
    .map((key) => {
      const labels = { sut: "Süt", gluten: "Gluten", yumurta: "Yumurta", kuruyemis: "Kuruyemiş" };
      const label = labels[key];
      if (!label) return "";
      return `<span class="allergen-chip" title="${escapeHtml(label)} içerir"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/></svg><span>${escapeHtml(label)}</span></span>`;
    })
    .join("");

const nav = categories
  .map(
    (category) =>
      `<a href="#${escapeHtml(category.id)}" data-category-link>${escapeHtml(category.short || category.name)}</a>`
  )
  .join("\n        ");

const list = categories
  .map((category, index) => {
    const items = itemsFor(category.id)
      .map((item) => {
        const temp = temperature(item);
        const price = formatPrice(item.price);
        const soldOut = item.available === false;
        const tempClass = temp.className ? ` ${temp.className.replace("menu-card__tag", "menu-item__tag")}` : "";
        return `<article class="menu-item${soldOut ? " is-soldout" : ""}" id="item-${escapeHtml(item.id)}">
          <div class="menu-item__main">
            <h3>${escapeHtml(item.name)} <span>${escapeHtml(item.portion || "")}</span></h3>
            <p>${escapeHtml(item.description)}</p>
            ${allergenChips(item.allergens)}
            ${item.allergenNote ? `<p class="menu-item__note">${escapeHtml(item.allergenNote)}</p>` : ""}
          </div>
          <div class="menu-item__side">
            ${item.signature ? '<span class="menu-item__badge">Muse imzası</span>' : ""}
            <span class="menu-item__tag${tempClass}">${temp.label}</span>
            <span class="menu-item__price${price ? "" : " menu-item__price--ask"}">${escapeHtml(price || "Fiyat için sorunuz")}</span>
            ${soldOut ? '<span class="menu-item__soldout">Bugün yok</span>' : ""}
          </div>
        </article>`;
      })
      .join("\n            ");

    return `<div class="menu-category" id="${escapeHtml(category.id)}">
          <header class="menu-category__head">
            <span class="menu-category__num">${String(index + 1).padStart(2, "0")}</span>
            <h2>${escapeHtml(category.title)} <em>${escapeHtml(category.accent)}</em></h2>
            <p>${escapeHtml(category.description)}</p>
          </header>
          <div class="menu-items">
            ${items}
          </div>
        </div>`;
  })
  .join("\n        ");

const signatures = (menu.items || [])
  .filter((item) => item.signature)
  .map((item, index) => {
    const image = item.image
      ? `<img src="${escapeHtml(item.image)}" srcset="${escapeHtml(item.image)} 800w, ${escapeHtml(item.imageLarge || item.image)} 1400w" sizes="(min-width: 900px) 33vw, 100vw" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async">`
      : "";
    return `<article class="signature-card">
            <div class="signature-card__media">${image}</div>
            <div class="signature-card__body"><span>${String(index + 1).padStart(2, "0")}</span><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.description)}</p></div>
          </article>`;
  })
  .join("\n          ");

const menuSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Ana Sayfa", "item": siteUrl },
        { "@type": "ListItem", "position": 2, "name": "Menü", "item": `${siteUrl}menu.html` }
      ]
    },
    {
      "@type": "Menu",
      "@id": `${siteUrl}menu.html#menu`,
      "name": `${menu.name || "Coffee The Muse"} Menü`,
      "inLanguage": "tr",
      "url": `${siteUrl}menu.html`,
      "hasMenuSection": categories.map((category) => ({
        "@type": "MenuSection",
        "name": category.name,
        "hasMenuItem": itemsFor(category.id).map((item) => {
          const entry = {
            "@type": "MenuItem",
            "name": item.name,
            "description": item.description
          };
          if (Number(item.price) > 0) {
            entry.offers = {
              "@type": "Offer",
              "price": String(item.price),
              "priceCurrency": menu.currency || "TRY"
            };
          }
          return entry;
        })
      }))
    }
  ]
};

let html = fs.readFileSync(file, "utf8");
const replace = (start, end, content) => {
  const pattern = new RegExp(`${start}[\\s\\S]*?${end}`);
  if (!pattern.test(html)) throw new Error(`${start} ... ${end} işaretleri bulunamadı`);
  html = html.replace(pattern, `${start}\n${content}\n${end}`);
};

replace("<!-- MENU-NAV:START -->", "<!-- MENU-NAV:END -->", `        ${nav}`);
replace("<!-- MENU-LIST:START -->", "<!-- MENU-LIST:END -->", `        ${list}`);
replace("<!-- MENU-SIGNATURES:START -->", "<!-- MENU-SIGNATURES:END -->", `          ${signatures}`);
replace(
  "<!-- MENU-SCHEMA:START -->",
  "<!-- MENU-SCHEMA:END -->",
  `  <script type="application/ld+json">\n${JSON.stringify(menuSchema, null, 2)}\n  </script>`
);

fs.writeFileSync(file, html.replace(/[ \t]+$/gm, ""));
console.log(`Menü statik HTML ve JSON-LD güncellendi (${menu.items.length} ürün).`);
