/* =========================================================
   Coffee The Muse — WhatsApp bildirimi (Meta Cloud API)
   Secret'lar: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID; WHATSAPP_NOTIFY_TO ilk alıcılar ("905xxxxxxxxx,905yyyyyyyyy")
   İsteğe bağlı: WHATSAPP_TEMPLATE (onaylı şablon adı, 2 değişken: {{1}} başlık, {{2}} metin), WHATSAPP_TEMPLATE_LANG (varsayılan tr).
   Alıcılar ve gönderim geçmişi notify-store.js'tedir.
   ========================================================= */
import { listReviews } from "./gbp.js";

const GRAPH = "https://graph.facebook.com/v27.0";
const NO_ANSWER = -1; // Meta'ya ulaşılamadı

const err = (code, status, extra = {}) => Object.assign(new Error(code), { code, status, extra });
const oneLine = (value, max) => (String(value || "").replace(/\s+/g, " ").trim() || "-").slice(0, max); // şablon değişkeninde satır sonu olamaz

export const whatsappReady = (env) => !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID);
export const templateName = (env) => String(env.WHATSAPP_TEMPLATE || "").trim();

export const callAdmin = async (env, op, body = {}) => {
  const stub = env.ADMIN.get(env.ADMIN.idFromName("main"));
  return (await stub.fetch(`https://admin/${op}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
};

/** Meta'ya istek. code: 0 başarılı, yoksa Meta'nın hata kodu. Numara ve token günlüğe yazılmaz. */
async function graph(env, path, init = {}) {
  try {
    const res = await fetch(`${GRAPH}/${env.WHATSAPP_PHONE_ID}${path}`, { ...init, signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" } });
    const data = await res.json().catch(() => null);
    if (res.ok) return { code: 0, data };
    const e = data?.error;
    console.error("whatsapp_failed", res.status, e?.code ?? "", e?.error_subcode ?? "", e?.type ?? "");
    return { code: Number.isInteger(e?.code) && e.code > 0 ? e.code : e ? 190 : res.status }; // Meta anahtar hatasında 0 da döndürür
  } catch (e) {
    console.error("whatsapp_failed", "network", e?.name ?? "");
    return { code: NO_ANSWER };
  }
}

/** Gönderen numara; aynı zamanda anahtarın hâlâ geçerli olduğunu gösterir. */
export async function senderInfo(env) {
  const { code, data } = await graph(env, "?fields=display_phone_number");
  return { code, number: data?.display_phone_number || "" };
}

function payloadFor(env, phone, title, text) {
  const base = { messaging_product: "whatsapp", to: `+${phone}` };
  const name = templateName(env);
  return name
    ? { ...base, type: "template", template: { name, language: { code: env.WHATSAPP_TEMPLATE_LANG || "tr" },
        components: [{ type: "body", parameters: [{ type: "text", text: oneLine(title, 60) }, { type: "text", text: oneLine(text, 300) }] }] } }
    : { ...base, type: "text", text: { body: `${title}\n${text}`.slice(0, 1000) } };
}

/**
 * kind: "reviews" ve "devices" yalnızca onu isteyen alıcılara gider, "test" hepsine. only: tek numaraya deneme.
 * ref: aynı bildirimin yinelenen denemeleri geçmişte tek satır kalsın. Hiçbiri gitmezse hata verir; istekli alıcı yoksa 0 döner.
 */
export async function sendWhatsApp(env, { kind, title, text, ref = "", only = "" }) {
  if (!whatsappReady(env)) throw err("whatsapp_not_configured", 503);
  const { recipients } = await callAdmin(env, "notifyRecipients");
  const targets = recipients.filter((r) => (only ? r.phone === only : kind === "test" || r[kind]));
  if (!targets.length) { if (kind === "test") throw err("whatsapp_no_recipient", 409); return { sent: 0, failed: 0 }; }
  const rows = [];
  for (const { phone, name } of targets) {
    const { code } = await graph(env, "/messages", { method: "POST", body: JSON.stringify(payloadFor(env, phone, title, text)) });
    rows.push({ kind, ref, phone, name, title, ok: code === 0, code, template: !!templateName(env) });
  }
  await callAdmin(env, "notifyLog", { rows });
  const failed = rows.filter((r) => !r.ok);
  if (failed.length === rows.length) throw err("whatsapp_failed", 502, { reason: failed[0].code });
  return { sent: rows.length - failed.length, failed: failed.length };
}

/* Cron: her 15 dakikada. İlk çalışmada mevcut yorumlar "görüldü" sayılır, bildirim gitmez. */
export async function checkNewReviews(env) {
  if (!env.ADMIN || !whatsappReady(env)) return;
  let data;
  try { data = await listReviews(env); } catch { return; }
  const seenRaw = (await callAdmin(env, "kvGet", { key: "seenReviews" })).value;
  const seen = new Set(seenRaw ? JSON.parse(seenRaw) : []);
  const fresh = data.reviews.filter((r) => !seen.has(r.id));
  if (seenRaw) {
    for (const r of fresh.slice(0, 5)) {
      try {
        await sendWhatsApp(env, { kind: "reviews", ref: `review:${r.id}`, title: `Yeni Google yorumu: ${"⭐".repeat(r.rating)} ${r.author}`, text: r.text || "(Yazısız puan)" });
        seen.add(r.id);
      } catch { /* sonraki turda tekrar denenir */ }
    }
    for (const r of fresh.slice(5)) seen.add(r.id);
  } else data.reviews.forEach((r) => seen.add(r.id));
  await callAdmin(env, "kvSet", { key: "seenReviews", value: JSON.stringify([...seen].slice(-300)) });
}
