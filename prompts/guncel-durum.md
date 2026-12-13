# Prompt — Coffee The Muse: güncel durum ve kalan işler

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> Repo: `C:\Users\baris\coffee the muse` · Canlı: https://codewizardgenius.github.io/coffee-the-muse/ · Dal: `main` (origin ile eşit)
> HEAD: `6eb05d8` · Worker: `coffee-the-muse-loyalty` (deploy tamam, sürüm `bfc53054`)

Site ve işletme operasyon paneli büyük ölçüde bitti ve canlıda çalışıyor. Bu prompt; neyin bittiğini, şu an tek takılı noktayı (GitHub Pages dağıtımı) ve veri bekleyen işleri tek dosyada toplar.

---

## KESİN KURALLAR

- **Uydurma yok.** Fiyat, ürün, SSS cevabı, puan/yorum uydurma. Veri yoksa öğeyi yayınlama, "veri bekliyor" diye listele.
- **Açılış saati TEYİTLİ: her gün 10:00–00:00.** Google İşletme Profili'ndeki 09:00 yanlış; site saatini Google'a göre değiştirme.
- **Mevcut altyapıyı kullan, paralel sistem açma:**
  - `data/site.json` tek kaynak (adres, telefon, WhatsApp, saat, koordinat, Instagram, Google linkleri, `placeId`, el ile puan alanları).
  - `data/prices.csv` → `node scripts/apply-prices.mjs` → `data/menu.json` → `node scripts/render-menu.mjs`.
  - `node scripts/render-seo.mjs` → statik adres/saat, JSON-LD, geo meta, sitemap.
  - Worker: `worker/src/index.js` + Durable Objects (`CARDS`, `TOKENS`, `AUTH`, `STATS`, `INDEX`, `OPS`). Panel uçları `readStaff()` Bearer token ile korunur (yoksa 401).
  - Google yorumları: `GET /reviews` (Worker, Places API (New)); anahtar yalnızca `GOOGLE_PLACES_API_KEY` secret'ında, tarayıcıya gitmez.
  - `assets/js/site-data.js` `data-site-*` kancaları linkleri doldurur; veri yoksa `hidden`.
- **Diğer sayfaları kırma:** `masa.html?masa=N`, `menu.html?masa=N`, `loyalty.html`, `panel.html`, `tools/qr.html`, `offline.html`, `404.html`. Ortak CSS/JS sonrası hepsini aç, konsolu kontrol et.
- **Service worker:** repo `muse-v30` (canlıda şu an v29 — dağıtım bekliyor). Her yayında artır; testleri SW silinmiş / hard reload ile yap.
- **Local test:** `python -m http.server 4173` + `cd worker && npx wrangler dev --port 8787` (`worker/.dev.vars`, gitignored; yerel PIN hash'i burada). Playwright kurulu: `C:\Users\baris\AppData\Local\Temp\opencode\pwtest`.
- **Kanıt:** madde madde geçti / kaldı / doğrulanamadı + gözlenen çıktı.
- **Commit/push:** özet ver, onay bekle; mantıklı parçalara böl, kısa Türkçe commit mesajı, imzasız. Pushsuz commit birikmesin.

---

## 1) ACİL: GitHub Pages dağıtımı takılı (kod hazır, canlı eski sürümde)

- Commit `2b15515` (yorumlar) ve `6eb05d8` (boş tetik commit) pushlandı ama **canlı site hâlâ eski sürüm**: `sw.js` v29, ana sayfada yorum kartı yok.
- İlk dağıtım (`49151897718`) `deploy` işinde `syncing_files` aşamasında ~5 dk sonra zaman aşımına uğradı ("Deployment failed, try again later") — kod hatası değil, build başarılıydı.
- `gh run rerun --failed` ile yeniden koşulan deneme 12+ dakikadır `queued`; taze dağıtım `49153889314` de 5+ dakikadır `in_progress` (build ✓, deploy takılı).
- **İlk iş:** `gh run list --repo CodeWizardGenius/coffee-the-muse --limit 5` ile durumu kontrol et. Dağıtım tamamlanmazsa başarısız işi yeniden koş veya yeni boş commit ile tetikle.
- Dağıtım sonrası doğrula:
  - Canlı `/` içinde `data-site-reviews-list` var mı, `sw.js` v30 mu?
  - Ana sayfa Ziyaret bölümünde puan bloğu görünür mü ("4,.. ★ · 4 yorum"), en fazla 3 yorum kartı render ediliyor mu?
  - Konsol temiz mi, 375px/1440px taşma yok mu? Ekran görüntüsü al.
- Not: Worker tarafı sorunsuz: canlı `GET /reviews` → `200`, `{ rating: 4, count: 4, reviews: [...] }` dönüyor. Sorun yalnızca Pages dağıtımında.

## 2) VERİ BEKLEYEN İŞLER

| Alan | Nereye | Durum |
|---|---|---|
| 24 ürün fiyatı | `data/prices.csv` → `price` sütunu (şu an 0/24 dolu) | [FİYAT LİSTESİ] |
| Rezervasyon alınıyor mu? | Panel ayarı (EVET ise form + panel listesi; HAYIR ise hiçbiri yayınlanmaz) | [EVET / HAYIR] |
| Paket servis / sipariş var mı? | SSS + Ziyaret metni | [EVET / HAYIR] |
| Yemek var mı (Instagram'da pizza/waffle/burger) | `data/menu.json`'a kategori veya rapor notu | [EVET + ürünler / HAYIR] |
| SSS cevapları (7 soru) | Ana sayfa SSS bölümü + FAQPage JSON-LD (yalnızca yayınlananlarla birebir) | [CEVAPLAR] |
| Google puanı/yorumu | Artık API'den geliyor; el ile değer yalnızca yedek (`rating`/`reviewCount`/`ratingUpdated`) | otomatik |
| Fiyat aralığı (`priceRange`) | JSON-LD (veri yoksa ekleme) | [₺ / ₺₺ / ₺₺₺] |

Fiyatlar gelince: `node scripts/apply-prices.mjs` → `node scripts/render-menu.mjs` → `node scripts/render-seo.mjs` → test → commit/push. "Fiyat için sorunuz" metinleri generator'dan değişir, HTML'de elle arama.

SSS taslağı `index.html` içinde HTML yorumu olarak duruyor (Wi-Fi, çalışma/ders, otopark, bitkisel süt, alerjen, grup rezervasyonu, paket servis). Cevap gelmeyen soruyu yayınlama.

## 3) SİTE DIŞI İŞLER (kullanıcı yapacak; hatırlat ve canlıdan doğrula)

1. **Google İşletme Profili** (`business.google.com`): saatleri 09:00 → **10:00–00:00** (her gün), telefon **+90 551 361 59 59**, web sitesi `https://codewizardgenius.github.io/coffee-the-muse/`, menü `.../menu.html`, adres/kategori kontrolü.
   - Not: Google, uygulama içi tarayıcıda girişi "tarayıcı güvenli değil" diye engelliyor; kullanıcı kendi Chrome/Edge'inde girmek zorunda.
2. İkinci **"Coffee The Muse Restaurant"** kaydını sahiplen/birleştir; yanlış bilgileri düzelt.
3. **Instagram** bio linkini siteye (veya menüye) çevir.
4. **Search Console**: `sitemap.xml` gönder (doğrulama dosyası `google5a42137c80b0ab01.html` mevcut), ana sayfa + menü için URL denetimi iste.
5. **NAP tutarlılığı:** telefon/adres/saat Instagram, Google ve sitede aynı olsun.

## 4) TAMAMLANMIŞ AŞAMALAR (tekrar yapma, bozma)

- **Aşama 1–2:** canlı açık/kapalı bandı, masa akışı sadeleştirme, kart birleştirme, ölçüm altyapısı.
- **Aşama 3 + düzeltmeler:** ana sayfadan menüye tek dokunuş; `menu_*` olayları (Worker izin listesi + panel etiketleri eşit), scroll-spy, hash inişi.
- **Ölçüm paneli:** `GET /panel/events` + panelde etkileşim tablosu.
- **Site geliştirme P0:** lightbox (gerçek boyut, prev/next, ok tuşları, Esc, odak tuzağı + dönüş), bandın içeriği kırpmaması (`--status-offset` gerçek bant yüksekliğinden), menü `scroll-margin-top`, loader'ın DOM'dan tamamen kalkması (+4 sn yedek script), footer boşluğu.
- **Site geliştirme P1/P2:** tek adım rota (`maps/dir` + `destination_place_id`, site.json'dan üretilir), mobil alt bar (Ara/WhatsApp/Yol Tarifi, safe-area), hero pratik satırı (site.json saatlerinden), SSS hariç SEO/GEO (`llms.txt`, sitemap, JSON-LD; veri olmayan `priceRange` kaldırıldı), kontrast düzeltmeleri (AA), `prefers-reduced-motion`, görsel `width/height` + preload/lazy. Lighthouse canlı: performans 92–97, a11y/BP/SEO 100.
- **Telefon/WhatsApp:** `+90 551 361 59 59` / `905513615959` site.json'da; header (masaüstü), Ziyaret, footer, alt bar otomatik görünüyor. Hazır mesaj: "Merhaba, Coffee The Muse hakkında bilgi almak istiyorum." (masa mesajına "(Masa N)" eklenir).
- **İşletme operasyonu P0:** masadan "Garson çağır / Hesap iste" (`POST /table/request`, 120 sn cooldown, günde 20/masa), panel canlı çağrı listesi, "Bugün tükendi" yönetimi (her gün 04:00 sıfırlama; ana sayfa/menü/masa aynı rozet), panelden "Bugün kapalı" + duyuru (`/status` override yalnızca o gün), operasyon ayarları.
- **İşletme operasyonu P1:** panelden günün önerisi/duyuru (`/daily`), masa yorum sekmesinde çağrı kısayolları. Rezervasyon bilinçli olarak yok (veri gelmedi).
- **İşletme operasyonu P2:** panel PWA (`panel.webmanifest`, "Ana ekrana ekle"), vardiya kontrol listesi (yalnızca cihazda), rapor + CSV dışa aktarma (`/panel/report`).
- **Google yorumları:** `GET /reviews` Worker ucu + sitede puan bloğu ve en fazla 3 yorum kartı; 1 saat edge cache; anahtar yoksa/hata olursa site.json el değerlerine düşer. Kod pushlandı (`2b15515`), Worker deploy edildi ve canlı uç çalışıyor; **Pages dağıtımı bekliyor** (bkz. bölüm 1).

## 5) CANLI UÇLAR (Worker)

`/health`, `/panel/login`, `/panel/token`, `/panel/stats`, `/panel/events`, `/stamp`, `/redeem`, `/card/:id`, `/card/register`, `/card/recover`, `/scan`, `/event`, `/table/request`, `/menu/availability`, `/status`, `/daily`, `/panel/requests`, `/panel/requests/close`, `/panel/menu/availability`, `/panel/status`, `/panel/settings`, `/panel/daily`, `/panel/report`, `/reviews`

## 6) RAPOR FORMATI

1. Bölüm 1 (dağıtım) sonucu + kanıt (canlı marker'lar, ekran görüntüsü).
2. Veri bekleyen alanlar ve yazılacakları dosyalar.
3. Kontrol edilen sayfalar (index, menu, masa, loyalty, panel, offline, 404) ve konsol durumu.
4. Site dışı maddelerin güncel durumu.
