#!/usr/bin/env node
/* =========================================================
   data/site.json → statik adres/saat + index JSON-LD + geo meta + sitemap
   Kullanım: node scripts/render-seo.mjs
   ========================================================= */
import fs from "node:fs";

const site = JSON.parse(fs.readFileSync("data/site.json", "utf8"));
const siteUrl = "https://codewizardgenius.github.io/coffee-the-muse/";
const menuUrl = `${siteUrl}menu.html`;

const dayNames = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday"
};
const dayOrder = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const dayShort = {
  monday: "Pzt",
  tuesday: "Sal",
  wednesday: "Çar",
  thursday: "Per",
  friday: "Cum",
  saturday: "Cmt",
  sunday: "Paz"
};

const escapeHtml = (value = "") =>
  String(value).replace(/[&<>"']/g, (character) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
  });

const clock = (value) => (value === "24:00" ? "00:00" : value);

const hoursText = (() => {
  const groups = [];
  for (const day of dayOrder) {
    const value = site.hours?.[day];
    const label = value?.open && value?.close ? `${clock(value.open)}–${clock(value.close)}` : "Kapalı";
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.days.push(day);
    else groups.push({ label, days: [day] });
  }
  if (!groups.length) return "";
  if (groups.length === 1 && groups[0].days.length === 7) return `Her gün ${groups[0].label}`;
  return groups
    .map((group) =>
      group.days.length === 1
        ? `${dayShort[group.days[0]]} ${group.label}`
        : `${dayShort[group.days[0]]}–${dayShort[group.days[group.days.length - 1]]} ${group.label}`
    )
    .join(" · ");
})();

const addressText = (() => {
  const city = [site.address?.postalCode, site.address?.locality].filter(Boolean).join(" ");
  const line = site.address?.region ? `${city}/${site.address.region}` : city;
  return `${site.address?.street ? `${escapeHtml(site.address.street)}<br>` : ""}${escapeHtml(line)}`;
})();

const hoursGroups = new Map();
for (const [day, value] of Object.entries(site.hours || {})) {
  if (!value?.open || !value?.close) continue;
  const key = `${value.open}|${value.close}`;
  if (!hoursGroups.has(key)) hoursGroups.set(key, []);
  hoursGroups.get(key).push(dayNames[day]);
}

const openingHoursSpecification = Array.from(hoursGroups.entries()).map(([key, days]) => {
  const [opens, closes] = key.split("|");
  return {
    "@type": "OpeningHoursSpecification",
    dayOfWeek: days,
    opens,
    closes: closes === "24:00" ? "00:00" : closes
  };
});

const latitude = Number(site.coordinates?.latitude);
const longitude = Number(site.coordinates?.longitude);
const phone = String(site.phone || "").trim();

const directionsParams = new URLSearchParams({
  api: "1",
  destination: `${latitude},${longitude}`
});
if (site.placeId) directionsParams.set("destination_place_id", site.placeId);
const directionsUrl = `https://www.google.com/maps/dir/?${directionsParams.toString()}`;

const schema = {
  "@context": "https://schema.org",
  "@type": "CafeOrCoffeeShop",
  "@id": `${siteUrl}#cafe`,
  name: site.name,
  alternateName: `${site.name} Muratlı`,
  description: site.description,
  url: siteUrl,
  image: `${siteUrl}assets/img/og-image.jpg`,
  logo: `${siteUrl}assets/icons/icon-512.png`,
  servesCuisine: ["Kahve", "Tatlı"],
  address: {
    "@type": "PostalAddress",
    ...(site.address?.street ? { streetAddress: site.address.street } : {}),
    addressLocality: site.address?.locality || "Muratlı",
    addressRegion: site.address?.region || "Tekirdağ",
    ...(site.address?.postalCode ? { postalCode: site.address.postalCode } : {}),
    addressCountry: site.address?.country || "TR"
  },
  ...(phone ? { telephone: phone } : {}),
  ...(Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { geo: { "@type": "GeoCoordinates", latitude, longitude } }
    : {}),
  ...(openingHoursSpecification.length ? { openingHoursSpecification } : {}),
  ...(site.instagram ? { sameAs: [site.instagram] } : {}),
  ...(site.googleMapsUrl ? { hasMap: site.googleMapsUrl } : {}),
  hasMenu: menuUrl,
  menu: menuUrl,
  areaServed: { "@type": "City", name: "Muratlı" }
};

const geoMeta = [
  '<meta name="geo.region" content="TR-59">',
  `<meta name="geo.placename" content="${escapeHtml(site.address?.locality || "Muratlı")}">`,
  Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `<meta name="geo.position" content="${latitude};${longitude}">`
    : "",
  Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `<meta name="ICBM" content="${latitude}, ${longitude}">`
    : "",
  Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `<meta property="place:location:latitude" content="${String(latitude)}">`
    : "",
  Number.isFinite(latitude) && Number.isFinite(longitude)
    ? `<meta property="place:location:longitude" content="${String(longitude)}">`
    : ""
]
  .filter(Boolean)
  .join("\n  ");

const replace = (html, start, end, content) => {
  const pattern = new RegExp(`${start}[\\s\\S]*?${end}`);
  if (!pattern.test(html)) throw new Error(`${start} ... ${end} işaretleri bulunamadı`);
  return html.replace(pattern, `${start}\n${content}\n${end}`);
};

const fillSiteFields = (html, attr, content) => {
  const pattern = new RegExp(`(<([a-z0-9-]+)[^>]*data-site-${attr}[^>]*>)[\\s\\S]*?(</\\2>)`, "gi");
  return html.replace(pattern, (match, open, tag, close) => `${open}${content}${close}`);
};

for (const file of ["index.html", "menu.html"]) {
  let html = fs.readFileSync(file, "utf8");
  html = fillSiteFields(html, "address", addressText);
  html = fillSiteFields(html, "hours", escapeHtml(hoursText));
  // Yol tarifi linkleri site.json koordinat + place_id'sinden üretilir.
  html = html.replace(
    /(<a[^>]*data-site-maps[^>]*?href=")[^"]*(")/g,
    `$1${escapeHtml(directionsUrl)}$2`
  );

  if (file === "index.html") {
    html = replace(html, "<!-- GEO-META:START -->", "<!-- GEO-META:END -->", `  ${geoMeta}`);
    html = replace(
      html,
      "<!-- SEO-SCHEMA:START -->",
      "<!-- SEO-SCHEMA:END -->",
      `  <script type="application/ld+json">\n${JSON.stringify(schema, null, 2)}\n  </script>`
    );
  }

  fs.writeFileSync(file, html.replace(/[ \t]+$/gm, ""));
}

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: site.timezone || "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
}).format(new Date());
const sitemap = fs
  .readFileSync("sitemap.xml", "utf8")
  .replace(/<lastmod>[^<]+<\/lastmod>/g, `<lastmod>${today}</lastmod>`);
fs.writeFileSync("sitemap.xml", sitemap);

console.log("Statik adres/saat, index JSON-LD, geo meta ve sitemap.xml güncellendi.");
