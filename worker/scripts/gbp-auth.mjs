#!/usr/bin/env node
/*
 * Google Business Profile yetkilendirmesi (bir kez çalıştırılır).
 *
 * İşletme hesabıyla Google izin ekranını açar, yenileme anahtarını (refresh
 * token) alır, işletme konumunu bulur ve şu Worker secret'larını
 * `wrangler secret put` ile kaydeder:
 *   GBP_CLIENT_ID, GBP_CLIENT_SECRET, GBP_REFRESH_TOKEN, GBP_LOCATION
 * Anahtarlar ekrana yazılmaz, dosyaya kaydedilmez.
 *
 * Kullanım (worker/ klasöründe, PowerShell):
 *   $env:GBP_CLIENT_ID = "....apps.googleusercontent.com"
 *   $env:GBP_CLIENT_SECRET = "..."
 *   node scripts/gbp-auth.mjs
 * Birden fazla konum varsa listeden seçip yeniden çalıştırın:
 *   node scripts/gbp-auth.mjs --location accounts/123/locations/456
 * OAuth istemcisi, API erişimi onaylı projeden farklıysa (wrangler.toml → GBP_QUOTA_PROJECT):
 *   $env:GBP_QUOTA_PROJECT = "onayli-proje-kimligi"
 * Secret'ları kaydetmeden yalnızca denemek için: --dry-run
 */
import http from "node:http";
import { spawn } from "node:child_process";

const PORT = 8765;
const REDIRECT_URI = `http://127.0.0.1:${PORT}/`;
const SCOPE = "https://www.googleapis.com/auth/business.manage";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const locationArg = args.includes("--location") ? args[args.indexOf("--location") + 1] : "";

const clientId = String(process.env.GBP_CLIENT_ID || "").trim();
const clientSecret = String(process.env.GBP_CLIENT_SECRET || "").trim();
const quotaProject = String(process.env.GBP_QUOTA_PROJECT || "").trim();
if (!clientId || !clientSecret) {
  console.error("GBP_CLIENT_ID ve GBP_CLIENT_SECRET ortam değişkenlerini tanımlayın (bkz. worker/README.md).");
  process.exit(1);
}

const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.search = new URLSearchParams({
  client_id: clientId,
  redirect_uri: REDIRECT_URI,
  response_type: "code",
  scope: SCOPE,
  access_type: "offline",
  prompt: "consent"
}).toString();

const waitForCode = () =>
  new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, REDIRECT_URI);
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(code
        ? "<p>Yetkilendirme alındı. Bu sekmeyi kapatıp terminale dönebilirsiniz.</p>"
        : `<p>Yetkilendirme başarısız: ${String(error || "bilinmeyen hata").replace(/[<>&]/g, "")}</p>`);
      server.close();
      if (code) resolve(code);
      else reject(new Error(error || "no_code"));
    });
    server.listen(PORT, "127.0.0.1");
  });

const getJson = async (url, token) => {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, ...(quotaProject ? { "x-goog-user-project": quotaProject } : {}) }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.error?.message || response.statusText;
    throw new Error(`${response.status} ${message}`);
  }
  return body;
};

const putSecret = (name, value) =>
  new Promise((resolve, reject) => {
    const child = spawn("npx", ["wrangler", "secret", "put", name], {
      stdio: ["pipe", "inherit", "inherit"],
      shell: process.platform === "win32"
    });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`wrangler secret put ${name} → çıkış kodu ${code}`))));
    child.stdin.end(value);
  });

console.log("Tarayıcıda işletme profilini yöneten Google hesabıyla giriş yapıp izin verin:\n");
console.log(authUrl.toString() + "\n");
if (process.platform === "win32") spawn("cmd", ["/c", "start", "", authUrl.toString()], { stdio: "ignore", detached: true });

const code = await waitForCode();
const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: REDIRECT_URI,
    grant_type: "authorization_code"
  })
});
const tokens = await tokenResponse.json();
if (!tokenResponse.ok || !tokens.refresh_token) {
  console.error("Yenileme anahtarı alınamadı:", tokens.error_description || tokens.error || tokenResponse.status);
  process.exit(1);
}
console.log("✓ Yetkilendirme alındı.");

let location = locationArg;
if (!location) {
  let locations = [];
  try {
    const { accounts = [] } = await getJson("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", tokens.access_token);
    for (const account of accounts) {
      const { locations: list = [] } = await getJson(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${account.name}/locations?readMask=name,title,storefrontAddress&pageSize=100`,
        tokens.access_token
      );
      for (const item of list) {
        locations.push({
          id: `${account.name}/${item.name}`,
          title: item.title || "",
          city: item.storefrontAddress?.locality || ""
        });
      }
    }
  } catch (error) {
    console.error("Konumlar listelenemedi:", error.message);
    console.error("API erişimi henüz onaylanmamış olabilir (kota 0). Ayrıntı için worker/README.md → GET /reviews.");
    process.exit(1);
  }

  if (!locations.length) {
    console.error("Bu hesapta işletme konumu bulunamadı. Profili yöneten hesapla giriş yaptığınızdan emin olun.");
    process.exit(1);
  }
  console.log("\nBulunan konumlar:");
  for (const item of locations) console.log(`  ${item.id}  —  ${item.title}${item.city ? ` (${item.city})` : ""}`);
  if (locations.length > 1) {
    console.log("\nBirden fazla konum var. Doğru olanı seçip yeniden çalıştırın:");
    console.log("  node scripts/gbp-auth.mjs --location accounts/…/locations/…");
    process.exit(0);
  }
  location = locations[0].id;
}

if (!/^accounts\/\d+\/locations\/\d+$/.test(location)) {
  console.error("Konum biçimi accounts/<sayı>/locations/<sayı> olmalı.");
  process.exit(1);
}

try {
  const { reviews = [], totalSize } = await getJson(
    `https://businessprofilereviews.googleapis.com/v1alpha/${location.slice(location.indexOf("locations/"))}/reviews?pageSize=50`,
    tokens.access_token
  );
  const replied = reviews.filter((review) => review.reviewReply?.comment).length;
  console.log(`✓ Yorumlar okunabiliyor: ${totalSize ?? reviews.length} yorum, ${replied} tanesinde işletme cevabı var.`);
} catch (error) {
  console.error("Yorumlar okunamadı:", error.message);
  process.exit(1);
}

if (dryRun) {
  console.log("\n--dry-run: secret'lar kaydedilmedi.");
  process.exit(0);
}

console.log("\nWorker secret'ları kaydediliyor…");
await putSecret("GBP_CLIENT_ID", clientId);
await putSecret("GBP_CLIENT_SECRET", clientSecret);
await putSecret("GBP_REFRESH_TOKEN", tokens.refresh_token);
await putSecret("GBP_LOCATION", location);
console.log("\n✓ Tamam. Yorumlar en geç 1 saat içinde (kenar önbelleği) işletme cevaplarıyla birlikte sitede görünür.");
