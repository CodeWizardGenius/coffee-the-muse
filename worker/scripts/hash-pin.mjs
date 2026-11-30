/* PIN hash'i üretir: node scripts/hash-pin.mjs PIN_ORNEK */
import { pbkdf2Sync, randomBytes } from "node:crypto";

const pin = process.argv[2];
const iterations = 100000;

if (!pin || pin.length < 4) {
  console.error("Kullanım: node scripts/hash-pin.mjs <en-az-4-karakterli-pin>");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = pbkdf2Sync(pin, salt, iterations, 32, "sha256");
const base64url = (buffer) =>
  buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

console.log(`pbkdf2$${iterations}$${base64url(salt)}$${base64url(hash)}`);
