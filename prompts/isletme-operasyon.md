# Prompt — Coffee The Muse: işletme içi operasyon ve masa akışı

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> Repo: `C:\Users\baris\coffee the muse` · Canlı: https://codewizardgenius.github.io/coffee-the-muse/ · Dal: `main`
> Mevcut durum: P0/P1/P2 site geliştirmeleri ve Worker deploy tamam; fiyat/telefon/SSS/puan verileri bekliyor.

Mevcut tasarım dilini, scrollytelling hikâyeyi, alerjen filtresini, canlı açık/kapalı bandını, gömülü haritayı, masa QR menüsünü ve sadakat kartını KORU. Amaç müşteriye yeni oyuncak eklemek değil; **kafe/restoran içindeki işleyişi hızlandırmak, personelin telefondan/kağıttan kurtulmasını sağlamak ve masadan gelen talebi görünür kılmak.**

---

## KESİN KURALLAR

- **Uydurma yok.** Rezervasyon alınıyor mu, masadan ödeme var mı, garson çağırma isteniyor mu, fiyat/telefon/SSS/puan bilgisi yoksa o özelliği yayınlama; raporda "veri bekliyor" yaz.
- **Mevcut altyapıyı kullan, paralel sistem açma.**
  - Worker: `worker/src/index.js`, Durable Objects `worker/src/durable.js` (`CARDS`, `TOKENS`, `AUTH`, `STATS`, `INDEX`).
  - Personel oturumu: `POST /panel/login` → Bearer token; `readStaff()` ile korunur. Yeni panel uçları da **401** dönmeli.
  - Panel: `panel.html` + `assets/js/panel.js` + `assets/css/panel.css`.
  - Masa: `masa.html` + `assets/js/masa.js` + `assets/css/masa.css` (`?masa=N`, sekmeler, "Ana ekrana ekle").
  - Menü: `data/menu.json` → `scripts/render-menu.mjs`; `assets/js/menu-data.js` ortak render.
  - Site verisi: `data/site.json` + `assets/js/site-data.js` (`data-site-*` kancaları).
  - Durum bandı: `statusFor()` + `.status-strip` / `.site-closed`.
- **Yeni dış bağımlılık yok.** Push bildirimi, e-posta, SMS, ödeme, POS yazıcı entegrasyonu bu aşamada yok; panel içi canlı liste + sesli/titreşimli uyarı yeterli.
- **Kişisel veri minimum.** Masa çağrısında yalnızca masa no + talep tipi + zaman. Rezervasyonda ad/telefon yalnızca rezervasyon EVET ise; KVKK onayı, 30 gün saklama, silme ucu.
- **Güvenlik:** gövde ≤ 4 KB, alan uzunlukları sınırlı, `masa` 1–99, tip/ID allowlist, rate limit (Durable Object içinde), CORS allowlist korunur, hata mesajında veri sızdırılmaz.
- **Erişilebilirlik:** panel ve masa butonları ≥ 44 px, klavye ile kullanılabilir, `aria-live` ile talep bildirimi, `prefers-reduced-motion` korunur.
- **Service worker:** `sw.js` `VERSION` her yayında artırılır; yeni JS/CSS çekirdek önbelleğe eklenir. Testler SW silinmiş / hard reload ile.
- **Diğer sayfaları kırma:** `index.html`, `menu.html`, `masa.html?masa=N`, `loyalty.html`, `panel.html`, `tools/qr.html`, `offline.html`, `404.html`.
- **Localde test:** `python -m http.server 4173` + `cd worker && npx wrangler dev --port 8787` (yerel `.dev.vars`). Her maddeyi bizzat aç, konsol ve ağ hatasını kontrol et.
- **Kanıt:** madde madde **geçti / kaldı / doğrulanamadı** + gözlenen çıktı/ekran görüntüsü.
- **Commit/push öncesi özet ver, onay bekle.** P0 / P1 / P2 ayrı commit.

---

## VERİ (ben dolduracağım — boşsa özellik yayınlanmaz)

| Alan | Nereye | Durum |
|---|---|---|
| Garson çağırma / hesap isteme kullanılsın mı? | Panel ayarı | [EVET / HAYIR] |
| Talepler arası minimum süre | Panel ayarı (sn) | [varsayılan 120] |
| Günlük talep üst sınırı (masa başına) | Panel ayarı | [varsayılan 20] |
| Tükendi işaretleri her gün kaçta sıfırlansın? | Panel ayarı | [varsayılan 04:00] |
| Tükendi ürünler menüde görünsün mü, gizlensin mi? | Panel ayarı | [görünsün / gizlensin] |
| Rezervasyon talebi alınsın mı? | Panel ayarı | [EVET / HAYIR] |
| Rezervasyon alanları | Form | [ad, telefon, tarih, saat, kişi, not] |
| KVKK / aydınlatma metni | `panel.html` + form | [METİN] |
| Günün önerisi / duyuru panelden yönetilsin mi? | Panel | [EVET / HAYIR] |
| "Bugün kapalı" panelden değiştirilsin mi? | Panel | [EVET / HAYIR] |
| Açılış/kapanış kontrol listesi maddeleri | Panel | [LİSTE] |
| Personel bildirimi sesi | Panel | [EVET / HAYIR] |
| Fiyat/telefon/SSS/puan | Mevcut dosyalar | [hâlâ bekliyor] |

---

## P0 — PERSONELİN EN ÇOK İŞİNE YARAYANLAR

### 1. Masadan garson / hesap çağrısı
- `masa.html` menü panelinde, mevcut "sipariş sözlü verilir / garson çağırma yoktur" notunun yerine iki büyük buton: **Garson çağır** ve **Hesap iste**. Yalnızca `?masa=N` varsa görünür.
- Butonlar `POST /table/request` çağırır: `{ masa: 1–99, type: "waiter" | "bill" }`.
- Worker yeni bir `OPS` Durable Object'te tutar (masa, tip, durum, oluşturma, kapanma). Rate limit: aynı masa+tür için 120 sn; masa başına günde 20.
- Yanıt: `{ ok: true, id, retryAfter }`. Masa sayfası "İletildi, personel geliyor" gösterir, butonu 2 dk devre dışı bırakır; hata olursa "Tekrar deneyin" + personeli sözlü çağırma notu.
- Panelde **Masa çağrıları** kartı: açık talepler (masa, tip, kaç dk önce), "Tamamlandı" butonu, 10 sn'de bir yenileme, yeni talepte `aria-live` + kısa ses/titreşim (izin varsa). Bugün/bu hafta toplam sayaçları.
- Uçlar: `GET /panel/requests`, `POST /panel/requests/close` (staff auth). Müşteriye açık uç yalnızca `POST /table/request`.
- Panel "Masa sayacı" ve "Buton ve bağlantılar" kartlarını bozmadan ekle.

### 2. "Bugün tükendi" yönetimi
- Panelde 24 ürünü kategori kategori listeleyen, her satırda **Var / Bugün yok** anahtarı olan kart.
- Worker `GET /menu/availability` (public, cache yok) ve `POST /panel/menu/availability` (staff auth) `{ itemId, available }`. Durum `OPS` DO'da; her gün 04:00'te otomatik sıfırla (Europe/Istanbul).
- `assets/js/menu-data.js` render sonrası availability çeker; tükendi ürünlerde mevcut `.is-soldout` + "Bugün yok" rozetini kullanır. Ana sayfa kartları, `menu.html` ve `masa.html` aynı durumu gösterir.
- Worker erişilemezse `data/menu.json` içindeki `available` alanına düşer; konsol hatası basmaz.
- Fiyat güncelleme panelden YAPILMAZ (tek kaynak `data/prices.csv` + deploy). Panel yalnızca "fiyatı eksik ürün" uyarısı gösterebilir.

### 3. Panelde hızlı "Bugün kapalı" ve duyuru
- Panelde **Durum** kartı: "Bugün kapalı" anahtarı + mesaj alanı + "Yayınla".
- Worker `GET /status` (public) ve `POST /panel/status` (staff auth). Yalnızca bugünün tarihi için geçerli; ertesi gün otomatik `site.json` değerine döner.
- `site-data.js` önce site.json'ı, sonra Worker override'ı kullanır; hata olursa statik değer kalır. Bant, hero pratik satırı ve `visit` durumu aynı kaynaktan.
- **Dikkat:** Worker override yalnızca `closedToday` + mesaj içindir; saatler (10:00–00:00) değiştirilemez.

---

## P1 — MÜŞTERİYİ MÜŞTERİYE ÇEVİREN OPERASYON

### 4. Rezervasyon talebi (yalnızca VERİ tablosunda EVET ise)
- `index.html` Ziyaret bölümüne `<details>` ile açılan "Rezervasyon talebi" formu: ad, telefon, tarih, saat, kişi (1–20), not (≤200), KVKK onayı.
- `POST /reservation` (public, honeypot + rate limit) → `OPS` DO'da `yeni` durumda saklanır; 30 gün sonra silinir.
- Panelde **Rezervasyonlar** kartı: tarih/saat, kişi, ad, `tel:` linki, WhatsApp ile yanıtla, durum (yeni / onaylandı / iptal). Bugün/yarın filtresi; en yeni üstte.
- Form gönderilince "Talebiniz alındı; personel onaylayacak" mesajı. Rezervasyon garantisi verilmez.
- WhatsApp alternatifi: `data-site-wa-message="Merhaba, rezervasyon yapmak istiyorum: tarih / saat / kişi sayısı"`.
- Panelden onay/iptal uçları staff auth; müşteriye e-posta/SMS yok.

### 5. Günün önerisi ve duyuruyu panelden yönet
- Panelde **Günün önerisi** kartı: ürün seç (menüden), kısa not, duyuru metni, "Yayınla / kaldır".
- `GET /daily` public + `POST /panel/daily` staff auth; tarih damgası bugün değilse site "Günün önerisi" yerine "Öne çıkan" gösterir (mevcut `dailyIsFresh` mantığı korunur).
- Worker yoksa `data/daily.json` aynen çalışır.

### 6. Masadan geri bildirim / yorum akışını güçlendir
- Masa "Yorum" sekmesinde mevcut Google yorum linkinin yanına "Garson çağır" ve "Hesap" kısayolları (P0 ile aynı uçlar).
- Yorum QR'ı ve `review` olayı korunur; sahte yorum/puan yok.

---

## P2 — VERİMLİLİK VE KONTROL

### 7. Panel PWA ve vardiya kontrol listesi
- `panel.html` için ayrı manifest + "Ana ekrana ekle"; çevrimdışıyken son sayılar ve "bağlantı yok" uyarısı.
- Açılış/kapanış kontrol listesi (`localStorage`, günlük sıfırlanır): kahve makinesi, vitrin, kasa, temizlik, ışıklar, kapı. İşaretlemeler cihazda kalır; sunucuya gönderilmez.
- Panelde "QR yazdır" kısayolu (`tools/qr.html`).

### 8. Rapor ve dışa aktarma
- Panelde tarih aralığı seçip **CSV indir**: masa çağrıları, rezervasyonlar, olay sayaçları (kişisel veri yok). Tarayıcıda üretilir; yeni bağımlılık yok.
- "Dün / bugün / bu hafta" özet; en yoğun saatler (yalnızca saat bazlı, kişisel veri yok).

### 9. Menü/masa küçük iyileştirmeler
- `masa.html` "sipariş sözlü verilir" notunu P0 sonrası güncelle.
- Tükendi ürünler aramada/filtrede görünür ama "Bugün yok" rozetiyle; sepet/ödeme yok.
- Menüde fiyat yoksa "Fiyat için sorunuz" kalır; CTA'larda fiyat vaadi olmaz.

---

## KABUL KRİTERLERİ (özet)

1. `?masa=5` ile açılan masa sayfasında iki buton görünür; tıklanınca Worker'a istek gider, 2 dk içinde ikinci istek engellenir; panelde 10 sn içinde görünür ve "Tamamlandı" ile kapanır.
2. Oturumsuz `GET /panel/requests` ve `POST /panel/requests/close` → **401**.
3. Panelde bir ürün "Bugün yok" yapılınca ana sayfa, `menu.html` ve `masa.html` aynı ürünü rozetli gösterir; ertesi gün 04:00'te (simüle edilerek) sıfırlanır.
4. "Bugün kapalı" açılınca site bandı ve hero pratik satırı güncellenir; ertesi gün otomatik döner; Worker kapalıyken site.json değeri korunur.
5. Rezervasyon EVET ise form doğrulaması, honeypot, 30 gün saklama ve panel listesi çalışır; HAYIR ise form hiç yayınlanmaz.
6. Tüm yeni panel kartları klavye ile kullanılabilir; 375 px'te taşma yok; 44 px altı hedef yok.
7. `panel.html`, `masa.html`, `menu.html`, `index.html` konsolu temiz; Lighthouse a11y/BP/SEO 100 korunur.
8. `sw.js` sürümü artırılmış; yeni dosyalar önbellekte; `README.md` + `worker/README.md` uç tabloları güncel.

## RAPOR

- Madde madde **geçti / kaldı / doğrulanamadı** + kanıt.
- Veri bekleyen alanlar ve hangi dosyaya yazılacağı.
- Yeni uçların listesi, örnek istek/yanıt, 401/400/429 davranışı.
- Kişisel veri akışı ve saklama süresi.
- Site dışı hatırlatmalar (Google profili, telefon/fiyat, NAP, Search Console).
