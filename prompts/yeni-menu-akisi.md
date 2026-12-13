# Prompt — Ana sayfadan Menü & Fiyatlara tek dokunuşla erişim

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> **Fiyatlar**: Aşağıdaki `data/prices.csv` tablosunu gerçek fiyatlarla doldurup prompt'la birlikte verin. Fiyatlar uydurulmamalı.

---

## Bağlam

Proje: Coffee The Muse (Muratlı) — statik site, HTML + CSS + vanilla JS, GitHub Pages, build adımı yok.
Menü verisi tek kaynaktan gelir: `data/menu.json` (4 kategori, 24 ürün). Tam menü sayfası `menu.html` zaten var
(kategori çubuğu, arama, alerjen filtresi, `#item-<id>` çapaları, `#espresso-bar` / `#demleme` / `#soguk` / `#tatli` bölümleri).
`menu.html` içeriği `scripts/render-menu.mjs` ile statik olarak üretilir; fiyatlar `scripts/apply-prices.mjs` ile `data/prices.csv` → `data/menu.json` aktarılır.

### Şu anki sorunlar

1. **Ana sayfadan menüye ulaşmak dolaylı.** Üst menüdeki, mobil menüdeki ve alt bilgideki "Menü" bağlantıları `index.html#menu`
   bölümüne kaydırıyor; orada sadece 6 öne çıkan ürün var. Tam menüye gitmek için sayfanın ortasındaki "Tüm menüyü görün" linkini bulmak gerekiyor.
2. **Hero'da menü çağrısı yok.** İlk ekranda yalnızca "Kaydır" var; ziyaretçinin en sık aradığı şey (menü/fiyat) ilk ekranda görünmüyor.
3. **Yanıltıcı ok.** "Tüm menüyü görün" başka sayfaya gittiği halde `↓` oku kullanıyor.
4. **Öne çıkan kartlar tıklanmıyor.** Ana sayfadaki ürün kartları menüdeki ilgili ürüne götürmüyor.
5. **Mobil hızlı çubukta "Menü" en sonda** (Ara · WhatsApp · Yol Tarifi · Menü).
6. **Fiyat yok.** 24 ürünün hepsinde `price: null`; her yerde "Fiyat için sorunuz" yazıyor. `data/prices.csv` dosyası yok.

## Hedef akış

Ana sayfanın **her noktasından en fazla 1 dokunuşla** tam menüye ve fiyatlara ulaşılabilmeli:

```
Ana sayfa
├─ Hero: [Menü & Fiyatlar →]  (birincil)   [Yol tarifi ↗] (ikincil)
├─ Üst menü / mobil menü / alt bilgi: "Menü" → menu.html
├─ "Menüden seçmeler" bölümü
│   ├─ Kategori çipleri: Espresso · Demleme · Soğuk · Tatlı & Fırın → menu.html#<kategori>
│   ├─ 6 öne çıkan kart (fiyatlı) → menu.html#item-<id>
│   └─ [Tüm menü ve fiyatlar →] → menu.html
└─ Mobil hızlı çubuk: Menü ilk sırada ve vurgulu → menu.html
```

## Yapılacaklar

1. **Hero CTA** — `index.html` hero metninin altına iki buton ekle: birincil "Menü & Fiyatlar" (`menu.html`, `data-track="menu"`),
   ikincil "Yol tarifi" (`data-site-maps`). Mevcut `.btn` sınıflarını ve hero animasyon düzenini kullan; mobilde ilk ekranda, "Kaydır" ile çakışmadan görünmeli.
2. **Navigasyon** — `index.html` içindeki üst menü (`.desktop-nav`), mobil menü (`.overlay-nav`) ve alt bilgi menüsünde "Menü" bağlantısını
   `menu.html` yap, oku `↗` yerine `→` kullan (sayfa içi kaydırma değil). `data-nav="menu"` vurgusunun (scroll-spy) bozulmadığını `assets/js/main.js` içinde kontrol et;
   gerekirse "Menüden seçmeler" bölümü için scroll-spy'ı kaldır veya ayrı tut.
3. **Menüden seçmeler bölümü** — başlığın altına kategori çiplerini ekle (veriyi `data/menu.json` `categories` dizisinden render et, sabit yazma).
   `assets/js/menu-data.js` içindeki öne çıkan kart şablonunu her kartı `menu.html#item-<id>` bağlantısına saracak şekilde güncelle
   (tüm kart tıklanabilir, odak halkası görünür, en az 44px dokunma alanı). Alt linki "Tüm menü ve fiyatlar" olarak değiştir, oku `→` yap.
4. **Hızlı çubuk** — `.quick-bar` içinde "Menü"yü ilk sıraya al ve aktif/vurgulu stil ver (`assets/css/style.css`).
5. **Hedefe iniş** — `menu.html#item-<id>` ve `#<kategori>` ile açıldığında yapışkan başlık ve kategori çubuğu ürünü örtmesin
   (`scroll-margin-top`), hedef ürün kısa bir vurgu animasyonuyla belirsin (`prefers-reduced-motion`'a saygı göster). Arama/filtre aktifken hedef gizlenmesin.
6. **Fiyatlar** — kullanıcının verdiği tabloyla `data/prices.csv` oluştur, `node scripts/apply-prices.mjs` ve ardından `node scripts/render-menu.mjs` çalıştır.
   Tabloda boş bırakılan ürünler `null` kalsın ve "Fiyat için sorunuz" göstersin. **Fiyat uydurma.** Tablo verilmediyse bu adımı atla ve raporda belirt.
   İsteğe bağlı: `data/menu.json`'a `pricesUpdated` (YYYY-AA-GG) alanı ekleyip menü sayfasında "Fiyatlar: 06.12.2026 itibarıyla" notu göster.
7. **Önbellek** — `sw.js` içindeki `VERSION`'u bir artır (şu an `muse-v21`), değişen dosyaların önbellek listesinde olduğunu kontrol et.
8. **Ölçüm** — yeni bağlantılara `data-track` ekle (`menu-hero`, `menu-nav`, `menu-chip`, `menu-card`, `menu-quickbar`) ve `assets/js/analytics.js`'in bunları kaydettiğini doğrula.
9. **Masa akışı bozulmasın** — `masa.html?masa=N` ve `menu.html?masa=N` (masa rozeti, WhatsApp "(Masa N)") aynen çalışmaya devam etmeli.

## Kabul ölçütleri

- Ana sayfada herhangi bir kaydırma konumundan tam menüye **1 dokunuş** (mobil: hızlı çubuk; masaüstü: üst menü).
- Hero ilk ekranında 375×812 ve 1440×900 görünümlerde "Menü & Fiyatlar" butonu görünür.
- Öne çıkan karta dokununca `menu.html` ilgili ürüne iner; ürün başlığın altında kalmaz.
- Kategori çipi ilgili kategoriye iner.
- Fiyatı girilen ürünler ana sayfada ve menüde "₺" ile görünür; diğerleri "Fiyat için sorunuz".
- JS kapalıyken (`<noscript>`) tüm bağlantılar yine `menu.html`'e gider.
- Konsolda hata yok; `python -m http.server 4173` ile yerelde tarayıcıda doğrulanmış, ekran görüntüsü paylaşılmış.
- Commit mesajı Türkçe, mevcut stilde: "Aşama 3: ana sayfadan menüye tek dokunuş, fiyatlar".

---

## data/prices.csv (doldurun)

Fiyat tam sayı TL. Bilmediğinizi boş bırakın.

```csv
id,price
espresso,
doppio,
americano,
flat-white,
cappuccino,
latte,
cortado,
mocha,
v60,
chemex,
french-press,
filtre,
cold-brew,
cold-brew-tonic,
iced-latte,
iced-americano,
iced-flat-white,
affogato,
cheesecake,
kruvasan,
brownie,
san-sebastian,
cookie,
muzlu-ekmek,
```

