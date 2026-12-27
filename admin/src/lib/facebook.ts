import { ApiError, errorText } from "../api/client";
import type { FacebookPage, SiteDoc } from "../api/types";

export type FieldKey = Exclude<keyof FacebookPage, "name" | "link" | "address">;

/** Alanın adı ve sunucu kabul etmediğinde ne yazılması gerektiği */
export const FIELDS: Record<FieldKey, [name: string, rule: string]> = {
  about: ["Kısa tanıtım", "En çok 100 harf olabilir."],
  phone: ["Telefon", "Numarayı 05… ile başlayarak yazın; boş bırakılamaz."],
  email: ["E-posta", "Geçerli bir e-posta yazın; boş bırakılamaz."],
  website: ["Site adresi", "https:// ile başlamalı; boş bırakılamaz."],
  hours: ["Çalışma saatleri", "En az bir gün açık olmalı ve saatler eksiksiz yazılmalı."],
  impressum: ["Künye", "En çok 2000 harf olabilir."]
};
export const KEYS = Object.keys(FIELDS) as FieldKey[];

/** Meta'nın hata kodları: https://developers.facebook.com/docs/graph-api/guides/error-handling */
export const pageReason = (code: number) =>
  code === -1 ? "Sunucu Facebook'a bağlanamadı."
    : code === 190 ? "Facebook anahtarı geçersiz ya da süresi dolmuş. Yeni anahtar girilmeli."
    : code === 3 || code === 10 || (code >= 200 && code < 300) ? "Anahtarın bu Sayfayı düzenleme izni yok."
    : code === 100 ? "Facebook bu bilgiyi kabul etmedi."
    : [4, 17, 32, 613].includes(code) ? "Kısa sürede çok fazla istek gitti. Bir saat sonra deneyin."
    : code === 368 ? "Facebook bu işlemi şimdilik durdurmuş."
    : [1, 2].includes(code) || (code >= 500 && code < 600) ? `Facebook'ta geçici bir sorun var (${code}).` : `Facebook kabul etmedi (hata ${code}).`;

export const pageError = (e: unknown) => {
  if (!(e instanceof ApiError)) return errorText(e);
  if (e.code === "facebook_unreadable") return `Sayfa Facebook'tan okunamadı. ${pageReason(Number(e.info.meta))}`;
  const field = FIELDS[e.info.field as FieldKey];
  return e.code === "invalid_page_field" && field ? `${field[0]}: ${field[1]}` : errorText(e);
};

/** İşletme sayfasındaki gün adı → Meta'nın anahtarı */
export const DAY_KEYS: Record<string, string> = { monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun" };

/** Kapalı günün anahtarı olmaz; "24:00" Meta'da "00:00"dır. */
export const setDay = (hours: Record<string, string>, day: string, value: { open: string; close: string } | null) => {
  const rest = Object.fromEntries(Object.entries(hours).filter(([k]) => !k.startsWith(value ? `${day}_1_` : `${day}_`)));
  return value ? { ...rest, [`${day}_1_open`]: value.open, [`${day}_1_close`]: value.close === "24:00" ? "00:00" : value.close } : rest;
};

/** İşletme sayfasındaki telefon, e-posta ve haftalık saatler. Boş olan alan Facebook'takini değiştirmez. */
export const fromSite = (site: SiteDoc): Partial<FacebookPage> => {
  const days = Object.entries(DAY_KEYS).filter(([k]) => site.hours?.[k] && !site.hours[k].closed);
  return {
    ...(site.phone && { phone: site.phone }), ...(site.email && { email: site.email }),
    ...(days.length && { hours: days.reduce((all, [k, d]) => setDay(all, d, site.hours[k]), {} as Record<string, string>) })
  };
};

/** Aynı değerin farklı yazılışı (sıra, boşluk, "+90") değişiklik sayılmaz. */
const plain = (key: FieldKey, v: unknown) => (key === "phone" ? String(v).replace(/\D/g, "").replace(/^0+/, "").slice(-10)
  : key === "hours" ? JSON.stringify(Object.entries(v as object).sort()) : String(v).trim());
export const changedKeys = (a: FacebookPage, b: FacebookPage) => KEYS.filter((k) => plain(k, a[k]) !== plain(k, b[k]));
