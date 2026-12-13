# Prompt — Coffee The Muse: hataları düzelt, ziyaretçiyi müşteriye çevir

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> Repo: `C:\Users\baris\coffee the muse` · Canlı: https://codewizardgenius.github.io/coffee-the-muse/ · Dal: `main` (origin ile eşit, push edilmemiş commit yok).

Mevcut tasarım dilini, scrollytelling hikâyeyi, alerjen filtresini, canlı açık/kapalı bandını ve gömülü haritayı KORU; sıfırdan yazma, gereksiz UI ekleme.

---

## ÖNCE DENETLE — BU MADDELERİN BİR KISMI KODDA ZATEN VAR

Bu liste canlı sitenin daha eski bir denetiminden çıktı; repo o zamandan beri ilerledi. **Hiçbir maddeye kod yazmadan önce mevcut durumu localde test et.** Madde zaten çalışıyorsa dokunma, raporda "zaten var — geçti" yaz ve kanıtla; yalnızca eksik/bozuk kısmı düzelt. Kodda görülen mevcut durum (2026-12-09):

- **Lightbox** (madde 1): `main.js` içinde açma, önceki/sonraki, `<dialog>` + `showModal`, kapanınca placeholder'a dönme kodu var. Hata varsa büyük olasılıkla CSS'te veya görselin boyutlanmasında — önce yeniden üret, sonra düzelt.
- **Yol tarifi** (madde 8): `data-site-maps` linkleri zaten `maps/dir/?api=1&destination=41.171321,27.4963077&destination_place_id=…` ve `site-data.js` site.json'dan üretiyor. Yalnızca doğrula.
- **Mobil alt bar** (madde 9): `index.html` ve `menu.html`'de `.quick-bar` (Ara / WhatsApp / Yol tarifi, safe-area, `.quick-bar-page` alt boşluğu) zaten var; Ara ve WhatsApp numara olmadığı için gizli. Yeni bar YAPMA; mevcut olanı 375px'te ölç, eksik varsa düzelt. `masa.html`'de yok — orada gerekip gerekmediğini değerlendir (masadaki müşteriye "Yol tarifi" gereksiz olabilir).
- **Hero pratik bilgi** (madde 10): `.hero__practice` → "Her gün 10:00–00:00 · Muratlı merkez" (`data-site-hours`) zaten var. Doğrula.
- **Anahtar kelimeli üst yazı** (madde 13): hero eyebrow "Muratlı'da kahve & tatlı · Özenle demlenmiş" zaten var. Menü hero'sunda eşdeğeri var mı kontrol et.
- **SSS** (madde 12): `index.html`'de yorum satırı içinde SSS taslağı var. Üzerine yaz, ikinci taslak açma.
- **Preload** (madde 16): hero poster preload zaten var. Diğer `<img>`'lerin width/height/lazy durumunu tek tek say.
- **"& Fiyatlar" ifadesi** sitenin hiçbir yerinde yok; madde 6'nın o yedek kısmı geçersiz. CTA metinlerinin fiyat vaadi içermediğini doğrula, o kadar.
- **Fiyatlar**: 24 ürünün 24'ünde `price: null`; ana sayfada 6 öne çıkan ürün kartı var.

Canlı site ile local aynı commit'te (`origin/main` = `main`). Canlıda gördüğün bir hata localde yoksa GitHub Pages yayın gecikmesi veya service worker önbelleği olabilir — raporda belirt.

---

## KESİN KURALLAR

- **Uydurma yok.** Fiyat, telefon, ürün, puan/yorum, SSS cevabı uydurma. Veri yoksa o öğeyi yayınlama, raporda "veri bekliyor" diye listele.
- **Açılış saati TEYİTLİ: her gün 10:00–00:00.** Sitedeki saat doğru, Google İşletme Profili'ndeki 09:00 YANLIŞ. Sitedeki saati Google'a göre değiştirme.
- **Mevcut altyapıyı kullan, paralel kaynak açma.** Bu repoda zaten var:
  - `data/site.json` → adres, telefon, WhatsApp, saatler, koordinat, Instagram, Google linkleri (tek kaynak). Telefon/WhatsApp boş: `"phone": ""`, `"whatsapp": ""`.
  - `data/prices.csv` → `node scripts/apply-prices.mjs` → `data/menu.json` → `node scripts/render-menu.mjs` (menu.html statik içeriği buradan üretiliyor; "Fiyat için sorunuz" metnini HTML'de elle değil generator'da değiştir).
  - `node scripts/render-seo.mjs` → statik adres/saat, JSON-LD, geo meta, sitemap. `robots.txt`, `sitemap.xml`, `llms.txt` zaten var; yeniden yazma, güncelle.
  - `assets/js/site-data.js` + `data-site-phone`, `data-site-whatsapp`, `data-site-maps`, `data-site-review` öznitelikleri: linkler site.json'dan dolar, veri yoksa `hidden` kalır.
  - WhatsApp hazır mesajı `data-site-wa-message` özniteliğiyle verilir (mevcut örnek: `.quick-bar` içinde). Yeni mesajlar için aynı yöntemi kullan.
  - `assets/js/analytics.js` bu özniteliklere tıklamayı `call` / `whatsapp` / `directions` / `review` olarak sayar. Yeni CTA'lar **bu öznitelikleri kullansın**; yeni olay adı gerekiyorsa hem `assets/js/analytics.js` hem `worker/src/index.js` izin listesine hem `assets/js/panel.js` etiketlerine ekle.
- **Diğer sayfaları kırma:** `masa.html?masa=N` (QR masa menüsü, WhatsApp mesajına "(Masa N)" ekler), `menu.html?masa=N`, `loyalty.html`, `panel.html`, `tools/qr.html`, `offline.html`, `404.html`. Ortak CSS/JS değişikliklerinden sonra bunları da aç, konsol hatası olmadığını doğrula.
- **Service worker:** `sw.js` içindeki `VERSION` (şu an `muse-v25`) her yayında bir artırılsın; değişen/yeni dosyalar çekirdek önbellek listesine eklensin. Testleri SW kaydı silinmiş / hard reload ile yap ki eski önbellek sonucu yanıltmasın.
- **Localde test:** `.claude/launch.json` içindeki `site` sunucusu (`python -m http.server 4173`). Ana sayfa, menu.html ve masa.html'i açıp her maddeyi bizzat test et; test etmeden "tamam" deme.
- **Kanıt:** Her madde için kabul kriterini tek tek doğrula; raporda madde madde **geçti / kaldı / doğrulanamadı** yaz, ekran görüntüsü veya gözlenen çıktıyla kanıtla.
- **Commit/push öncesi** özet ver, onayımı bekle. Mantıklı parçalara böl (P0 / P1 / P2 ayrı commit).

---

## VERİ (ben dolduracağım — boşsa ilgili öğe gizli kalır)

| Alan | Nereye yazılacak | Durum |
|---|---|---|
| Telefon | `data/site.json` → `phone` | [TELEFON — 05xx xxx xx xx] |
| WhatsApp | `data/site.json` → `whatsapp` (ülke kodlu rakam, ör. 905xxxxxxxxx) | [WHATSAPP] |
| 24 ürün fiyatı | `data/prices.csv` → `price` sütunu | [FİYAT LİSTESİ] |
| Rezervasyon alınıyor mu | — | [EVET / HAYIR] |
| Paket servis / sipariş var mı | — | [EVET / HAYIR] |
| Yemek var mı (Instagram'da pizza/waffle/burger var) | — | [EVET + ürünler/fiyat / HAYIR] |
| SSS cevapları | — | [SSS CEVAPLARI] |
| Google puanı + yorum sayısı | — | [PUAN / YORUM SAYISI] |
| Fiyat aralığı (JSON-LD `priceRange`) | — | [₺ / ₺₺ / ₺₺₺] |

Teyitli, doldurulmuş olanlar: adres (Muradiye Mah., Erol Okyay Cd. No:50, 59700 Muratlı/Tekirdağ), koordinat (41.171321, 27.4963077), saat (her gün 10:00–00:00), Instagram, Google Maps / yorum linkleri — hepsi `data/site.json` içinde.

---

## P0 — BOZUK OLANLARI DÜZELT

1. **Galeri lightbox** (`index.html` `#lightbox`, `assets/js/main.js` "Gallery lightbox"): fotoğrafa tıklayınca büyük fotoğraf gerçekten görünsün (şu an 1×1 boş SVG kalıyor olabilir — 800/1400 webp yolu doğru atanmalı). Önceki/sonraki (butonlar + ←/→ tuşları), Esc ile kapatma, odak tuzağı, kapanınca odağın tıklanan fotoğrafa dönmesi, arka planın kaydırılmaması.
2. **Canlı durum bandı içeriği kırpmasın:** scrollytelling sahne sayacı ve menü hero üst yazısı bandın arkasında kalmasın (bandı akışa al veya üst boşlukları banda göre hesapla). Bant açık, kapalı ve `closedToday` (bugün kapalı mesajı) durumlarında test et; 375px ve masaüstünde.
3. **Menü kategori atlamaları:** başlık sticky barın altında kalmasın (`scroll-margin-top`, sticky bar + bant yüksekliğine göre). Hem nav linkleri hem chip'ler hem `#hedef` ile doğrudan iniş.
4. **Loader** ("Kahve hikâyemiz demleniyor…" / "Menü hazırlanıyor…") işi bitince DOM'dan tamamen kalksın; soluk kalıntı, tıklamayı engelleyen katman bırakmasın. JS hata verse bile en geç birkaç saniyede kalksın.
5. **Footer'daki büyük boşluğu** kaldır (ana sayfa + menu.html).

## P1 — ZİYARETÇİYİ MÜŞTERİYE ÇEVİR

6. **Fiyatlar:** `data/prices.csv` doluysa `apply-prices.mjs` + `render-menu.mjs` ile hem ana sayfa kartlarına hem menu.html'e hem masa.html'e bas; "Fiyat için sorunuz" metinlerini kaldır. Fiyat biçimi tutarlı olsun (ör. `120 ₺`); `render-menu.mjs` JSON-LD'ye de fiyatı yazıyor (`"price"`), orada da doğru çıktığını kontrol et. Fiyat listesi gelmezse hiçbir CTA/meta metni fiyat vaat etmesin. Kısmi liste gelirse yalnızca fiyatı olan ürünlerde göster, diğerlerinde "Fiyat için sorunuz" kalsın.
7. **Telefon + WhatsApp:** site.json'a girilince header (masaüstünde görünür), Ziyaret kartı ve footer'da `tel:` linki görünsün (mevcut `data-site-phone` kancaları). WhatsApp (`wa.me`) hazır mesajla açılsın: "Merhaba, Coffee The Muse hakkında bilgi almak istiyorum." Rezervasyon EVET ise ayrı hazır mesajlı WhatsApp CTA'sı ("Merhaba, rezervasyon yapmak istiyorum: tarih / saat / kişi sayısı"); masa sayfasındaki "(Masa N)" eki bozulmasın. Mesajlar URL-encode edilsin, Türkçe karakterler doğru gelsin.
8. **Yol tarifi:** tüm yol tarifi linklerini önceden dolu rotaya çevir: `https://www.google.com/maps/dir/?api=1&destination=41.171321,27.4963077&destination_place_id=ChIJe3Ecpj6TtBQRd9V6GrX38vc` (değerleri site.json'dan üret, elle gömme). Gömülü harita aynen kalsın.
9. **Mobil sabit alt bar (375px):** mevcut `.quick-bar`'ı kullan (Ara / WhatsApp / Yol Tarifi; menu.html'de tıklamalar `menu_quickbar` olarak sayılıyor). Veri olmayan buton gizli kalsın; tek buton kaldığında da düzgün görünsün. Safe-area uyumlu, içeriği/footer'ı ve lightbox/SSS'yi kapatmasın; klavye açıkken (menü araması) bar inputun üstüne binmesin. 375px'te yatay taşma, kesilen hero metni ve 44px altı dokunma hedefi olmadığını localde ölçüp kanıtla.
10. **Hero'ya tek satır pratik bilgi:** "Her gün 10:00–00:00 · Muratlı merkez" — metin site.json saatlerinden üretilsin, canlı bantla aynı kaynaktan beslensin. Saati simüle ederek test et: 09:59 kapalı, 10:00 açık, 23:59 açık, 00:00 kapalı (gece yarısı geçişi `close: "24:00"` olarak tutuluyor; Europe/Istanbul saat dilimiyle).

## P2 — İÇERİK, SEO/GEO, GÜVEN

11. **Menü uyumu:** Yemek EVET ise `data/menu.json`'a kategori olarak ekle (alerjen alanlarıyla; görsel yoksa görselsiz kart), menu.html + masa.html'de görünsün. HAYIR ise raporda belirt ve Instagram bio linkini site menüsüne çevirmeyi öner.
12. **SSS bölümü** (ana sayfada Ziyaret öncesi): Wi-Fi, çalışmak/ders için uygunluk, otopark, bitkisel süt, alerjen bilgisi, grup/toplu rezervasyon, paket servis. Cevap gelmeyen soruyu yayınlama (HTML yorumu/taslak olarak bırak) ve raporda listele. Erişilebilir aç/kapa (`<details>/<summary>`). FAQPage JSON-LD yalnızca yayınlanan soru-cevaplarla birebir aynı olsun; hiç cevap yoksa FAQPage ekleme.
13. **SEO/GEO** — mevcut title/meta/OG/Twitter/canonical ve JSON-LD'yi denetle, eksikleri tamamla (yeniden yazma):
    - `CafeOrCoffeeShop` JSON-LD `render-seo.mjs` üzerinden: adres, telefon (varsa), `openingHoursSpecification` her gün 10:00–24:00, `geo`, `sameAs` Instagram, `hasMenu` menu.html, `priceRange` (varsa), `url`, `image`. menu.html'e de uygun JSON-LD (Menu veya aynı işletme referansı).
    - H1'leri bozmadan hero üst yazısına "Muratlı'da kahve & tatlı" gibi anahtar kelimeli satır.
    - `sitemap.xml` `lastmod` güncel; `robots.txt` mevcut Disallow'ları koru (panel, qr, tools, offline, worker, scripts) — `masa.html` ve `loyalty.html` için noindex/Disallow gerekip gerekmediğini değerlendir. Proje sitesi olduğu için repo'daki robots.txt domain kökünde değil (`codewizardgenius.github.io/robots.txt` bu repo ile kontrol edilemez) — raporda belirt; sitemap'i Search Console'a elle göndermeyi hatırlat (doğrulama dosyası `google5a42137c80b0ab01.html` mevcut).
    - `llms.txt`: saat 10:00–00:00, telefon (varsa), SSS özeti (yalnızca yayınlananlar), menü kategorileri.
    - Doğrulama: JSON-LD'yi parse et (geçerli JSON), Rich Results / Schema validator'da test edilebiliyorsa sonucunu ekle; edilemiyorsa "doğrulanamadı" yaz.
14. **Yorum/güven:** Puan/yorum sayısı teyidi gelirse Ziyaret bölümünde "Google'da X,X ★ · N yorum" olarak göster (tarihini site.json'a yaz, JSON-LD'ye `aggregateRating` EKLEME — Google kendi kaydı için self-serving review'i yok sayar/cezalandırabilir). "Google'da değerlendir" linkini ve yorum QR'ını koru. Sahte yorum metni yazma.
15. **Erişilebilirlik:** küçük harf aralıklı yazıların kontrastını ölç (değerleri raporda ver), WCAG AA (4.5:1, büyük metin 3:1) altını düzelt; fotoğraf/video üstü metinlerde okunabilirliği doğrula; klavye ile tüm CTA'lar ve lightbox kullanılabilir, görünür odak halkası var; `prefers-reduced-motion`'da scrollytelling (GSAP/ScrollTrigger + Lenis) animasyonları sakinleşsin, hero videosu otomatik oynamasın (poster göster).
16. **Performans:** görsellerde `width`/`height` (CLS yok), hero poster (`assets/img/hero-poster.webp`) preload, diğer görseller `loading="lazy"`; hero videosu (`assets/coffee-hero.mp4`) LCP'yi bloklamasın. Lighthouse mobil skorlarını (Performance / Accessibility / Best Practices / SEO + LCP, CLS) **değişiklik öncesi ve sonrası** raporda ver — `npx lighthouse http://localhost:4173/ --preset=mobile` (ve menu.html). Çalıştırılamazsa "doğrulanamadı" yaz, uydurma skor yazma.

---

## RAPOR

1. Madde madde (1–16) sonuç: geçti / kaldı / doğrulanamadı + kanıt (ekran görüntüsü, ölçüm, konsol çıktısı).
2. Kırılmadığını kontrol ettiğin diğer sayfalar (masa, loyalty, panel, offline, 404) ve sonuç.
3. Veri bekleyen alanların listesi (yukarıdaki tablodan boş kalanlar) ve her birinin hangi dosyaya yazılacağı.
4. `data/site.json` içindeki eskimiş `_todo` maddelerini temizle (ör. "Saatler Google Maps kaydından alındı; işletme teyit etmeli" — artık teyitli) ve raporda belirt.
5. **Site dışı işler** (kodla yapılamaz, bana hatırlat):
   1. **ÖNCELİKLİ** — Google İşletme Profili'nde açılış saatini 09:00 → 10:00 olarak düzelt (her gün 10:00–00:00); siteyle birebir aynı olsun.
   2. Google İşletme Profili'ne telefon + web sitesi (https://codewizardgenius.github.io/coffee-the-muse/) ve menü linki (…/menu.html) ekle.
   3. İkinci "Coffee The Muse Restaurant" kaydını birleştir/sahiplen; orada da yanlış saat/bilgi varsa düzelt.
   4. Instagram bio linkini siteye (veya menüye) çevir.
   5. Search Console'a sitemap.xml'i gönder, yayından sonra ana sayfa + menü için "URL denetimi → dizine eklenmeyi iste".
   6. Telefon/WhatsApp, fiyat ve saat bilgilerinin Instagram, Google ve sitede aynı olduğunu kontrol et (NAP tutarlılığı).
