/* Yeni Google yorumu gelince WhatsApp (Meta Cloud API) bildirimi.
   Secret'lar: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_NOTIFY_TO ("905xxxxxxxxx,905yyyyyyyyy")
   İsteğe bağlı: WHATSAPP_TEMPLATE (onaylı şablon adı, 2 değişken: {{1}} yorumcu, {{2}} metin), WHATSAPP_TEMPLATE_LANG (varsayılan tr). */
import { listReviews } from "./gbp.js";

const GRAPH = "https://graph.facebook.com/v21.0";
const PHONE = /^\d{10,15}$/;

export const whatsappConfigured = (env) =>
  !!(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID && recipients(env).length);

const recipients = (env) => String(env.WHATSAPP_NOTIFY_TO || "").split(",").map((n) => n.trim().replace(/\D/g, "")).filter((n) => PHONE.test(n));

export async function sendWhatsApp(env, author, text) {
  if (!whatsappConfigured(env)) throw Object.assign(new Error("whatsapp_not_configured"), { code: "whatsapp_not_configured", status: 503 });
  const template = String(env.WHATSAPP_TEMPLATE || "").trim();
  let failed = 0;
  for (const to of recipients(env)) {
    const payload = template
      ? { messaging_product: "whatsapp", to, type: "template", template: { name: template, language: { code: env.WHATSAPP_TEMPLATE_LANG || "tr" },
          components: [{ type: "body", parameters: [{ type: "text", text: author.slice(0, 60) }, { type: "text", text: (text || "-").replace(/\s+/g, " ").slice(0, 300) }] }] } }
      : { messaging_product: "whatsapp", to, type: "text", text: { body: `${author}\n${text}`.slice(0, 1000) } };
    const res = await fetch(`${GRAPH}/${env.WHATSAPP_PHONE_ID}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (!res.ok) failed += 1;
  }
  if (failed === recipients(env).length) throw Object.assign(new Error("whatsapp_failed"), { code: "whatsapp_failed", status: 502 });
}

const callAdmin = async (env, op, body) => {
  const stub = env.ADMIN.get(env.ADMIN.idFromName("main"));
  return (await stub.fetch(`https://admin/${op}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
};

/* Cron: her 15 dakikada. İlk çalışmada mevcut yorumlar "görüldü" sayılır, bildirim gitmez. */
export async function checkNewReviews(env) {
  if (!env.ADMIN || !whatsappConfigured(env)) return;
  let data;
  try { data = await listReviews(env); } catch { return; }
  const seenRaw = (await callAdmin(env, "kvGet", { key: "seenReviews" })).value;
  const seen = new Set(seenRaw ? JSON.parse(seenRaw) : []);
  const fresh = data.reviews.filter((r) => !seen.has(r.id));
  if (seenRaw) {
    for (const r of fresh.slice(0, 5)) {
      try { await sendWhatsApp(env, `Yeni Google yorumu: ${"⭐".repeat(r.rating)} ${r.author}`, r.text || "(Yazısız puan)"); seen.add(r.id); } catch { /* sonraki turda tekrar denenir */ }
    }
    for (const r of fresh.slice(5)) seen.add(r.id);
  } else data.reviews.forEach((r) => seen.add(r.id));
  await callAdmin(env, "kvSet", { key: "seenReviews", value: JSON.stringify([...seen].slice(-300)) });
}
