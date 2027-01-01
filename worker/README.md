# Coffee The Muse — Sadakat Worker

Cloudflare Worker + SQLite Durable Objects. KV kullanılmaz. Workers Free planında çalışacak şekilde tasarlandı.

## Veri modeli

| Durable Object | Kapsam | Sakladığı |
|---|---|---|
| `CardDO` | Her kart için bir tane | damga sayısı, toplam damga, ikram sayısı, son damga zamanı, geçmiş, kullanılmış token kaydı |
| `TokenDO` | Her token nonce'u için bir tane | token'ın tek kullanımlık talebi |
| `AuthDO` | Tekil (`staff`) | hatalı PIN sayısı, 15 dakika kilit zamanı |
| `StatsDO` | Tekil (`masa`) | gün + masa bazlı QR tarama sayacı |
| `IndexDO` | Tekil (`codes`) | kısa yedek kodu → kart UUID eşlemesi |
| `OpsDO` | Tekil (`main`) | masa çağrıları (garson/hesap), "bugün yok" işaretleri, günlük kapalı durumu ve operasyon ayarları |
| `BackupDO` | Tekil (`main`) | yalnızca süren yedek işinin adımları; yedeğin kendisi R2'deki `muse-yedek` deposundadır (aşağıda **Yedekler**) |

Kart kimliği tarayıcıda `crypto.randomUUID()` ile üretilir. İsim, telefon veya e-posta istenmez. Yedek kodu 12 karakterdir ve `IndexDO` üzerinden karta geri döner.

## Kullanılan secret ve değişkenler

Kodda geçen tüm `env.*` adları:

**Secret'lar (`wrangler secret put` ile):**

| Ad | Kullanım | Örnek üretim |
|---|---|---|
| `STAFF_PIN_HASH` | Personel PIN'inin PBKDF2-SHA256 hash'i | `node scripts/hash-pin.mjs <PIN>` |
| `STAMP_SECRET` | Damga QR token'ının HMAC-SHA256 imzası | `openssl rand -base64 32` |
| `SESSION_SECRET` | Personel oturum token'ının HMAC imzası | `openssl rand -base64 32` |
| `SUPER_ADMIN_EMAIL` | Yönetim uygulamasının süper yöneticisi; diğer yöneticiler bu hesaba dokunamaz (`admin/README.md` > Süper yönetici) | hesabın e-postası |
| `GOOGLE_PLACES_API_KEY` | `GET /reviews` için Google Places API (New) anahtarı; yoksa uç 503 döner ve site el ile girilmiş puan değerlerini kullanır | Google Cloud Console → API anahtarı (Places API (New) için kısıtlı) |
| `GBP_CLIENT_ID`, `GBP_CLIENT_SECRET`, `GBP_REFRESH_TOKEN`, `GBP_LOCATION` | İsteğe bağlı. Google Business Profile API: yorumları işletme cevaplarıyla birlikte almak için | `node scripts/gbp-auth.mjs` (hepsini kaydeder; bkz. `GET /reviews`) |

**Normal değişkenler (`wrangler.toml` → `[vars]`):**

- `SITE_ORIGIN`
- `ALLOWED_ORIGINS`
- `TOKEN_TTL_SECONDS`
- `STAMP_COOLDOWN_SECONDS`
- `SESSION_TTL_SECONDS`
- `TIME_ZONE`
- `CAFE_LOCATION` (`enlem,boylam`) ve `CAFE_RADIUS_METERS` (masa çağrısı konum kontrolü)
- `META_PAGE_ID` (Facebook Sayfasının numarası)
- `GBP_QUOTA_PROJECT` (isteğe bağlı; Business Profile API kotası kullanılacak Google Cloud projesi)

**Binding'ler (`wrangler.toml`):** `CARDS`, `TOKENS`, `AUTH`, `STATS`, `INDEX`, `OPS`, `ADMIN`, `POS`, `INBOX`, `MEDIA`, `BACKUP`, `BACKUPS`.

## Kurulum

1. Wrangler'ı kurun ve giriş yapın:

```powershell
npm i -g wrangler
wrangler login
```

2. Personel PIN hash'ini üretin:

```powershell
cd worker
node scripts/hash-pin.mjs PIN_ORNEK
```

Çıktı şu biçimdedir:

```text
pbkdf2$120000$<salt>$<hash>
```

3. Secret'ları tanımlayın. Her komut değeri etkileşimli olarak sorar:

```powershell
wrangler secret put STAFF_PIN_HASH
# yukarıdaki pbkdf2$... çıktısını yapıştırın

wrangler secret put STAMP_SECRET
wrangler secret put SESSION_SECRET
```

`STAMP_SECRET` ve `SESSION_SECRET` için rastgele değer üretin:

```powershell
openssl rand -base64 32
openssl rand -base64 32
```

Windows'ta `openssl` yoksa PowerShell alternatifi:

```powershell
[Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
```

Her secret için farklı bir değer kullanın. Secret'ları `.dev.vars` dosyasına veya repoya yazmayın.

4. Deploy edin (ilk satır, yönetim uygulamasının `/yonetim/` adresindeki telefon sürümünü `public/` içine derler; `public/` yoksa deploy durur):

```powershell
npm --prefix ../admin run phone
wrangler deploy
```

Çıktıda şuna benzer bir adres görünür:

```text
https://coffee-the-muse-loyalty.<account>.workers.dev
```

Bu adresi **sonda `/` olmadan** `assets/js/config.js` içindeki `workerUrl` alanına yazın:

```js
workerUrl: "https://coffee-the-muse-loyalty.<account>.workers.dev"
```

5. Deploy sonrası test:

```powershell
# Sağlık kontrolü
curl.exe https://coffee-the-muse-loyalty.<account>.workers.dev/health
```

Panel girişi:

```powershell
$worker = "https://coffee-the-muse-loyalty.<account>.workers.dev"

$login = curl.exe -s -X POST "$worker/panel/login" `
  -H "Content-Type: application/json" `
  -H "Origin: https://codewizardgenius.github.io" `
  -d '{\"pin\":\"PIN_ORNEK\"}' | ConvertFrom-Json

$session = $login.token
$session
```

QR token'ı alın:

```powershell
$qr = curl.exe -s "$worker/panel/token" `
  -H "Authorization: Bearer $session" `
  -H "Origin: https://codewizardgenius.github.io" | ConvertFrom-Json

$qr.token
```

Damga akışı:

```powershell
$cardId = [guid]::NewGuid().ToString()

# Kartı kaydet (yedek kodu opsiyonel ama önerilir)
curl.exe -s -X POST "$worker/card/register" `
  -H "Content-Type: application/json" `
  -H "Origin: https://codewizardgenius.github.io" `
  -d "{\"cardId\":\"$cardId\",\"backupCode\":\"TEST-CODE-1234\"}"

# İlk damga
curl.exe -s -X POST "$worker/stamp" `
  -H "Content-Type: application/json" `
  -H "Origin: https://codewizardgenius.github.io" `
  -d "{\"cardId\":\"$cardId\",\"token\":\"$($qr.token)\"}"

# Kart durumu
curl.exe -s "$worker/card/$cardId" `
  -H "Origin: https://codewizardgenius.github.io"
```

Aynı token'ı tekrar göndermek `token_used` döndürmelidir. Yeni token ile 10 dakika içinde ikinci damga `cooldown` döndürmelidir.

Panelden ikram testi için kartın 9 damgaya ulaşması gerekir; panelde kart kimliğini getirip “İkramı kullan” ile `POST /redeem` çağrılır (`Authorization: Bearer <session>` gerekir).

Masa sayacı:

```powershell
curl.exe -s -X POST "$worker/scan" `
  -H "Content-Type: application/json" `
  -H "Origin: https://codewizardgenius.github.io" `
  -d '{\"masa\":7}'
```

## Yerel geliştirme

```powershell
cd worker
Copy-Item .dev.vars.example .dev.vars
# .dev.vars içine gerçek PIN hash'i ve iki rastgele secret yazın
wrangler dev --port 8787
```

`.dev.vars.example` içindeki adlar üretim secret'larıyla birebir aynıdır:

```text
STAMP_SECRET
SESSION_SECRET
STAFF_PIN_HASH
ALLOWED_ORIGINS
```

`ALLOWED_ORIGINS` yalnızca yerel geliştirme için `.dev.vars` içinde override edilir; üretimde `wrangler.toml` içindeki değer yalnızca site origin'idir:

```text
https://codewizardgenius.github.io
```

Panel ve site yerel sunucuda (`http://localhost:4173`) açılırken `config.js` içindeki `workerUrl` değerini geçici olarak `http://localhost:8787` yapın.

## Ayarlar

`wrangler.toml` içindeki `[vars]`:

- `ALLOWED_ORIGINS`: virgülle ayrılmış origin listesi. Path yazılmaz.
- `TOKEN_TTL_SECONDS`: QR token ömrü (varsayılan 45).
- `STAMP_COOLDOWN_SECONDS`: kart başına damga aralığı (varsayılan 600).
- `SESSION_TTL_SECONDS`: personel oturumu (varsayılan 28800).
- `TIME_ZONE`: gün anahtarı için saat dilimi (varsayılan `Europe/Istanbul`).

## Güvenlik

- QR token'ı `STAMP_SECRET` ile HMAC-SHA256 imzalanır; anahtar tarayıcıya asla gönderilmez.
- Token 45 saniye geçerlidir; panel 30 saniyede bir yenisini alır.
- Token `TokenDO` içinde tek kullanımlıktır; aynı token başka kartta da kullanılamaz.
- Aynı kart 10 dakikada en fazla bir damga alır (`STAMP_COOLDOWN_SECONDS`).
- PIN `STAFF_PIN_HASH` secret'ında PBKDF2-SHA256 (100.000 iterasyon) olarak tutulur.
- 5 hatalı PIN denemesinden sonra giriş 15 dakika kilitlenir.
- Personel oturumu `SESSION_SECRET` ile imzalanır; varsayılan 8 saat.
- CORS yalnızca `ALLOWED_ORIGINS` listesindeki origin'lere ve Worker'ın kendi adresine (telefon sürümü, `/yonetim/`) açıktır.
- `POST /redeem` personel Bearer token'ı ister.
- Secret'lar repoda yoktur; `.dev.vars` gitignore'dadır.

## Uçlar

### `GET /health`

Kimlik doğrulaması gerektirmez. Servis adını ve tüm uçların listesini döner.

```powershell
curl.exe https://coffee-the-muse-loyalty.<account>.workers.dev/health
```

### `POST /panel/login`

```json
{ "pin": "PIN_ORNEK" }
```

Yanıt: `{ "ok": true, "token": "...", "expiresAt": 1760000000000 }`

Hatalı PIN: `401 { "ok": false, "error": "invalid_pin", "remaining": 3 }`
Kilit: `429 { "ok": false, "error": "locked", "retryAfter": 900 }`

### `GET /panel/token`

`Authorization: Bearer <session>` gerekir.

Yanıt: `{ "ok": true, "token": "<qr-token>", "expiresAt": 1760000000000, "ttl": 45 }`

Panel bu token'ı şu adrese gömer:

```text
https://codewizardgenius.github.io/coffee-the-muse/masa.html?damga=<qr-token>#kart
```

### `POST /stamp`

```json
{ "cardId": "8f14e45f-ea1c-4f3a-9f3c-2f2a7f0d9b11", "token": "<qr-token>" }
```

Başarılı: `{ "ok": true, "stamps": 3, "goal": 9, "rewardReady": false, "history": [...] }`

Hatalar:

- `401 invalid_token`
- `401 token_expired`
- `409 token_used`
- `409 reward_ready`
- `429 cooldown` + `retryAfter`

### `POST /redeem`

`Authorization: Bearer <session>` gerekir.

```json
{ "cardId": "8f14e45f-ea1c-4f3a-9f3c-2f2a7f0d9b11" }
```

`stamps >= 9` değilse `409 reward_not_ready`. Başarılıysa kart 0/9'a döner ve geçmişe `redeem` yazılır.

### `GET /card/:id`

```json
{
  "ok": true,
  "cardId": "...",
  "stamps": 3,
  "goal": 9,
  "rewardReady": false,
  "totalStamps": 3,
  "totalRedeemed": 0,
  "lastStampAt": 1760000000000,
  "history": [{ "ts": 1760000000000, "type": "stamp" }]
}
```

### `POST /card/register`

```json
{ "cardId": "...", "backupCode": "ABCD-EFGH-JKLM" }
```

### `POST /card/recover`

```json
{ "backupCode": "ABCD-EFGH-JKLM" }
```

### `POST /scan`

```json
{ "masa": 7 }
```

Gün anahtarı Worker tarafından `TIME_ZONE` ile hesaplanır; istemciden tarih alınmaz.

### `POST /event`

Çerezsiz olay sayacı. İzinli olaylar: `search`, `whatsapp`, `call`, `directions`, `review`, `menu_hero`, `menu_nav`, `menu_chip`, `menu_card`, `menu_quickbar`, `menu_section`, `loyalty_register`.

> Olay adları yalnızca küçük harf ve alt çizgi içerebilir (`durable.js` doğrulaması). Bu liste, `assets/js/analytics.js` içindeki `ALLOWED_EVENTS` ile aynı tutulmalıdır. Yeni bir olay eklerken **iki listeyi birlikte** güncelleyip Worker'ı yeniden deploy edin.

```json
{ "event": "whatsapp", "masa": 7 }
```

`masa` opsiyoneldir (0–99). Gün anahtarı Worker tarafından hesaplanır. Sayılar `StatsDO` içindeki `events` tablosunda gün + olay + masa bazında tutulur.

### `GET /panel/stats?days=7`

`Authorization: Bearer <session>` gerekir. `rows` her masa/gün için `count` döner.

### `GET /panel/events?days=7`

`Authorization: Bearer <session>` gerekir. `days` 1–31 arasıdır (varsayılan 7). `rows` her gün/olay/masa için `count` döner; kişisel veri yoktur.

```json
{
  "ok": true,
  "today": "2026-12-06",
  "days": 7,
  "since": "2026-11-30",
  "rows": [
    { "day": "2026-12-06", "event": "menu_hero", "masa": 0, "count": 3 }
  ]
}
```

Personel paneli (`panel.html`) bu uçla "Etkileşimler" tablosunu doldurur.

### `POST /table/verify`

Müşterinin kafede olduğunu doğrular. Gövde ya konum (`{ "masa": 5, "lat": 41.17, "lng": 27.49, "accuracy": 20 }`) ya da panelde görünen günün kodudur (`{ "masa": 5, "code": "01234" }`). Yanıt: bu masa için 1 saat geçerli `pass`. Konum saklanmaz. Tarayıcı konumu taklit edilebilir; bu kontrol kötüye kullanımı zorlaştırır, kesin kanıt değildir.

Hatalar: `403 too_far` / `low_accuracy` / `invalid_code`, `429 locked` (15 dakikada istemci başına 10, toplam 60 hatalı kod).

### `POST /table/request`

Müşteriye açık. Masa menüsünden (`?masa=N`) garson veya hesap çağrısı oluşturur. Kişisel veri tutmaz; yalnızca masa numarası (1–99), talep tipi (`waiter` | `bill`) ve zaman damgası saklanır.

```json
{ "masa": 5, "type": "waiter", "pass": "<table/verify yanıtı>" }
```

Yanıt: `{ "ok": true, "id": "<uuid>", "retryAfter": 120 }`

Hatalar:

- `400 invalid_masa` / `invalid_type` / `invalid_body`
- `403 disabled` (panelden kapatılmışsa)
- `403 presence_required` (`presenceRequired` ayarı açıkken geçerli `pass` yoksa)
- `429 cooldown` + `retryAfter` (aynı masa + tür için varsayılan 120 sn)
- `429 daily_limit` (masa başına günde varsayılan 20)
- `429 busy` (dakika başına genel üst sınır)

### `GET /content/menu`

Yayındaki site menüsü (herkese açık, 30 saniye önbellek). `posId`'si olan ürünün `price` ve `available` değeri istek anında kasadan (`PosDO`, `GET menu`) yazılır; kasadan silinen ürün ve ürünü kalmayan kategori listeden düşer. Kasa okunamazsa fiyat `null` döner, Google'a gönderim ise `pos_unavailable` (503) ile durur. `posId` ve `posSkip` dışarıya verilmez.

### `GET /menu/availability`

Müşteriye açık (`cache-control: no-store`). Panelden "Bugün yok" işaretlenen ürün kimliklerini döner. İşaretler her gün `resetHour` saatinde (varsayılan `04:00`, `Europe/Istanbul`) otomatik sıfırlanır.

```json
{ "ok": true, "opsDay": "2026-12-12", "resetHour": 4, "mode": "show", "unavailable": ["flat-white"] }
```

### `GET /status`

Müşteriye açık (`cache-control: no-store`). Panelden yalnızca bugün için verilen "Bugün kapalı" kararını ve masa çağrısının açık olup olmadığını döner. Ertesi gün otomatik olarak `override: false` olur ve site `data/site.json` değerine döner.

```json
{ "ok": true, "date": "2026-12-12", "override": false, "closedToday": null, "message": "", "requestsEnabled": true }
```

### `GET /panel/requests` ve `POST /panel/requests/close`

`Authorization: Bearer <session>` gerekir (yoksa `401`).

- `GET /panel/requests` — açık masa çağrılarını ve bugün/bu hafta toplam sayaçlarını döner.
- `POST /panel/requests/close` — `{ "id": "<uuid>" }` ile açık çağrıyı kapatır.

### `GET /panel/menu/availability` ve `POST /panel/menu/availability`

`Authorization: Bearer <session>` gerekir (yoksa `401`). `POST` gövdesi: `{ "itemId": "flat-white", "available": false }`.

### `GET /panel/status` ve `POST /panel/status`

`Authorization: Bearer <session>` gerekir (yoksa `401`). `POST` gövdesi: `{ "closed": true, "message": "Bakım nedeniyle bugün kapalıyız." }` veya sıfırlamak için `{ "closed": false, "clear": true }`.

### `GET /panel/settings` ve `POST /panel/settings`

`Authorization: Bearer <session>` gerekir (yoksa `401`). Panel operasyon ayarları: `requestsEnabled`, `presenceRequired`, `cooldownSeconds` (30–1800), `dailyLimit` (1–200), `resetHour` (0–23), `soldoutMode` (`show` | `hide`).

### `GET /daily` ve `GET / POST /panel/daily`

- `GET /daily` — müşteriye açık (`cache-control: no-store`). Panelden yayınlanan günün önerisi ve duyurusunu döner (`override: false` ise site `data/daily.json` kullanır).
- `GET /panel/daily` ve `POST /panel/daily` — `Authorization: Bearer <session>` gerekir (yoksa `401`). Gövde: `{ "itemId": "flat-white", "note": "...", "announcement": "...", "announcementActive": true }` veya kaldırmak için `{ "clear": true }`. Tarih damgası sunucu tarafından `TIME_ZONE` ile yazılır.

### `GET /panel/report?days=7`

`Authorization: Bearer <session>` gerekir (yoksa `401`). `days` 1–31 arasıdır (varsayılan 7). Dün/bugün/bu hafta masa çağrısı özeti, günlük `waiter`/`bill` toplamları ve `TIME_ZONE` saat dilimine göre en yoğun saatleri döner; kişisel veri yoktur.

### `GET /reviews`

Müşteriye açık. Google Places API (New) üzerinden işletmenin puanını, yorum sayısını ve en yeni 5 yorumu döner; yanıt 1 saat kenar önbellekte tutulur. `GOOGLE_PLACES_API_KEY` secret'ı yoksa `503 reviews_not_configured`, Google hata verirse `502 reviews_unavailable` döner; site bu durumda `data/site.json` içindeki el ile girilmiş `rating`/`reviewCount` değerlerini kullanır. Anahtar yalnızca Worker'da durur, tarayıcıya gönderilmez. Kurulum: Google Cloud Console'da **Places API (New)** etkinleştirilir, faturalandırma açılır, API anahtarı yalnızca Places API'ye kısıtlanır ve `wrangler secret put GOOGLE_PLACES_API_KEY` ile tanımlanıp `wrangler deploy` yapılır. `PLACE_ID` değişkeni verilirse varsayılan `ChIJe3Ecpj6TtBQRd9V6GrX38vc` yerine o kullanılır.

**İşletme cevapları (Google Business Profile API).** Places API işletmenin yorumlara verdiği cevapları döndürmez. `GBP_*` secret'ları tanımlıysa Worker yorum listesini Business Profile Reviews API'den (v1alpha, `locations/…/reviews`) alır; her yoruma Google'da onaylanmış işletme cevabını `reply` olarak ekler (en yeni 5 yorum). Puan ve yorum sayısı yine Places API'den gelir; Places yoksa Business Profile değerleri kullanılır. Business Profile isteği başarısız olursa yanıt sessizce Places listesine (cevapsız) düşer. `source` alanı hangi kaynağın kullanıldığını gösterir (`business` / `places`).

Kurulum (bir kez):

1. Places API'nin bulunduğu Google Cloud projesi için **Business Profile API erişimi** isteyin (Google Business Profile API "access request" formu). Onay gelene kadar API kotası 0'dır ve istekler başarısız olur.
2. Onaydan sonra projede **My Business Account Management API**, **My Business Business Information API** ve **Business Profile Reviews API** etkinleştirin. Google menü senkronu için ayrıca **Google My Business API** (v4) gerekir. OAuth istemcisi başka bir projedeyse onaylı projenin kimliğini `GBP_QUOTA_PROJECT` değişkenine yazın ve işletme hesabına o projede "Service Usage Consumer" (ya da Admin) rolü verin.
3. **OAuth izin ekranı**: kullanıcı türü "External", kendi Google hesabınızı ekleyin, yayın durumunu **"In production"** yapın. "Testing" durumunda kalırsa yenileme anahtarı 7 gün sonra geçersiz olur ve cevaplar sitede kaybolur.
4. **Kimlik bilgileri → OAuth istemci kimliği → "Desktop app"** oluşturun.
5. `worker/` klasöründe (PowerShell):

   ```powershell
   $env:GBP_CLIENT_ID = "....apps.googleusercontent.com"
   $env:GBP_CLIENT_SECRET = "..."
   node scripts/gbp-auth.mjs
   ```

   Betik tarayıcıda izin ekranını açar (profili yöneten hesapla girin), işletme konumunu bulur, yorumların okunabildiğini doğrular ve dört secret'ı `wrangler secret put` ile kaydeder. Anahtarlar ekrana yazılmaz. Önce `--dry-run` ile yalnızca deneme yapılabilir.

Örnek yanıt:

```json
{ "ok": true, "source": "business", "rating": 4.7, "count": 128, "reviews": [{ "author": "Ayşe", "text": "...", "rating": 5, "relative": "2 hafta önce", "reply": { "text": "Teşekkürler!", "relative": "1 hafta önce" } }], "fetchedAt": 1797080000000 }
```

## Notlar

- Worker Free planında Durable Objects için SQLite sınıfları kullanılır (`new_sqlite_classes`).
- `CardDO` içindeki 10 dakika kuralı, aynı karta paralel istek gelse bile DO içindeki sıra ile korunur.
- Yedek kodu 12 karakter (yaklaşık 60 bit) rastgeledir; kodu paylaşan kişi karttaki damgaları görebilir, ikramı kullanamaz (panel oturumu gerekir).
- Veri sıfırlama: yerelde `worker/.wrangler/state` silinir. Üretimde DO verisini silmek için Cloudflare dashboard'daki Durable Objects bölümünü kullanın.
- `compatibility_date` güncel tutulmalıdır; bu repoda `2026-11-30`.

## Yedekler

`src/backup.js` (`BackupDO`), `src/backup-tables.js`, `src/pos-backup.js`, `src/zip.js`. Her gece 05:00'te (`BACKUP_HOUR`, 15 dakikalık cron) alınır; hiç yedek yoksa hemen başlar. İş alarm ile adım adım yürür, takılan adım üç kez denenir. Son 30 gün ve her ayın ilk gece yedeği (365 gün) kalır.

Bir kez kurulur (depo herkese açık yapılmamalıdır; `/media/` yolu bu depoyu okumaz):

```powershell
npx wrangler r2 bucket create muse-yedek
```

**Dosyalar:** `<kimlik>/<ad>.jsonl` (sıkıştırılmış, her satır bir kayıt), `foto/<uuid>.webp`, en son yazılan `bilgi/<kimlik>.json`. Bilgi dosyası olmayan yedek yarım kalmıştır ve listede görünmez.

**Yedekte olmayanlar:** site fotoğrafları (`muse-media`), WhatsApp mesajları ve gönderim kayıtları, cihaz bilgileri, çöp kutusu, mutfak fişleri, masa çağrıları ve sayaçlar (gizlilik sayfası bunların 120 günde silindiğini söylüyor). Gizli değişkenler (`wrangler secret`) de yedekte yoktur; ayrıca saklanmalıdır.

| Uç (hepsi `/admin/backups` altında) | Kim |
|---|---|
| `GET /`, `POST /` (şimdi al), `GET /file/<kimlik>` (ZIP) | yönetici; süper yönetici değilse indirdiği dosyada `yonetim.jsonl` (hesaplar, işlem geçmişi) ve `kasa-hareket-*.jsonl` (kasa hareketleri) yoktur |
| `POST /upload`, `POST /compare`, `POST /restore` | yalnızca süper yönetici |

**Geri yükleme:** önce `compare` (30 dakika geçerli), sonra `restore`. Her geri yüklemeden önce bugünün yedeği alınır. `exact` değilse yalnızca eksik kayıtlar eklenir. `exact` ise seçilen bölümler yedekteki hâline döner; kullanıcılar, işlem geçmişi ve kasa hareketleri yine silinmez ve değiştirilmez.

**Sınırlar (ücretsiz plan):** günde 5 milyon satır okuma ve 100 bin satır yazma; dolarsa kasa da durur. Yedek en çok 2,5 milyon satır okur (`backup_too_big`), geri yükleme en çok 20.000 kayıt yazar (`restore_too_big`).

**Her şey kaybolursa:** depoyu kurup Worker'ı yayınlayın, `SESSION_SECRET` ve `SUPER_ADMIN_EMAIL` eski değerleriyle girilsin (`SESSION_SECRET` değişirse PIN'ler geçmez), `/admin/bootstrap` ile ilk hesabı açın, uygulamada **Yedekler > Dosyadan yükle**, sonra **Tamamen bu yedeğe dön**. 20.000 kayıttan fazlası için ücretli plan ve `wrangler.toml`'de `RESTORE_LIMIT` gerekir. İlk hesap yedekteki süper yöneticiyle aynı e-postayı taşıyorsa yeni şifresi geçerli kalır.

## WhatsApp bildirimi

Meta WhatsApp Cloud API ile üç tür mesaj gider: yeni Google yorumu, cihaz raporu (günlük özet ve acil uyarı) ve uygulamadan deneme mesajı. Cron (`*/15 * * * *`) yorumları (`src/notify.js`) ve cihazları (`src/devices.js`) kontrol eder. Yorumlar için `GBP_*` secret'ları gerekir; ilk çalışmada mevcut yorumlar "görüldü" sayılır.

1. Meta for Developers'ta "Connect with customers through WhatsApp" kullanım durumuyla bir uygulama açın; test numarası ya da kendi numaranız gönderen olur. WhatsApp'ta kullanılan bir numara, hesabı silinmeden buraya bağlanamaz.
2. Alıcı numaraları Meta'da "Recipient" listesine ekleyip kodla doğrulayın (test numarası en çok 5 alıcıya gönderir).
3. Meta Business'ta yalnızca bu uygulamaya ve WhatsApp hesabına yetkili bir sistem kullanıcısı açın; `whatsapp_business_messaging` ve `whatsapp_business_management` izinli token üretin. 60 günlük token dolunca bildirimler durur.
4. Bir mesaj şablonu onaylatın: Türkçe, iki değişkenli; `{{1}}` başlık, `{{2}}` metin. Şablon yokken mesaj yalnızca alıcı son 24 saatte gönderen numaraya yazdıysa ulaşır.
5. Secret'lar: `wrangler secret put WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_NOTIFY_TO` (ilk alıcılar, virgülle: `905xxxxxxxxx`), şablon onaylanınca `WHATSAPP_TEMPLATE`, isteğe bağlı `WHATSAPP_TEMPLATE_LANG` (varsayılan `tr`).
6. `wrangler deploy`; uygulamada **Ayarlar > Site ve Bildirimler > Deneme gönder**.

Alıcı listesi uygulamadan ilk kez değiştirilince `WHATSAPP_NOTIFY_TO` artık okunmaz; liste `AdminDO`'dadır (`src/notify-store.js`). Gönderimler 90 gün, en çok 500 satır saklanır. Gitmeyen mesajın nedeni günlüğe `whatsapp_failed` ile yalnızca Meta hata kodu olarak yazılır (`wrangler tail`).

| Uç | Yetki | İş |
|---|---|---|
| `GET /admin/notify` | yönetici | durum, gönderen numara, alıcılar, gönderim geçmişi |
| `POST /admin/notify/recipients` | yönetici | `{ action: "add" \| "set" \| "remove", phone, name?, reviews?, devices? }` |
| `POST /admin/notify/test` | yönetici | `{ phone? }`; boşsa bütün alıcılar |
| `POST /admin/device` | oturumu açık herkes | bilgisayar, tablet ya da telefonun durum raporu |
| `GET /admin/ping` | herkes | gecikme ölçümü; veri döndürmez |
| `GET /admin/devices` | süper yönetici | cihazlar, donanım ve ağ bilgisi, sorunlar, son 7 gün, hatalar |
| `POST /admin/devices/ask` | süper yönetici | açık cihazlardan taze rapor ister |
| `POST /admin/devices/send` | süper yönetici | özeti şimdi gönderir |
| `POST /admin/devices/forget` | süper yönetici | `{ id }` cihazı ve kayıtlarını siler |

## Facebook Sayfası

Uygulamadaki **Facebook Sayfası** bölümü Sayfa bilgilerini Meta Pages API ile okur ve yazar (`src/facebook.js`).

1. Meta uygulamasına Sayfa yönetimi kullanım durumunu ekleyin; izinler: `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` ve sistem kullanıcısı kullanıldığı için `business_management`. Yalnızca kendi işletmenizin Sayfası için uygulama incelemesi (App Review) gerekmez.
2. Meta Business'ta sistem kullanıcısına Sayfayı tam yetkiyle atayın ve bu izinlerle token üretin. Eski token'ları iptal etmeyin (Revoke tokens): WhatsApp bildirimi aynı kullanıcının token'ıyla çalışır.
3. `wrangler secret put META_PAGE_TOKEN`. Sayfanın kendi anahtarı bu token'la her okumada Meta'dan alınır ve uygulamaya gönderilmez.

| Uç | Yetki | İş |
|---|---|---|
| `GET /admin/facebook` | yönetici | Sayfa bilgileri; token girilmediyse `configured: false` |
| `PUT /admin/facebook` | yönetici | Yalnızca değişen alanlar: `about`, `phone`, `email`, `website`, `hours`, `impressum` |

- Her alan ayrı istekle gider; Meta birini kabul etmezse ötekiler yine kaydedilir. Yanıt: `saved` (geri okunarak görülen), `waiting` (kabul edilen ama henüz eski görünen), `failed` (alan → Meta hata kodu).
- Adres yalnızca gösterilir. Kuruluş tarihi (Meta `start_info` alanını v26'da kaldırdı), fiyat aralığı (Meta geri okutmuyor), hizmet bölgesi, logo, kapak ve eylem düğmesi Facebook'ta değiştirilir.

### Facebook Mesajları

Uygulamadaki **Facebook Mesajları** bölümü Sayfaya gelen Messenger mesajlarını okur ve yanıtlar (`src/facebook-chats.js`). Mesajlar sunucuda saklanmaz, her seferinde Meta'dan okunur; yalnızca okundu ve silindi zamanları tutulur.

| İstek | Kim | Ne yapar |
|---|---|---|
| `GET /admin/facebook/chats` | yönetici, editör | 25 sohbet, her birinin son 20 mesajı; `?after=` daha eskileri getirir |
| `POST /admin/facebook/chats/send` | yönetici, editör | Yanıt gönderir (en çok 2000 harf, müşterinin son mesajından sonraki 24 saat içinde) |
| `POST /admin/facebook/chats/read` | yönetici, editör | Okundu işareti; yalnızca uygulamada geçerlidir |
| `POST /admin/facebook/chats/forget` | yönetici | Yazışmayı uygulamadan kaldırır; Meta mesaj silmeye izin vermediği için Facebook'ta kalır |

- `META_PAGE_TOKEN` ayrıca `pages_messaging` izni ister. İzin yoksa bölüm bunu söyler, öteki bölümler çalışır.
- Meta'nın belgesi, uygulamada görevi olmayan kişilerin mesajları için gelişmiş erişim (işletme doğrulaması ve uygulama incelemesi) istiyor. Müşteri mesajlarının geldiği görülünce `META_MESSAGES = "all"` yapılır, uygulamadaki uyarı kalkar.
- Yanıt alınamayan gönderim (`meta: -1`) kendiliğinden yinelenmez: mesaj gitmiş olabilir.
- Hata nedeni günlüğe `facebook_failed` ile yalnızca Meta hata kodu olarak yazılır.

## WhatsApp mesajları

Kafenin hattına yazılanlar uygulamadaki **WhatsApp Mesajları** sayfasında görünür ve oradan yanıtlanır. Gelenler `/whatsapp/webhook`'tan girer (`src/inbox-hook.js`), `InboxDO`'da saklanır (`src/inbox.js`) ve açık ekranlara canlı bağlantıyla gider. Bildirim gönderen numaradan bağımsızdır.

Hat iki yoldan bağlanabilir; mesaj biçimi aynıdır:

| | Doğrudan Meta | Aracı firma (360dialog) |
|---|---|---|
| Ne zaman | Test numarası ya da yalnızca API'de kullanılan numara | Telefondaki WhatsApp Business ile aynı anda kullanılan numara ("coexistence") |
| Secret'lar | `INBOX_PHONE_ID`, `INBOX_ACCOUNT_ID`, `INBOX_HOOK_KEY`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TOKEN` | `INBOX_360_KEY`, `INBOX_HOOK_KEY` |
| Webhook | Uygulamanın WhatsApp ayarında adres ve doğrulama metni (`INBOX_HOOK_KEY`) | Adres ve `Authorization: Bearer <INBOX_HOOK_KEY>` başlığı |
| Doğrulama | `X-Hub-Signature-256` imzası | Aynı başlık |

- `INBOX_HOOK_KEY` en az 32 karakterlik rastgele bir metindir. `INBOX_360_KEY` girilince Meta secret'ları mesajlar için kullanılmaz.
- Doğrudan Meta'da adresi kaydetmek yetmez: `INBOX_ACCOUNT_ID` (WhatsApp hesabının kimliği) girilince zamanlanmış iş hesabı uygulamaya bir kez abone eder (`subscribed_apps`); günlükte `inbox_linked` ya da `inbox_link_failed` görünür. Meta, uygulama yayınlanmadan bazı bildirimleri göndermez.
- Webhook alanları: `messages`; coexistence'ta ayrıca `smb_message_echoes` (telefondan yazılan yanıtlar), `history` (eski yazışmalar), `smb_app_state_sync` (rehberdeki adlar), `account_update` (hat koptu uyarısı).
- WhatsApp, müşterinin son mesajından 24 saat sonra serbest yanıtı kabul etmez; sunucu da göndermeden geri çevirir.
- Yanıt, uygulamanın verdiği `cid` ile yazılır; bağlantı koparsa aynı istek ikinci mesaj göndermez.
- Mesajlar ve dosyalar 180 gün (`KEEP_DAYS`) saklanır. Dosyalar R2'de `inbox/` altındadır; herkese açık `/media/` yolundan verilmez. İçerik ve numara günlüğe yazılmaz.
- Sınıf `wrangler.toml`'daki `v5` geçişiyle oluşur; sonrasında `v4`'ten eski bir sürüme `wrangler rollback` yapılamayabilir.

| Uç (`POST /admin/inbox/…`) | Yetki | İş |
|---|---|---|
| `state` | yönetici, editör | sohbetler, hattın durumu, canlı bağlantı bileti |
| `chat` | yönetici, editör | `{ chat, before? }` 50'şer mesaj |
| `send` | yönetici, editör | `{ chat, cid, text, reply? }` |
| `read` | yönetici, editör | `{ chat }` okundu sayar, müşteride mavi tik çıkar |
| `media` | yönetici, editör | `{ id }` mesajın dosyası |
| `forget` | yönetici | `{ chat }` sohbeti ve dosyalarını siler |

`GET /admin/inbox/live` canlı bağlantıdır (kasadakiyle aynı yapı, `src/pos-live.js`).
