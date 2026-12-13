/* =========================================================
   Coffee The Muse — sadakat ve masa sayacı API'si
   Cloudflare Worker + SQLite Durable Objects
   ========================================================= */
import { signToken, verifyToken, dayKey, addDays } from "./crypto.js";
import { CardDO, TokenDO, AuthDO, StatsDO, IndexDO, OpsDO } from "./durable.js";

export { CardDO, TokenDO, AuthDO, StatsDO, IndexDO, OpsDO };

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Google yorumları: place_id herkese açıktır (site linklerinde zaten var).
// API anahtarı yalnızca secret olarak durur (GOOGLE_PLACES_API_KEY); tarayıcıya gitmez.
const DEFAULT_PLACE_ID = "ChIJe3Ecpj6TtBQRd9V6GrX38vc";
const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{10,120}$/;
const REVIEWS_CACHE_TTL = 3600;

const parseOrigins = (env) =>
  String(env.ALLOWED_ORIGINS || env.SITE_ORIGIN || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

const buildCors = (request, env) => {
  const origin = request.headers.get("Origin");
  const allowed = parseOrigins(env);

  if (!origin) return { allowed: true, headers: {} };
  if (!allowed.includes(origin)) return { allowed: false, headers: {} };

  return {
    allowed: true,
    headers: {
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type, Authorization",
      "access-control-max-age": "86400",
      vary: "Origin"
    }
  };
};

const respond = (data, status, corsHeaders) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...corsHeaders }
  });

const fail = (error, status, corsHeaders, extra = {}) =>
  respond({ ok: false, error, ...extra }, status, corsHeaders);

async function readJson(request) {
  const text = await request.text();
  if (text.length > 4096) throw new Error("body_too_large");
  if (!text) return {};
  return JSON.parse(text);
}

async function readStaff(request, env) {
  const header = request.headers.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return null;

  const payload = await verifyToken(env.SESSION_SECRET, header.slice(7).trim());
  if (!payload || payload.scope !== "staff" || payload.v !== 1) return null;
  if (!Number.isFinite(Number(payload.exp)) || Number(payload.exp) * 1000 < Date.now()) return null;

  return payload;
}

const parseDoResponse = async (response) => {
  let data;
  try {
    data = await response.json();
  } catch {
    data = { ok: false, error: "upstream_error" };
  }
  return { data, status: response.status };
};

// İşletme operasyonu tek bir OpsDO örneğinde tutulur.
const callOps = async (env, path, body) => {
  const ops = env.OPS.get(env.OPS.idFromName("main"));
  const init = body === undefined
    ? { method: "GET" }
    : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  return parseDoResponse(await ops.fetch(`https://ops${path}`, init));
};

// DO yanıtından yalnızca beklenen alanlar dışarı çıkar; hata mesajında veri sızmaz.
const opsError = (data, status, headers) => {
  const extra = {};
  if (Number.isFinite(Number(data?.retryAfter))) extra.retryAfter = Number(data.retryAfter);
  return fail(String(data?.error || "ops_error").slice(0, 40), status >= 400 ? status : 502, headers, extra);
};

const readBodyOr400 = async (request) => {
  try {
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return body;
  } catch {
    return null;
  }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = buildCors(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...JSON_HEADERS, ...cors.headers } });
    }

    if (!cors.allowed) {
      return respond({ ok: false, error: "origin_not_allowed" }, 403, {});
    }

    const headers = cors.headers;

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return respond(
        {
          ok: true,
          service: "coffee-the-muse-loyalty",
          endpoints: [
            "/health",
            "/panel/login",
            "/panel/token",
            "/panel/stats",
            "/panel/events",
            "/stamp",
            "/redeem",
            "/card/:id",
            "/card/register",
            "/card/recover",
            "/scan",
            "/event",
            "/table/request",
            "/menu/availability",
            "/status",
            "/daily",
            "/panel/requests",
            "/panel/requests/close",
            "/panel/menu/availability",
            "/panel/status",
            "/panel/settings",
            "/panel/daily",
            "/panel/report",
            "/reviews"
          ]
        },
        200,
        headers
      );
    }

    try {
      /* ---------------- Personel girişi ---------------- */
      if (request.method === "POST" && url.pathname === "/panel/login") {
        if (!env.STAFF_PIN_HASH || !env.SESSION_SECRET) {
          return fail("server_not_configured", 500, headers);
        }

        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const pin = String(body.pin || "");
        if (!pin || pin.length > 64) return fail("invalid_pin", 400, headers);

        const auth = env.AUTH.get(env.AUTH.idFromName("staff"));
        const authResponse = await auth.fetch("https://auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pin })
        });
        const { data, status } = await parseDoResponse(authResponse);

        if (status !== 200) {
          return fail(data.error || "login_failed", status, headers, {
            retryAfter: data.retryAfter,
            remaining: data.remaining
          });
        }

        const now = Math.floor(Date.now() / 1000);
        const ttl = Math.min(Math.max(Number(env.SESSION_TTL_SECONDS) || 28800, 900), 86400);
        const token = await signToken(env.SESSION_SECRET, {
          v: 1,
          scope: "staff",
          iat: now,
          exp: now + ttl
        });

        return respond({ ok: true, token, expiresAt: (now + ttl) * 1000 }, 200, headers);
      }

      if (request.method === "GET" && url.pathname === "/panel/token") {
        const staff = await readStaff(request, env);
        if (!staff) return fail("unauthorized", 401, headers);
        if (!env.STAMP_SECRET) return fail("server_not_configured", 500, headers);

        const now = Math.floor(Date.now() / 1000);
        const ttl = Math.min(Math.max(Number(env.TOKEN_TTL_SECONDS) || 45, 15), 120);
        const token = await signToken(env.STAMP_SECRET, {
          v: 1,
          n: crypto.randomUUID(),
          iat: now,
          exp: now + ttl
        });

        return respond({ ok: true, token, expiresAt: (now + ttl) * 1000, ttl }, 200, headers);
      }

      if (request.method === "GET" && url.pathname === "/panel/stats") {
        const staff = await readStaff(request, env);
        if (!staff) return fail("unauthorized", 401, headers);

        const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 7, 1), 31);
        const today = dayKey(new Date(), env.TIME_ZONE || "Europe/Istanbul");
        const since = addDays(today, -(days - 1));
        const stats = env.STATS.get(env.STATS.idFromName("masa"));
        const statsResponse = await stats.fetch(`https://stats/stats?since=${encodeURIComponent(since)}`);
        const { data, status } = await parseDoResponse(statsResponse);

        if (status !== 200) return fail("stats_unavailable", 502, headers);

        return respond({ ok: true, today, days, since, rows: data.rows || [] }, 200, headers);
      }

      if (request.method === "GET" && url.pathname === "/panel/events") {
        const staff = await readStaff(request, env);
        if (!staff) return fail("unauthorized", 401, headers);

        const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 7, 1), 31);
        const today = dayKey(new Date(), env.TIME_ZONE || "Europe/Istanbul");
        const since = addDays(today, -(days - 1));
        const stats = env.STATS.get(env.STATS.idFromName("masa"));
        const statsResponse = await stats.fetch(`https://stats/events?since=${encodeURIComponent(since)}`);
        const { data, status } = await parseDoResponse(statsResponse);

        if (status !== 200) return fail("events_unavailable", 502, headers);

        return respond({ ok: true, today, days, since, rows: data.rows || [] }, 200, headers);
      }

      /* ---------------- Müşteri damgası ---------------- */
      if (request.method === "POST" && url.pathname === "/stamp") {
        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const cardId = String(body.cardId || "").toLowerCase();
        const token = String(body.token || "");
        if (!UUID_PATTERN.test(cardId) || !token || token.length > 512) {
          return fail("invalid_request", 400, headers);
        }

        const card = env.CARDS.get(env.CARDS.idFromName(cardId));
        const cardResponse = await card.fetch("https://card/stamp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cardId, token })
        });
        const { data, status } = await parseDoResponse(cardResponse);
        return respond(data, status, headers);
      }

      /* ---------------- Kart durumu ---------------- */
      if (request.method === "GET" && url.pathname.startsWith("/card/")) {
        const cardId = decodeURIComponent(url.pathname.slice("/card/".length)).toLowerCase();
        if (!UUID_PATTERN.test(cardId)) return fail("invalid_card", 400, headers);

        const card = env.CARDS.get(env.CARDS.idFromName(cardId));
        const cardResponse = await card.fetch("https://card/state", { method: "GET" });
        const { data, status } = await parseDoResponse(cardResponse);
        return respond(data, status, headers);
      }

      /* ---------------- Yedek kodu ---------------- */
      if (request.method === "POST" && url.pathname === "/card/register") {
        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const cardId = String(body.cardId || "").toLowerCase();
        if (!UUID_PATTERN.test(cardId)) return fail("invalid_card", 400, headers);

        const index = env.INDEX.get(env.INDEX.idFromName("codes"));
        const indexResponse = await index.fetch("https://index/register", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cardId, backupCode: body.backupCode })
        });
        const { data, status } = await parseDoResponse(indexResponse);
        return respond(data, status, headers);
      }

      if (request.method === "POST" && url.pathname === "/card/recover") {
        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const index = env.INDEX.get(env.INDEX.idFromName("codes"));
        const indexResponse = await index.fetch("https://index/resolve", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ backupCode: body.backupCode })
        });
        const { data, status } = await parseDoResponse(indexResponse);
        return respond(data, status, headers);
      }

      /* ---------------- İkram kullanımı ---------------- */
      if (request.method === "POST" && url.pathname === "/redeem") {
        const staff = await readStaff(request, env);
        if (!staff) return fail("unauthorized", 401, headers);

        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const cardId = String(body.cardId || "").toLowerCase();
        if (!UUID_PATTERN.test(cardId)) return fail("invalid_card", 400, headers);

        const card = env.CARDS.get(env.CARDS.idFromName(cardId));
        const cardResponse = await card.fetch("https://card/redeem", {
          method: "POST",
          headers: { "content-type": "application/json", "x-muse-staff": "1" },
          body: JSON.stringify({ cardId })
        });
        const { data, status } = await parseDoResponse(cardResponse);
        return respond(data, status, headers);
      }

      /* ---------------- Masa taraması ---------------- */
      if (request.method === "POST" && url.pathname === "/scan") {
        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const masa = Number(body.masa);
        if (!Number.isInteger(masa) || masa < 1 || masa > 99) {
          return fail("invalid_masa", 400, headers);
        }

        const day = dayKey(new Date(), env.TIME_ZONE || "Europe/Istanbul");
        const stats = env.STATS.get(env.STATS.idFromName("masa"));
        const statsResponse = await stats.fetch("https://stats/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ masa, day, cleanupBefore: addDays(day, -120) })
        });
        const { status } = await parseDoResponse(statsResponse);
        return respond({ ok: status === 200 }, status, headers);
      }

      /* ---------------- Çerezsiz olay sayaçları ---------------- */
      if (request.method === "POST" && url.pathname === "/event") {
        // Not: Bu liste assets/js/analytics.js ALLOWED_EVENTS ile aynı kalmalı.
        const allowlist = new Set([
          "search",
          "whatsapp",
          "call",
          "directions",
          "review",
          "menu_hero",
          "menu_nav",
          "menu_chip",
          "menu_card",
          "menu_quickbar",
          "menu_section",
          "loyalty_register"
        ]);
        let body;
        try {
          body = await readJson(request);
        } catch {
          return fail("invalid_body", 400, headers);
        }

        const event = String(body.event || "");
        const masa = body.masa === undefined ? 0 : Number(body.masa);
        if (!allowlist.has(event) || !Number.isInteger(masa) || masa < 0 || masa > 99) {
          return fail("invalid_event", 400, headers);
        }

        const day = dayKey(new Date(), env.TIME_ZONE || "Europe/Istanbul");
        const stats = env.STATS.get(env.STATS.idFromName("masa"));
        const statsResponse = await stats.fetch("https://stats/event", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ event, masa, day, cleanupBefore: addDays(day, -120) })
        });
        const { status } = await parseDoResponse(statsResponse);
        return respond({ ok: status === 200 }, status, headers);
      }

      /* ---------------- İşletme operasyonu: müşteriye açık ---------------- */
      if (request.method === "POST" && url.pathname === "/table/request") {
        const body = await readBodyOr400(request);
        if (!body) return fail("invalid_body", 400, headers);

        const masa = Number(body.masa);
        const type = String(body.type || "");
        if (!Number.isInteger(masa) || masa < 1 || masa > 99) return fail("invalid_masa", 400, headers);
        if (type !== "waiter" && type !== "bill") return fail("invalid_type", 400, headers);

        const { data, status } = await callOps(env, "/request", { masa, type });
        if (status !== 200) return opsError(data, status, headers);
        return respond({ ok: true, id: data.id, retryAfter: data.retryAfter }, 200, headers);
      }

      if (request.method === "GET" && url.pathname === "/menu/availability") {
        const { data, status } = await callOps(env, "/availability");
        if (status !== 200) return opsError(data, status, headers);
        return respond(
          { ok: true, opsDay: data.opsDay, resetHour: data.resetHour, mode: data.mode, unavailable: data.unavailable || [] },
          200,
          headers
        );
      }

      if (request.method === "GET" && url.pathname === "/status") {
        const { data, status } = await callOps(env, "/status");
        if (status !== 200) return opsError(data, status, headers);
        return respond(
          {
            ok: true,
            date: data.date,
            override: data.override,
            closedToday: data.closedToday,
            message: data.message,
            requestsEnabled: data.requestsEnabled
          },
          200,
          headers
        );
      }

      if (request.method === "GET" && url.pathname === "/daily") {
        const { data, status } = await callOps(env, "/daily");
        if (status !== 200) return opsError(data, status, headers);
        return respond({ ok: true, override: Boolean(data.override), daily: data.daily || null }, 200, headers);
      }

      /* ---------------- Google yorumları (Places API üzerinden) ---------------- */
      if (request.method === "GET" && url.pathname === "/reviews") {
        const apiKey = String(env.GOOGLE_PLACES_API_KEY || "").trim();
        if (!apiKey) return fail("reviews_not_configured", 503, headers);

        const placeId = PLACE_ID_PATTERN.test(String(env.PLACE_ID || ""))
          ? String(env.PLACE_ID)
          : DEFAULT_PLACE_ID;

        const cache = typeof caches !== "undefined" ? caches.default : null;
        const cacheKey = new Request(`https://reviews-cache.invalid/${placeId}`);
        if (cache) {
          try {
            const hit = await cache.match(cacheKey);
            if (hit) return hit;
          } catch {
            /* önbellek yoksa doğrudan devam et */
          }
        }

        let googleData;
        try {
          const upstream = await fetch(
            `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=tr`,
            {
              headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": apiKey,
                "X-Goog-FieldMask": "rating,userRatingCount,reviews,displayName"
              }
            }
          );
          if (!upstream.ok) return fail("reviews_unavailable", 502, headers);
          googleData = await upstream.json();
        } catch {
          return fail("reviews_unavailable", 502, headers);
        }

        const reviews = (Array.isArray(googleData.reviews) ? googleData.reviews : [])
          .slice(0, 5)
          .map((review) => {
            const author = String(review.authorAttribution?.displayName || "Google kullanıcısı").slice(0, 80);
            const text = String(review.text?.text || review.originalText?.text || "").slice(0, 600);
            const rating = Math.min(5, Math.max(1, Math.round(Number(review.rating) || 0)));
            const uri = String(review.authorAttribution?.uri || "");
            return {
              author,
              text,
              rating,
              time: String(review.publishTime || ""),
              relative: String(review.relativePublishTimeDescription || "").slice(0, 40),
              uri: uri.startsWith("https://") ? uri.slice(0, 300) : ""
            };
          })
          .filter((review) => review.text);

        const rating = Number(googleData.rating);
        const count = Number(googleData.userRatingCount);
        const payload = {
          ok: true,
          rating: Number.isFinite(rating) && rating > 0 ? rating : null,
          count: Number.isFinite(count) && count > 0 ? Math.round(count) : null,
          reviews,
          fetchedAt: Date.now()
        };

        const response = new Response(JSON.stringify(payload), {
          status: 200,
          headers: {
            ...JSON_HEADERS,
            ...headers,
            "cache-control": `public, max-age=${REVIEWS_CACHE_TTL}`
          }
        });
        if (cache) {
          try {
            await cache.put(cacheKey, response.clone());
          } catch {
            /* önbelleğe yazılamasa da yanıt döner */
          }
        }
        return response;
      }

      /* ---------------- İşletme operasyonu: personel ---------------- */
      if (url.pathname === "/panel/requests" || url.pathname.startsWith("/panel/requests/") ||
          url.pathname === "/panel/menu/availability" || url.pathname === "/panel/status" ||
          url.pathname === "/panel/settings" || url.pathname === "/panel/daily" ||
          url.pathname === "/panel/report") {
        const staff = await readStaff(request, env);
        if (!staff) return fail("unauthorized", 401, headers);

        const reportDays = Math.min(Math.max(Number(url.searchParams.get("days")) || 7, 1), 31);
        const routes = {
          "GET /panel/requests": ["/requests", false],
          "POST /panel/requests/close": ["/requests/close", true],
          "GET /panel/menu/availability": ["/availability", false],
          "POST /panel/menu/availability": ["/availability", true],
          "GET /panel/status": ["/status", false],
          "POST /panel/status": ["/status", true],
          "GET /panel/settings": ["/settings", false],
          "POST /panel/settings": ["/settings", true],
          "GET /panel/daily": ["/daily", false],
          "POST /panel/daily": ["/daily", true],
          "GET /panel/report": [`/report?days=${reportDays}`, false]
        };
        const route = routes[`${request.method} ${url.pathname}`];
        if (!route) return fail("not_found", 404, headers);

        let body;
        if (route[1]) {
          body = await readBodyOr400(request);
          if (!body) return fail("invalid_body", 400, headers);
        }

        const { data, status } = await callOps(env, route[0], body);
        if (status !== 200) return opsError(data, status, headers);
        return respond(data, 200, headers);
      }

      return fail("not_found", 404, headers);
    } catch (error) {
      console.error("muse-worker", error);
      return fail("internal_error", 500, headers);
    }
  }
};
