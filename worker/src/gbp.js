/* Google Business Profile: yorum cevapları ve yemek menüsü (business.manage kapsamı yeterli).
   GBP_CLIENT_ID / GBP_CLIENT_SECRET / GBP_REFRESH_TOKEN / GBP_LOCATION secret'ları gerekir.
   Yorumlar Business Profile Reviews API'den (v1alpha), menü Google My Business API'den (v4) gelir.
   GBP_QUOTA_PROJECT: OAuth istemcisi, API erişimi onaylı projeden farklıysa kotası kullanılacak proje. */
export const REVIEWS_API = "https://businessprofilereviews.googleapis.com/v1alpha";
const MENU_API = "https://mybusiness.googleapis.com/v4";
const LOCATION = /^accounts\/\d{1,30}\/locations\/\d{1,30}$/;
const REVIEW = /^locations\/\d{1,30}\/reviews\/[A-Za-z0-9_-]{1,200}$/;

/* accounts/…/locations/… → locations/… (Reviews API hesap numarası istemez) */
export const reviewLocation = (location) => location.slice(location.indexOf("locations/"));
export const gbpHeaders = (env, token) => {
  const project = String(env.GBP_QUOTA_PROJECT || "").trim();
  return { Authorization: `Bearer ${token}`, ...(project ? { "x-goog-user-project": project } : {}) };
};

export class GbpError extends Error {
  constructor(code, status = 502) { super(code); this.code = code; this.status = status; }
}

async function accessToken(env) {
  const id = String(env.GBP_CLIENT_ID || "").trim(), secret = String(env.GBP_CLIENT_SECRET || "").trim();
  const refresh = String(env.GBP_REFRESH_TOKEN || "").trim(), location = String(env.GBP_LOCATION || "").trim();
  if (!id || !secret || !refresh || !LOCATION.test(location)) throw new GbpError("google_not_configured", 503);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, refresh_token: refresh, grant_type: "refresh_token" }) });
  if (!res.ok) throw new GbpError("google_auth_failed");
  const { access_token } = await res.json();
  if (!access_token) throw new GbpError("google_auth_failed");
  return { token: access_token, location };
}

async function call(env, method, build, body) {
  const { token, location } = await accessToken(env);
  const res = await fetch(build(location), {
    method, headers: { ...gbpHeaders(env, token), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return {};
  let data = {}; try { data = await res.json(); } catch { /* boş */ }
  if (!res.ok) throw new GbpError(res.status === 400 ? "google_rejected" : res.status === 403 ? "google_forbidden" : res.status === 404 ? "google_not_found" : "google_error", res.status === 429 ? 429 : 502);
  return data;
}

/* Google çeviriyi iki biçimde ekler: "(Translated by Google) … (Original) …" ya da
   "… (Translated by Google) …". Yalnızca yazarın kendi metni kalır. */
export const cleanGbpText = (value) => {
  const text = String(value || "");
  const original = text.indexOf("(Original)");
  if (original !== -1) return text.slice(original + 10).trim();
  const translated = text.indexOf("(Translated by Google)");
  return (translated > 0 ? text.slice(0, translated) : text.replace("(Translated by Google)", "")).trim();
};

/* Herkese açık GET /reviews önbelleği: cevap yazılınca/silinince temizlenir ki site beklemesin. */
export const reviewsCacheKey = () => new Request("https://reviews-cache.invalid/v5");
export const purgeReviewsCache = async () => {
  try { await caches.default.delete(reviewsCacheKey()); } catch { /* önbellek yoksa sorun değil */ }
};

const httpsUrl = (value) => (/^https:\/\//.test(String(value || "")) ? String(value) : "");

function toReview(r) {
  const reply = r.reviewReply;
  const state = String(reply?.reviewReplyState || "");
  return {
    id: String(r.name || ""), author: String(r.reviewer?.displayName || "Google kullanıcısı").slice(0, 80),
    photo: httpsUrl(r.reviewer?.profilePhotoUri), url: httpsUrl(r.reviewReplyUrl),
    media: (Array.isArray(r.reviewMediaItems) ? r.reviewMediaItems : [])
      .map((m) => ({ thumb: httpsUrl(m.thumbnailUrl), video: httpsUrl(m.videoUrl) })).filter((m) => m.thumb).slice(0, 12),
    rating: Number(r.starRating) || 0, text: cleanGbpText(r.comment).slice(0, 4096), time: String(r.createTime || ""),
    reply: reply?.comment ? {
      text: cleanGbpText(reply.comment).slice(0, 4096), time: String(reply.updateTime || ""),
      // Google cevapları yayınlamadan önce denetler: pending | rejected | approved
      state: state === "PENDING" ? "pending" : state === "REJECTED" ? "rejected" : "approved",
      violation: state === "REJECTED" ? String(reply.policyViolation || "") : "" } : null };
}

/* Google sayfa başına en çok 50 yorum verir; maxPages kadar sayfa art arda okunur. */
export async function listReviews(env, maxPages = 1) {
  const readPages = async () => {
    const reviews = []; let total = null, pageToken = "";
    for (let page = 0; page < maxPages; page += 1) {
      const next = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
      const data = await call(env, "GET", (l) => `${REVIEWS_API}/${reviewLocation(l)}/reviews?pageSize=50&orderBy=updateTime%20desc${next}`);
      if (Array.isArray(data.reviews)) reviews.push(...data.reviews);
      total = Number(data.totalSize) || total;
      pageToken = String(data.nextPageToken || "");
      if (!pageToken) break;
    }
    return { reviews, total };
  };
  const [{ reviews, total }, summary] = await Promise.all([
    readPages(),
    call(env, "GET", (l) => `${REVIEWS_API}/${reviewLocation(l)}/reviewSummary`).catch(() => ({}))]);
  return { rating: Number(summary.averageRating) || null, count: total, reviews: reviews.map(toReview) };
}

export async function setReply(env, reviewName, comment) {
  if (!REVIEW.test(reviewName)) throw new GbpError("invalid_review", 400);
  const text = String(comment || "").trim();
  if (!text || text.length > 4000) throw new GbpError("invalid_comment", 400);
  await call(env, "PATCH", () => `${REVIEWS_API}/${reviewName}/reply`, { comment: text });
}

export async function deleteReply(env, reviewName) {
  if (!REVIEW.test(reviewName)) throw new GbpError("invalid_review", 400);
  await call(env, "DELETE", () => `${REVIEWS_API}/${reviewName}/reply`);
}

/* Alan sırasından bağımsız özet: menü ekranda açıkken başka yerden değişti mi? */
const canonical = (v) => Array.isArray(v) ? v.map(canonical)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
async function menuVersion(menus) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(canonical(menus || []))));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const withVersion = async (menus) => ({ menu: { menus: menus || [] }, version: await menuVersion(menus) });

const readMenu = (env) => call(env, "GET", (l) => `${MENU_API}/${l}/foodMenus`);
const writeMenu = (env, menus) => call(env, "PATCH", (l) => `${MENU_API}/${l}/foodMenus?updateMask=menus`, { menus });

export const getMenu = async (env) => withVersion((await readMenu(env)).menus);

/* Uygulamada düzenlenen menüyü denetler. Fotoğraf, alerjen, seçenek gibi diğer Google alanlarına dokunmaz;
   Google boş bölüm kabul etmediği için ürünsüz kategoriler atılır. */
export function cleanMenus(menus) {
  const invalid = () => new GbpError("invalid_menu", 400);
  const list = (v, max) => { if (!Array.isArray(v) || v.length > max) throw invalid(); return v; };
  const labels = (v) => {
    for (const l of list(v, 50)) {
      const name = l?.displayName;
      if (typeof name !== "string" || !name.trim() || name.length > 140) throw invalid();
      if (l.description != null && (typeof l.description !== "string" || l.description.length > 1000)) throw invalid();
    }
    if (!v.length) throw invalid();
  };
  const price = (p) => {
    if (p == null) return;
    if (!/^[A-Z]{3}$/.test(p.currencyCode || "") || !/^\d{1,7}$/.test(String(p.units ?? "0"))) throw invalid();
    if (!Number.isInteger(p.nanos ?? 0) || (p.nanos ?? 0) < 0 || (p.nanos ?? 0) > 999999999) throw invalid();
  };
  return list(menus, 20).map((m) => {
    labels(m?.labels);
    const sections = list(m.sections ?? [], 100).map((s) => {
      labels(s?.labels);
      for (const i of list(s.items ?? [], 500)) { labels(i?.labels); price(i.attributes?.price); }
      return s;
    }).filter((s) => s.items?.length);
    return { ...m, sections };
  }).filter((m) => m.sections.length);
}

/* Müşterinin gördüğü bilgiler (kategori, ad, açıklama, fiyat). Google'ın kendi eklediği alanlar farka sayılmaz. */
const visibleItems = (menus) => (menus || []).flatMap((m) => (m.sections || []).flatMap((s) => (s.items || []).map((i) => {
  const text = (x) => [x.labels?.[0]?.displayName, x.labels?.[0]?.description].map((v) => String(v || "").trim());
  const p = i.attributes?.price;
  return { name: text(i)[0], key: JSON.stringify([text(s)[0], ...text(i), p ? [p.currencyCode, Number(p.units || 0), p.nanos || 0] : null]) };
})));
/* Gönderilenle Google'da duran arasında farklı kalan ürünlerin adları */
export function menuDiff(sent, stored) {
  const extra = (a, b) => { const left = visibleItems(b).map((i) => i.key);
    return visibleItems(a).filter((i) => { const at = left.indexOf(i.key); if (at >= 0) left.splice(at, 1); return at < 0; }).map((i) => i.name); };
  return [...new Set([...extra(sent, stored), ...extra(stored, sent)])];
}

/* base: ekranın açıldığı andaki sürüm. Google'daki menü o zamandan beri değiştiyse üzerine yazılmaz (force hariç). */
export async function saveMenu(env, { menus, base, force }) {
  const clean = cleanMenus(menus);
  if (!force && (await getMenu(env)).version !== base) throw new GbpError("google_menu_changed", 409);
  const saved = await writeMenu(env, clean);
  // Yazma yanıtı kanıt sayılmaz: menü Google'dan yeniden okunur. Hemen yansımadıysa bir kez daha bakılır.
  let stored = null, unsaved = null;
  for (const wait of [0, 2000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try { stored = (await readMenu(env)).menus || []; } catch { continue; }
    unsaved = menuDiff(clean, stored);
    if (!unsaved.length) break;
  }
  // unsaved: null = geri okunamadı, [] = doğrulandı, [adlar] = Google'da farklı duran ürünler
  return { ...(await withVersion(stored ?? saved.menus ?? clean)), items: countItems(clean), unsaved };
}
const countItems = (menus) => menus.reduce((n, m) => n + m.sections.reduce((k, s) => k + s.items.length, 0), 0);

/* Site menüsü (data/menu.json biçimi) → Google yemek menüsü */
export function toGoogleMenu(menu) {
  const cats = [...(menu.categories || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const label = (displayName, description) => ({ displayName: String(displayName).slice(0, 140), ...(description ? { description: String(description).slice(0, 1000) } : {}), languageCode: "tr" });
  const sections = cats.map((c) => ({
    labels: [label(c.name, c.description)],
    items: (menu.items || []).filter((i) => i.category === c.id && i.available !== false).map((i) => ({
      labels: [label(i.name, i.description)],
      attributes: i.price == null ? {} : { price: { currencyCode: menu.currency || "TRY", units: String(Math.floor(i.price)), nanos: Math.round((i.price % 1) * 1e9) } } })) }))
    .filter((s) => s.items.length);
  return { menus: [{ labels: [label("Menü")], sections }] };
}

export async function pushMenu(env, menu) {
  const body = toGoogleMenu(menu);
  if (!body.menus[0].sections.length) throw new GbpError("empty_menu", 400);
  await writeMenu(env, body.menus);
  return { sections: body.menus[0].sections.length, items: countItems(body.menus) };
}
