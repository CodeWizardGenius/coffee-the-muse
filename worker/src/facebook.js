/* =========================================================
   Coffee The Muse — Facebook Sayfası bilgileri (Meta Pages API)
   META_PAGE_ID (wrangler.toml) ve META_PAGE_TOKEN (secret). İzinler: pages_show_list, pages_read_engagement, pages_manage_metadata.
   Token bir sistem kullanıcısının olabilir: Sayfanın kendi anahtarı her okumada Meta'dan alınır, uygulamaya gönderilmez.
   Hizmet bölgesi, logo, kapak ve eylem düğmesi Meta'nın belgesinde yazılabilir alan değildir; adres de yalnızca gösterilir.
   Açılış tarihi (start_info) v26'da kaldırıldı: istenirse Meta bütün okumayı 12 hatasıyla geri çevirir.
   Fiyat aralığı (price_range) kabul ediliyor ama geri okunamıyor (2026-12-27'de gerçek Sayfada denendi), bu yüzden burada yok.
   https://developers.facebook.com/docs/graph-api/reference/page#Updating
   ========================================================= */
import { phoneOf } from "./notify-store.js";

const GRAPH = "https://graph.facebook.com/v27.0";
const READ = "name,link,about,phone,website,emails,hours,impressum,single_line_address,access_token";
const NO_ANSWER = -1; // Meta'ya ulaşılamadı
const HOUR_KEY = /^(mon|tue|wed|thu|fri|sat|sun)_[12]_(open|close)$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Uygulamadaki alan → İşlem Geçmişi'nde görünen adı */
export const PAGE_FIELDS = { about: "Kısa tanıtım", phone: "Telefon", email: "E-posta", website: "Site adresi", hours: "Çalışma saatleri", impressum: "Künye" };

export const err = (code, status = 400, extra = {}) => Object.assign(new Error(code), { code, status, extra });
export const pageId = (env) => (/^\d{5,25}$/.test(String(env.META_PAGE_ID || "").trim()) ? String(env.META_PAGE_ID).trim() : "");
const pageUrl = (env) => (pageId(env) ? `https://www.facebook.com/${pageId(env)}` : "");

/** code: 0 başarılı, yoksa Meta'nın hata kodu. Token ve yazılanlar günlüğe geçmez. */
export async function graph(token, path, body) {
  try {
    const res = await fetch(`${GRAPH}/${path}`, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.success !== false) return { code: 0, data };
    const e = data?.error;
    console.error("facebook_failed", res.status, e?.code ?? "", e?.error_subcode ?? "", e?.type ?? "", e?.code === 12 ? e.message : ""); // 12: kaldırılan alanın adı
    return { code: Number(e?.code) || res.status, data: null };
  } catch (error) {
    console.error("facebook_failed", error?.name || "error");
    return { code: NO_ANSWER, data: null };
  }
}

const text = (value) => String(value ?? "").trim();
const view = (p) => ({
  name: text(p.name), link: text(p.link), address: text(p.single_line_address),
  about: text(p.about), phone: text(p.phone), email: text(p.emails?.[0]), website: text(p.website), impressum: text(p.impressum),
  hours: p.hours && typeof p.hours === "object" ? p.hours : {}
});

async function load(env) {
  const { code, data } = await graph(env.META_PAGE_TOKEN, `${pageId(env)}?fields=${READ}`);
  if (code) throw err("facebook_unreadable", 502, { meta: code });
  return { page: view(data), emails: data.emails || [], token: data.access_token || env.META_PAGE_TOKEN };
}

export const pageReady = (env) => !!(pageId(env) && env.META_PAGE_TOKEN);

export async function readPage(env) {
  if (!pageReady(env)) return { configured: false, link: pageUrl(env), page: null };
  const { page } = await load(env);
  return { configured: true, link: page.link || pageUrl(env), page };
}

/** Yazılan değeri denetler ve Meta'nın beklediği alana çevirir. */
const TO_META = {
  about: (v) => { const about = text(v).replace(/\s+/g, " "); return about.length <= 100 && { about }; },
  phone: (v) => { const n = phoneOf(v); return n && { phone: `+${n}` }; },
  email: (v, emails) => { const mail = text(v); return /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(mail) && { emails: [mail, ...emails.slice(1)] }; },
  website: (v) => { const url = text(v); return url.length <= 300 && /^https?:\/\/[^\s/]+\.[^\s]+$/.test(url) && { website: url }; },
  impressum: (v) => { const impressum = text(v); return impressum.length <= 2000 && { impressum }; },
  hours: (v) => {
    const rows = Object.entries(v && typeof v === "object" ? v : {});
    const paired = rows.every(([k, t]) => HOUR_KEY.test(k) && TIME.test(t) && TIME.test(v[k.endsWith("open") ? k.replace("open", "close") : k.replace("close", "open")]));
    return rows.length > 0 && paired && { hours: Object.fromEntries(rows) };
  }
};

const digits = (v) => text(v).replace(/\D/g, "").replace(/^0+/, "").slice(-10); // "+90 551…" ile "0551…" aynı numaradır
const plain = (key, v) => (key === "phone" ? digits(v) : key === "website" ? text(v).replace(/\/+$/, "") : key === "hours" ? JSON.stringify(Object.entries(v).sort())
  : key === "about" ? text(v).replace(/\s+/g, " ") : text(v));

/** Alanlar ayrı ayrı gönderilir: Meta birini kabul etmezse ötekiler yine kaydedilir.
    saved: Facebook'tan geri okununca görülenler, waiting: kabul edilen ama henüz eski görünenler, failed: alan → Meta'nın hata kodu. */
export async function savePage(env, patch) {
  if (!pageReady(env)) throw err("facebook_not_configured", 503);
  const keys = Object.keys(patch || {});
  if (!keys.length || keys.some((key) => !Object.hasOwn(TO_META, key))) throw err("invalid_body");
  const before = await load(env);
  const jobs = keys.map((key) => {
    const body = TO_META[key](patch[key], before.emails);
    if (!body) throw err("invalid_page_field", 400, { field: key });
    return [key, body];
  });

  const failed = {}, sent = [];
  for (const [key, body] of jobs) {
    const { code } = await graph(before.token, pageId(env), body);
    if (code) failed[key] = code; else sent.push(key);
  }
  const page = sent.length ? await load(env).then((r) => r.page, () => null) : before.page;
  const saved = sent.filter((key) => page && plain(key, page[key]) === plain(key, patch[key]));
  return { page, saved, waiting: sent.filter((key) => !saved.includes(key)), failed };
}
