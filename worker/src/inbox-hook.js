/* =========================================================
   Coffee The Muse — WhatsApp'tan gelen bildirimler (/whatsapp/webhook)
   - Meta imzalı gönderir (X-Hub-Signature-256); aracı firma, Hub'da tanımlanan Authorization başlığını ekler
   - Gövde yalnızca uygulamanın kullandığı alanlara indirgenir ve InboxDO'ya verilir (inbox.js > op_ingest)
   - 200 dönmeyen bildirim yeniden gelir; bu yüzden tanınmayan içerik de 200 alır, yalnızca bizim hatamız 500 döner
   ========================================================= */
import { ask, keepFiles, lineOf } from "./inbox.js";

const MAX_BODY = 4 * 1024 * 1024; // Meta en çok 3 MB gönderir
const enc = new TextEncoder();
const MEDIA = ["image", "audio", "video", "document", "sticker"];
const LOST = ["PARTNER_REMOVED", "ACCOUNT_OFFBOARDED", "ACCOUNT_DELETED", "PARTNER_APP_UNINSTALLED"];

const str = (value, max = 200) => (typeof value === "string" || typeof value === "number" ? String(value).slice(0, max) : "");
const digits = (value) => str(value, 40).replace(/\D/g, "");
const list = (value) => (Array.isArray(value) ? value.filter((v) => v && typeof v === "object") : []);
const reply = (text, status = 200) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** Süreden bilgi sızdırmadan karşılaştırır. */
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (v) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(v))))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function signed(secret, header, bytes) {
  const hex = String(header || "").match(/^sha256=([0-9a-f]{64})$/i)?.[1];
  if (!hex || !secret) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16)), bytes);
}

export async function handleHook(request, env, ctx, url) {
  const line = lineOf(env), hookKey = str(env.INBOX_HOOK_KEY);
  if (!env.INBOX || !line || !hookKey) return reply("not configured", 404);
  if (request.method === "GET") { // Meta'da adres kaydedilirken bir kez
    const q = url.searchParams;
    return q.get("hub.mode") === "subscribe" && (await same(q.get("hub.verify_token") || "", hookKey)) ? reply(str(q.get("hub.challenge"))) : reply("forbidden", 403);
  }
  if (request.method !== "POST") return reply("method not allowed", 405);
  if (Number(request.headers.get("content-length")) > MAX_BODY) return reply("too large", 413);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY) return reply("too large", 413);
  const trusted = line.partner
    ? await same(request.headers.get("authorization") || "", `Bearer ${hookKey}`)
    : await signed(str(env.WHATSAPP_APP_SECRET), request.headers.get("x-hub-signature-256"), bytes);
  if (!trusted) return reply("forbidden", 403);

  let body;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply("ok"); }
  const events = readEvents(body, line.phoneId);
  if (!events.length) return reply("ok");
  const { data, status } = await ask(env, "ingest", { events });
  if (status !== 200) return reply("error", 500);
  if (data.files.length) ctx.waitUntil(keepFiles(env, data.files));
  return reply("ok");
}

/* ---------- Meta biçimi → uygulamanın biçimi ---------- */
export function readEvents(body, phoneId) {
  const out = [];
  for (const entry of list(body?.entry)) for (const { field, value } of list(entry.changes)) {
    if (!value || typeof value !== "object") continue;
    if (field === "account_update") {
      if (LOST.includes(value.event)) out.push({ t: "line", lost: true });
      else if (value.event === "ACCOUNT_RECONNECTED") out.push({ t: "line", lost: false });
      continue;
    }
    // Aynı uygulamada başka hat da olabilir (bildirim gönderen numara)
    if (phoneId && value.metadata?.phone_number_id && String(value.metadata.phone_number_id) !== phoneId) continue;
    if (field === "messages") {
      for (const m of list(value.messages)) out.push(...readMessage(m, whoOf(value.contacts, m.from, m.from_user_id), "in", "phone"));
      for (const s of list(value.statuses)) if (s?.id) out.push({ t: "status", id: str(s.id), status: str(s.status, 20), code: Number(list(s.errors)[0]?.code) || 0 });
    } else if (field === "smb_message_echoes") { // telefondaki uygulamadan yazılan yanıt
      for (const m of list(value.message_echoes)) out.push(...readMessage(m, whoOf(value.contacts, m.to, m.to_user_id, true), "out", "phone", { status: "sent" }));
    } else if (field === "history") {
      for (const chunk of list(value.history)) for (const thread of list(chunk?.threads)) {
        const who = { phone: digits(thread.context?.wa_id || thread.id), user: str(thread.context?.user_id), name: str(thread.context?.username, 80) };
        for (const m of list(thread.messages)) {
          const mine = !m.from_user_id && digits(m.from) !== who.phone;
          out.push(...readMessage(m, who, mine ? "out" : "in", "phone", { history: true, status: mine ? historyStatus(m) : "" }));
        }
      }
      // Eski dosyalar, mesajlarından sonra ayrı bildirimle gelir
      for (const m of list(value.messages)) out.push(...readMessage(m, whoOf(value.contacts, m.from, m.from_user_id), "in", "phone", { history: true }));
    } else if (field === "smb_app_state_sync") {
      for (const s of list(value.state_sync)) {
        if (s?.type !== "contact" || !s.contact) continue;
        const who = { phone: digits(s.contact.phone_number), user: str(s.contact.user_id), name: str(s.contact.full_name || s.contact.first_name || s.contact.username, 80) };
        if (who.phone || who.user) out.push({ t: "contact", who, remove: s.action === "remove" });
      }
    }
  }
  return out;
}

const historyStatus = (m) => ({ PENDING: "sent", SENT: "sent", DELIVERED: "delivered", READ: "read", PLAYED: "played", ERROR: "failed" })[m.history_context?.status] || "sent";

/** strict: listede kafenin kendisi de olabilir, eşleşmeyen kişinin adı alınmaz. */
function whoOf(contacts, phone, user, strict = false) {
  const c = list(contacts).find((x) => (user && x?.user_id === user) || (phone && x?.wa_id === phone)) || (!strict && list(contacts).length === 1 ? list(contacts)[0] : {});
  return { phone: digits(phone || c?.wa_id), user: str(user || c?.user_id), name: str(c?.profile?.name || c?.profile?.username, 80) };
}

function readMessage(m, who, dir, source, more = {}) {
  const id = str(m?.id), type = str(m?.type, 30);
  if (!id || !type) return [];
  if (type === "reaction") return [{ t: "reaction", id: str(m.reaction?.message_id), emoji: str(m.reaction?.emoji, 16) }];
  if (type === "edit") return [{ t: "edit", id: str(m.edit?.original_message_id), text: contentOf(m.edit?.message || {}).text }];
  if (type === "revoke") return [{ t: "revoke", id: str(m.revoke?.original_message_id) }];
  if (type === "system") {
    return m.system?.type === "user_changed_number" ? [{ t: "moved", phone: digits(m.system.wa_id), user: str(m.system.user_id), previous: str(m.system.previous_user_id) }] : [];
  }
  return [{ t: "message", id, ts: (Number(m.timestamp) || Math.floor(Date.now() / 1000)) * 1000, who, dir, source, status: "", ...more, ...contentOf(m), reply: str(m.context?.id || m.context?.message_id) }];
}

function contentOf(m) {
  const type = str(m.type, 30), part = m[type] || {};
  const base = { type, text: "", media: "", mime: "", name: "" };
  if (type === "text") return { ...base, text: str(part.body, 65536) };
  if (MEDIA.includes(type)) return { ...base, text: str(part.caption, 4096), media: str(part.id), mime: str(part.mime_type, 100), name: str(part.filename, 200) };
  if (type === "location") {
    const at = [part.latitude, part.longitude].map(Number);
    return { ...base, text: [part.name, part.address].map((v) => str(v)).filter(Boolean).join(", "), name: at.every(Number.isFinite) ? at.join(",") : "" };
  }
  if (type === "contacts") return { ...base, text: list(m.contacts).slice(0, 20).map((c) => [str(c?.name?.formatted_name, 100), ...list(c?.phones).map((p) => str(p?.phone, 40))].filter(Boolean).join(" ")).join("\n") };
  if (type === "button") return { ...base, type: "text", text: str(part.text, 1024) };
  if (type === "interactive") return { ...base, type: "text", text: str(part.button_reply?.title || part.list_reply?.title, 1024) };
  if (type === "order") return { ...base, text: str(part.text, 1024) };
  return { ...base, type: type === "media_placeholder" ? type : "unsupported" };
}
