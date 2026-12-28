# Coffee The Muse — Muratlı

Müşteri getiren, mobil öncelikli statik site: menü, QR masa menüsü, PWA, dijital sadakat kartı, yorum CTA'ları ve masa bazlı ölçüm.
HTML + CSS + vanilla JS. Site tarafında build adımı yok; GitHub Pages'te doğrudan çalışır. Sadakat ve sayaç API'si Cloudflare Worker + SQLite Durable Objects üzerinde çalışır.

## Yayın adresi

**https://codewizardgenius.github.io/coffee-the-muse/**

GitHub Pages, `main` dalına yapılan her push'ta otomatik olarak yeniden yayınlanır.

**Menü, logo ve süper yönetici için kısa kullanım notu: [KULLANIM.md](KULLANIM.md)**

## Çalıştırma

Klasörde basit bir yerel sunucu başlatın:

```powershell
python -m http.server 4173
```

Ardından `http://localhost:4173` adresini açın.

> `data/*.json` dosyaları `fetch` ile okunduğu için sayfaları doğrudan `file://` ile açmayın.

## Sayfalar

- `index.html` — ana sayfa (hero, 5 sahnelik hikâye, JSON'dan gelen menü seçkisi, hakkımızda, galeri, ziyaret, yorum CTA'ları)
- `menu.html` — tam menü; kategoriler ve imzalar `data/menu.json`'dan render edilir
- `masa.html?masa=N` — QR masa menüsü; Menü · Kartım · Yorum sekmeleri, arama, filtreler, alerjenler, sadakat kartı
- `loyalty.html` — sunucusuz sadakat kartı (localStorage + günlük kod); bkz. "Sunucusuz kart"
- `panel.html` — personel paneli (ayrı PWA: `panel.webmanifest`); PIN girişi, 30 saniyede yenilenen damga QR'ı, ikram onayı, masa çağrıları, "bugün yok" ve "bugün kapalı" yönetimi, günün önerisi/duyurusu, vardiya kontrol listesi, rapor/CSV dışa aktarma ve masa/olay sayaçları
- `tools/qr.html` — A6 masa QR kartı (logo, masa no, "Menü için okut") ve Google yorum QR'ı üretici; eski `qr.html` buraya yönlendirir
- `offline.html` — service worker çevrimdışı yedeği
- `404.html` — GitHub Pages özel hata sayfası

## Veri

Menü yönetim uygulamasından düzenlenir (**Site Menüsü**) ve sunucudan okunur. `data/menu.json`, sunucuya ulaşılamadığında kullanılan yedektir ve `npm run sync-menu` ile yayındaki menüden yenilenir (fiyatsız). Kasaya bağlı ürünün fiyatını ve durumunu sunucu kasadan yazar (`worker/README.md`):

- `categories`: kategori kimliği, adı, başlık/vurgu, açıklama
- `items`: ad, hacim/porsiyon, açıklama, `price`, `temperature` (`sicak` / `soguk` / `tatli`), `signature`, `allergens` (`sut`, `gluten`, `yumurta`, `kuruyemis`), `available`, `featured`, görsel yolları

`price: null` ise "Fiyat için sorunuz" yazar. `allergens` boş liste ise alerjen yoktur; alan hiç yoksa bilgi girilmemiştir, "Alerjen için sorunuz" yazar ve alerjen süzgecinde ürün gizlenir. `temperature` yoksa rozet çizilmez.

`data/daily.json`:

- `suggestion.itemId` — günün önerisi
- `suggestion.note` — kısa not
- `announcement.active` / `announcement.text` — isteğe bağlı duyuru (ör. canlı müzik)

## PWA

- `manifest.webmanifest`: ad “The Muse”, `start_url` ve `scope` → `./` (GitHub Pages alt yolu için mutlak `/` yok)
- Logo: tek kaynak `assets/brand/logo.*`. Değişince `npm run update-logo` sitenin, telefon sürümünün ve masaüstü uygulamasının bütün logo ve ikonlarını, paylaşım görselini (`assets/img/og-image.jpg`) ve `sw.js` sürümünü yeniler (`scripts/render-logo.py`). Üretilen dosyalar elle değiştirilmez. Kök sayfa deposu (`CodeWizardGenius.github.io`) ayrıca güncellenir
- İkonlar: `assets/icons/icon-192.png`, `icon-512.png` (any), `maskable-512.png` (maskable), `apple-touch-icon.png` (180), `favicon-32/48/96.png`, `favicon.svg`, kökte `favicon.ico`
- `sw.js` kökte: HTML sayfaları ve `data/*.json` network-first (3,5 sn içinde yanıt yoksa veya çevrimdışıysa önbellek), CSS/JS/görseller cache-first; yollar göreli olduğu için `/coffee-the-muse/` alt dizininde çalışır
- `menu.html?masa=N` hero'da masa rozeti gösterir; WhatsApp mesajlarına "(Masa N)" eklenir
- Chromium tabanlı tarayıcılarda `beforeinstallprompt` ile “Ana ekrana ekle”
- iOS Safari'de buton gizlenir; bir kez “Paylaş → Ana Ekrana Ekle” ipucu gösterilir
- `display-mode: standalone` ise kurulum UI'ı hiç gösterilmez

## Cloudflare Worker + Durable Objects

`worker/` klasöründe ayrıntılı kurulum ve test adımları var: [`worker/README.md`](worker/README.md).

Özet:

- Kart başına `CardDO` (SQLite): damga sayısı, geçmiş, son damga zamanı, kullanılmış token kaydı
- `TokenDO`: aynı token'ın ikinci kez kullanılmasını engeller
- `AuthDO`: PIN doğrulama, 5 hatalı denemede 15 dakika kilit
- `StatsDO`: günlük/masa bazlı QR tarama sayaçları
- `IndexDO`: kısa yedek kodu → kart kimliği
- `OpsDO`: masa çağrıları (garson/hesap), "bugün yok" işaretleri, günlük kapalı durumu ve panel ayarları
- `BackupDO`: her gece satışların, kartların, site içeriğinin ve hesapların yedeğini ayrı bir R2 deposuna alır (`worker/README.md` > Yedekler)
- KV kullanılmaz. Worker Free planında SQLite Durable Objects ile çalışır.
- Secret'lar `wrangler secret` ile tanımlanır; repoya girmez.

Uçlar:

| Metot | Yol | Açıklama |
|---|---|---|
| POST | `/panel/login` | PIN → kısa ömürlü personel oturumu |
| GET | `/panel/token` | Oturumla 30 sn'lik HMAC imzalı QR token'ı |
| POST | `/stamp` | `{ cardId, token }` — imza, süre, tek kullanım, 10 dk sınırı |
| POST | `/redeem` | Personel oturumuyla ikram kullanımı |
| GET | `/card/:id` | Damga/geçmiş durumu (kişisel veri yok) |
| POST | `/card/register` | Yedek kodunu karta bağlar |
| POST | `/card/recover` | Yedek koduyla kart kimliğini döndürür |
| POST | `/scan` | `{ masa }` — günlük masa sayacı |
| POST | `/event` | `{ event, masa? }` — çerezsiz olay sayacı |
| GET | `/panel/stats?days=7` | Bugün/bu hafta masa tablosu |
| GET | `/panel/events?days=7` | Olay bazında bugün/bu hafta |
| POST | `/table/request` | `{ masa, type }` — masadan garson / hesap çağrısı (rate limit'li) |
| GET | `/menu/availability` | Bugün tükenen ürün listesi (her gün 04:00'te sıfırlanır) |
| GET | `/status` | Günlük "Bugün kapalı" override durumu |
| GET | `/panel/requests` | Açık masa çağrıları + bugün/bu hafta sayaçları (personel) |
| POST | `/panel/requests/close` | `{ id }` — açık çağrıyı tamamlandı olarak kapatır (personel) |
| GET / POST | `/panel/menu/availability` | `{ itemId, available }` — ürün "Var / Bugün yok" yönetimi (personel) |
| GET / POST | `/panel/status` | `{ closed, message?, clear? }` — günlük "Bugün kapalı" yönetimi (personel) |
| GET / POST | `/panel/settings` | Çağrı açık/kapalı, bekleme süresi, günlük sınır, sıfırlama saati (personel) |
| GET | `/daily` | Panelden yayınlanan günün önerisi ve duyurusu |
| GET / POST | `/panel/daily` | Günün önerisi ve duyurusu yayınla / kaldır (personel) |
| GET | `/panel/report?days=7` | Dün/bugün/bu hafta çağrı özeti ve saatlik yoğunluk (personel, kişisel veri yok) |

## Sunucusuz kart (loyalty.html)

Worker'a ihtiyaç duymayan, tamamen tarayıcıda çalışan basit sadakat kartı. 9 damga = 10. kahve ikram.

- Kart cihazın `localStorage` alanında (`muse-local-loyalty-v1`) tutulur; ad, telefon veya e-posta istenmez.
- Damga, her gün değişen 6 haneli kodla eklenir: `SHA-256("YYYY-AA-GG|" + loyaltySalt)` → 6 hane. Tarih Europe/Istanbul saatine göre hesaplanır.
- Aynı cihaza günde en fazla bir damga eklenir. 5 hatalı denemede form 10 dakika kilitlenir.
- 9 damga dolunca form "İkram onayı" moduna geçer; personel günün kodunu girince ikram kaydedilir ve kart sıfırlanır.
- Personel günün kodunu şu komutla alır (varsayılan 7 gün, en çok 62):

```powershell
node scripts/daily-code.mjs 7
```

- Tuz `assets/js/config.js` → `loyaltySalt` alanındadır. Değiştirirseniz o günden itibaren kodlar değişir; mevcut damgalar korunur.

### Güvenlik sınırları

Bu kart **kolayca kandırılabilir**; düşük değerli bir ikram için uygundur:

- `loyaltySalt` herkese açık `config.js` içindedir. Kaynağı okuyan biri herhangi bir günün kodunu hesaplayabilir.
- Damga sayısı `localStorage`'da düz JSON olarak durur. Tarayıcı geliştirici araçlarıyla değiştirilebilir.
- Hatalı deneme kilidi de yalnızca tarayıcıdadır; veriyi silmek kilidi kaldırır.
- Tarayıcı verisi silinirse veya cihaz değişirse kart kaybolur; yedekleme yoktur.

### Sunucuya taşıma önerisi

Gerçek koruma için doğrulama sunucuda yapılmalıdır. Bu repoda bunun hazır bir örneği zaten var: `masa.html` → Kartım sekmesi, `worker/` altındaki Cloudflare Worker + Durable Objects ile çalışır (dönen QR, PIN'li personel paneli, sunucu tarafı sayaç ve hız sınırı). Önerilen yol:

1. Yeni müşterileri `masa.html#kart`'a yönlendirin; `loyalty.html`'i yalnızca Worker kullanılamadığında yedek olarak tutun.
2. Daha hafif bir Worker isteniyorsa Cloudflare Worker + KV ile:
   - Tuz Worker'da gizli değişken (`wrangler secret put LOYALTY_SALT`) olarak tutulur; istemciye hiç gönderilmez.
   - `POST /stamp { cardId, code }` kodu sunucuda doğrular ve damgayı KV'de `card:<id>` anahtarına yazar. Aynı gün ikinci damgayı reddeder.
   - Hız sınırı KV'de `rl:<ip>:<gün>` anahtarıyla uygulanır.
   - Not: KV yazmaları birkaç saniyede tutarlı hâle gelir. Aynı anda gelen damgalarda yarış durumu olabilir; bu yüzden mevcut çözüm Durable Objects kullanır.
3. Geçiş sırasında `loyalty.html`, mevcut `localStorage` damgalarını bir defaya mahsus Worker'a aktaran bir buton alabilir. Personel onayıyla yapılmalıdır, çünkü yerel sayı güvenilir değildir.

## Ölçüm

- Cloudflare Web Analytics beacon'ı `assets/js/config.js` içindeki `analyticsToken` doldurulunca tüm sayfalara eklenir (çerezsiz).
- Cloudflare beacon query string kaydetmediği için masa ayrımı birinci taraf `POST /scan` ile `StatsDO`'ya yazılır. Panelde masa bazında bugün/bu hafta tablosu görünür.
- Kişisel veri toplanmaz; yalnızca masa numarası ve gün anahtarı saklanır.

## SEO ve yorumlar

- `index.html` içinde `CafeOrCoffeeShop` JSON-LD; bilinmeyen alanlar TODO yorumuyla işaretli
- `sitemap.xml`, `robots.txt`, `llms.txt`, sayfa başına canonical/title/description
- Not: GitHub Pages proje sitesi olduğu için `robots.txt` alan adı kökünde değil `/coffee-the-muse/robots.txt` altında yayınlanır; arama motorları kök `robots.txt` beklediğinden bu dosya tek başına garanti değildir.
- `masa.html` sorgu parametreli kopya olduğu için `noindex, follow`; asıl indekslenen menü `menu.html`
- `panel.html`, `tools/`, `worker/` indeks dışı
- Yorum akışında puan/memnuniyete göre dallanma yok; Google ve WhatsApp seçenekleri herkese aynı gösterilir. Yorum karşılığı damga/ikram/indirim verilmez.
- Puan, yorum sayısı ve en yeni yorumlar canlı sitede Worker `GET /reviews` üzerinden Google Places API'den çekilir (anahtar yalnızca Worker secret'ındadır). Anahtar yoksa `data/site.json` içindeki `rating`/`reviewCount` el değerleri gösterilir. Business Profile API yetkilendirilmişse (`worker/scripts/gbp-auth.mjs`) yorumların altında işletmenin Google'da verdiği cevaplar da gösterilir.

## Doldurulacak / güncellenecek bilgiler

`assets/js/config.js`:

- `workerUrl` — dağıtıldı: `https://coffee-the-muse-loyalty.zorlu-athletic.workers.dev`; boşsa Kartım “Yakında” gösterir
- `googleReviewUrl` — `https://g.page/r/.../review`; boşsa Google yorum butonu gizlenir
- `whatsappNumber` — ülke kodlu numara (ör. `905321234567`); boşsa WhatsApp butonları gizlenir
- `analyticsToken` — Cloudflare Web Analytics token'ı; boşsa beacon yüklenmez
- `address`, `phone`, `hours`, `geo` — yalnızca doğrulanmış bilgiler

`index.html` JSON-LD:

- `streetAddress`, `telephone`, doğrulanmış açılış saatleri (`openingHoursSpecification`), kesin `geo` (TODO yorumu)

`data/menu.json`:

- `price` alanları

`worker/.dev.vars` / `wrangler secret`:

- `STAMP_SECRET`, `SESSION_SECRET`, `STAFF_PIN_HASH`

## Test

### Menü

1. `python -m http.server 4173`
2. `/` ve `/menu.html` açılır; 14 kategori ve 150'den fazla ürünle kategori çubuğu yana kayar, telefonda taşma olmaz.
3. `node -e "JSON.parse(require('fs').readFileSync('data/menu.json','utf8'))"` ile JSON geçerliliğini kontrol edin.
4. JavaScript kapalıyken menü yerine `noscript` mesajı görünür.

### Masa + PWA

1. `masa.html?masa=7` → üstte “Masa 7”.
2. Arama (ör. “latte”), “İmzalar” filtresi, alerjen anahtarı ve “Bugün yok” durumu.
3. Sekmeler: Menü · Kartım · Yorum; klavye ok tuşları.
4. DevTools → Application → Manifest + Service Worker; Network → Offline → son menü açılır.
5. Chrome/Edge/Samsung Internet'te kurulum butonu; iOS'ta ipucu; standalone modda hiçbiri.
6. Lighthouse mobil: Performance ≥ 90, Accessibility ≥ 95.

### Worker

`worker/README.md` içindeki curl/PowerShell adımları; ayrıca:

1. Aynı token iki kez → ikinci istek `token_used`.
2. Süresi geçmiş token (`TOKEN_TTL_SECONDS` küçültülerek) → `token_expired`.
3. Aynı kart 10 dakika içinde ikinci damga → `cooldown`.
4. 5 hatalı PIN → 15 dakika `locked`.
5. Yabancı `Origin` → CORS başlığı yok / 403.
6. 9 damga → panelde “İkramı kullan” aktif; onay sonrası kart 0/9.

### QR sayfası

1. `tools/qr.html` → masa sayısı 8, başlangıç 1 → 8 kart + yorum kartı.
2. Yazdırma önizlemesi A6, sayfa başına bir kart, taşma yok.
3. Telefonla okut → `masa.html?masa=N`.
4. İnternet kapalıyken de QR üretilir (yerel kütüphane).

## Notlar

- Fotoğraflar Unsplash ve Pexels, hero videosu Pexels üzerinden demo amaçlı kullanılmıştır.
- Görseller WebP olarak yerelleştirilmiş, 800 px ve 1400 px varyantları üretilmiştir.
- `prefers-reduced-motion` açıksa video durur, hikâye sahneleri normal akışta alt alta gösterilir.
- Lighthouse (ana sayfa): Accessibility 100 · Best Practices 100 · SEO 100.
