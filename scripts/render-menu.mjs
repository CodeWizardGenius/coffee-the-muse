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
  })[item.temperature];

const temperatureIcon = (value) => {
  if (value === "soguk") {
    return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M8.5 4.5 12 8l3.5-3.5M8.5 19.5 12 16l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  }
  if (value === "karisik") {
    return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5c-2.2 2.5 2.2 3.3 0 5.8M12 4c-2.2 2.5 2.2 3.3 0 5.8M16 5c-2.2 2.5 2.2 3.3 0 5.8M4 15h16M6 12h12v5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  if (value === "tatli") {
    return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 19h14M6 9h12v7H6zM8 9V6h8v3M9 12.5h.01M12 12.5h.01M15 12.5h.01" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3c-2 2.4 2 3.2 0 5.6M12 2c-2 2.4 2 3.2 0 5.6M16 3c-2 2.4 2 3.2 0 5.6M5 11h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
};

// Alan yoksa bilgi girilmemiştir; site betiğiyle (assets/js/menu-data.js) aynı davranır.
const allergenChips = (allergens) =>
  !Array.isArray(allergens) ? '<span class="allergen-chip allergen-chip--ask">Alerjen için sorunuz</span>' : allergens
    .map((key) => {
      const labels = { sut: "Süt", gluten: "Gluten", yumurta: "Yumurta", kuruyemis: "Kuruyemiş" };
      const label = labels[key];
      if (!label) return "";
      return `<span class="allergen-chip" title="${escapeHtml(label)} içerir"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/></svg><span>${escapeHtml(label)}</span></span>`;
    })
    .join("");

const paragraph = (value) => (value ? `<p>${escapeHtml(value)}</p>` : "");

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
        const tempClass = temp?.className ? ` ${temp.className.replace("menu-card__tag", "menu-item__tag")}` : "";
        return `<article class="menu-item${soldOut ? " is-soldout" : ""}" id="item-${escapeHtml(item.id)}" ${Array.isArray(item.allergens) ? `data-allergens="${escapeHtml(item.allergens.join(" "))}"` : "data-allergens-unknown"} data-category="${escapeHtml(item.category)}">
          <div class="menu-item__main">
            <h3>${escapeHtml(item.name)} <span>${escapeHtml(item.portion || "")}</span></h3>
            ${paragraph(item.description)}
            ${allergenChips(item.allergens)}
            ${item.allergenNote ? `<p class="menu-item__note">${escapeHtml(item.allergenNote)}</p>` : ""}
          </div>
          <div class="menu-item__side">
            ${item.signature ? '<span class="menu-item__badge">Muse imzası</span>' : ""}
            ${temp ? `<span class="menu-item__tag${tempClass}">${temperatureIcon(item.temperature)}${temp.label}</span>` : ""}
            <span class="menu-item__price${price ? "" : " menu-item__price--ask"}">${escapeHtml(price || "Fiyat için sorunuz")}</span>
            ${soldOut ? '<span class="menu-item__soldout">Bugün yok</span>' : ""}
          </div>
        </article>`;
      })
      .join("\n            ");

    return `<div class="menu-category" id="${escapeHtml(category.id)}">
          <header class="menu-category__head">
            <span class="menu-category__num">${String(index + 1).padStart(2, "0")}</span>
            <h2>${escapeHtml(category.title || category.name)} <em>${escapeHtml(category.accent)}</em></h2>
            ${paragraph(category.description)}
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
    const dimensions = {
      "menu-espresso": [800, 1200],
      "menu-flatwhite": [800, 1200],
      "menu-filter": [800, 534],
      "menu-iced": [800, 534],
      "menu-cheesecake": [800, 534],
      "menu-croissant": [800, 640]
    }[(String(item.image || "").split("/").pop() || "").replace(/\.webp$/i, "")];
    const sizeAttributes = dimensions ? ` width="${dimensions[0]}" height="${dimensions[1]}"` : "";
    const image = item.image
      ? `<img src="${escapeHtml(item.image)}"${sizeAttributes} srcset="${escapeHtml(item.image)} 800w, ${escapeHtml(item.imageLarge || item.image)} 1400w" sizes="(min-width: 900px) 33vw, 100vw" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async">`
      : "";
    return `<article class="signature-card">
            <div class="signature-card__media">${image}</div>
            <div class="signature-card__body"><span>${String(index + 1).padStart(2, "0")}</span><h3>${escapeHtml(item.name)}</h3>${paragraph(item.description)}</div>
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
