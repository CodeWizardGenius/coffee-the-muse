# Coffee The Muse — Muratlı

Modern, sinematik ve tamamen responsive kahve dükkânı web sitesi.
HTML + CSS + vanilla JS (GSAP, ScrollTrigger ve Lenis yerel olarak dahil edilmiştir).

## Yayın adresi

**https://codewizardgenius.github.io/coffee-the-muse/**

GitHub Pages, `main` dalına yapılan her push'ta otomatik olarak yeniden yayınlanır.

## Çalıştırma

Klasörde basit bir yerel sunucu başlatın:

```powershell
python -m http.server 4173
```

Ardından `http://localhost:4173` adresini açın.

## Sayfalar

- `index.html` — ana sayfa (hero, 5 sahnelik hikâye, menü seçkisi, hakkımızda, galeri, ziyaret)
- `menu.html` — tam menü
- `404.html` — GitHub Pages özel hata sayfası

## Değiştirilecek yer tutucular

- Adres ve telefon: `index.html` ve `menu.html` içindeki `.visit__info`, `footer` ve `tel:` / `wa.me` alanları
- Instagram: `https://www.instagram.com/coffeethemuse/`
- Çalışma saatleri: ziyaret bölümü ve footer
- Google Maps harita sorgusu: `index.html` içindeki `.visit__map iframe` (`41.1720,27.4960`)
- `index.html` içindeki schema.org adres/telefon bilgileri
- `index.html` ve `menu.html` içindeki canonical, Open Graph ve sitemap adresleri
- `assets/img/` içindeki fotoğraflar ve `assets/coffee-hero.mp4`

## Notlar

- Fotoğraflar Unsplash ve Pexels, hero videosu Pexels üzerinden demo amaçlı kullanılmıştır.
- Görseller WebP olarak yerelleştirilmiş, 800 px ve 1400 px varyantları üretilmiştir.
- `prefers-reduced-motion` açıksa video durur, hikâye sahneleri normal akışta alt alta gösterilir.
- Lighthouse (ana sayfa): Accessibility 100 · Best Practices 100 · SEO 100.
