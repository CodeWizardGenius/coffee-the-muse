/* Google Business Profile: yorum cevapları ve yemek menüsü (business.manage kapsamı yeterli).
   GBP_CLIENT_ID / GBP_CLIENT_SECRET / GBP_REFRESH_TOKEN / GBP_LOCATION secret'ları gerekir. */
const LOCATION = /^accounts\/\d{1,30}\/locations\/\d{1,30}$/;
const REVIEW = /^accounts\/\d{1,30}\/locations\/\d{1,30}\/reviews\/[A-Za-z0-9_-]{1,200}$/;
const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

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
  const res = await fetch(`https://mybusiness.googleapis.com/v4/${build(location)}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  if (res.status === 204) return {};
  let data = {}; try { data = await res.json(); } catch { /* boş */ }
  if (!res.ok) throw new GbpError(res.status === 403 ? "google_forbidden" : res.status === 404 ? "google_not_found" : "google_error", res.status === 429 ? 429 : 502);
  return data;
}

const clean = (v) => {
  let t = String(v || ""); const o = t.indexOf("(Original)");
  if (o !== -1) t = t.slice(o + 10); else t = t.replace(/^\(Translated by Google\)\s*/, "");
  return t.trim();
};

export async function listReviews(env) {
  const data = await call(env, "GET", (l) => `${l}/reviews?pageSize=50&orderBy=updateTime%20desc`);
  return {
    rating: Number(data.averageRating) || null, count: Number(data.totalReviewCount) || null,
    reviews: (Array.isArray(data.reviews) ? data.reviews : []).map((r) => ({
      id: String(r.name || ""), author: r.reviewer?.isAnonymous ? "Google kullanıcısı" : String(r.reviewer?.displayName || "Google kullanıcısı").slice(0, 80),
      rating: STARS[r.starRating] || 0, text: clean(r.comment).slice(0, 1500), time: String(r.createTime || ""),
      reply: r.reviewReply?.comment ? { text: clean(r.reviewReply.comment).slice(0, 4096), time: String(r.reviewReply.updateTime || "") } : null })) };
}

export async function setReply(env, reviewName, comment) {
  if (!REVIEW.test(reviewName)) throw new GbpError("invalid_review", 400);
  const text = String(comment || "").trim();
  if (!text || text.length > 4000) throw new GbpError("invalid_comment", 400);
  await call(env, "PUT", () => `${reviewName}/reply`, { comment: text });
}

export async function deleteReply(env, reviewName) {
  if (!REVIEW.test(reviewName)) throw new GbpError("invalid_review", 400);
  await call(env, "DELETE", () => `${reviewName}/reply`);
}

export const getMenu = (env) => call(env, "GET", (l) => `${l}/foodMenus`);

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
  await call(env, "PATCH", (l) => `${l}/foodMenus?updateMask=menus`, { name: undefined, ...body });
  return { sections: body.menus[0].sections.length, items: body.menus[0].sections.reduce((n, s) => n + s.items.length, 0) };
}
