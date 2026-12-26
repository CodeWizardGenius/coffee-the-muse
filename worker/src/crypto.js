/* =========================================================
   Coffee The Muse — Worker kriptografi yardımcıları
   ========================================================= */
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const keyCache = new Map();

export function toBase64Url(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function fromBase64Url(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function encodeJson(value) {
  return toBase64Url(encoder.encode(JSON.stringify(value)));
}

export function decodeJson(value) {
  return JSON.parse(decoder.decode(fromBase64Url(value)));
}

async function getHmacKey(secret) {
  if (keyCache.has(secret)) return keyCache.get(secret);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
  keyCache.set(secret, key);
  return key;
}

export async function signToken(secret, payload) {
  if (!secret) throw new Error("missing_secret");
  const body = encodeJson(payload);
  const signature = await crypto.subtle.sign("HMAC", await getHmacKey(secret), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifyToken(secret, token) {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  if (!body || !signature) return null;

  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await getHmacKey(secret),
      fromBase64Url(signature),
      encoder.encode(body)
    );
    if (!valid) return null;
    const payload = decodeJson(body);
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

function constantTimeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a[index] ^ b[index];
  }
  return difference === 0;
}

// Masa çağrısı için günün 5 haneli kodu: işletme günü + gizli anahtardan türetilir.
export async function presenceCode(secret, opsDay) {
  if (!secret) throw new Error("missing_secret");
  const signature = await crypto.subtle.sign("HMAC", await getHmacKey(secret), encoder.encode(`presence|${opsDay}`));
  return String(new DataView(signature).getUint32(0) % 100000).padStart(5, "0");
}

// Garson PIN'i 4 hanedir: tuzlu özet bile denenerek bulunur. Bu yüzden özet gizli anahtarla alınır; veritabanı tek başına PIN'i vermez.
export async function staffPinMac(secret, userId, pin) {
  if (!secret) throw new Error("missing_secret");
  const signature = await crypto.subtle.sign("HMAC", await getHmacKey(secret), encoder.encode(`staff-pin|${userId}|${pin}`));
  return toBase64Url(new Uint8Array(signature));
}

export async function verifyPin(pin, storedHash) {
  if (typeof pin !== "string" || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10000 || iterations > 100000) return false;

  try {
    const salt = fromBase64Url(parts[2]);
    const expected = fromBase64Url(parts[3]);
    const key = await crypto.subtle.importKey("raw", encoder.encode(pin), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      key,
      expected.length * 8
    );
    return constantTimeEqualBytes(new Uint8Array(bits), expected);
  } catch {
    return false;
  }
}

export function dayKey(date = new Date(), timeZone = "Europe/Istanbul") {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

// İşletme günü: sıfırlama saatinden (ör. 04:00) önceki saatler bir önceki güne sayılır.
// Böylece "Bugün yok" işaretleri gece yarısı değil, sabah sıfırlanır.
export function opsDayKey(date = new Date(), timeZone = "Europe/Istanbul", resetHour = 4) {
  const hour = Math.min(Math.max(Math.trunc(Number(resetHour) || 0), 0), 23);
  return dayKey(new Date(date.getTime() - hour * 3600000), timeZone);
}

export function addDays(day, amount) {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, date));
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
