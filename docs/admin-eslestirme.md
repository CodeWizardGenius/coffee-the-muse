# Admin uygulaması: ekran–backend eşleme ve eksikler

## Mevcut backend (incelenen)
- İçerik: repodaki statik dosyalar (`data/menu.json`, `featured.json`, `site.json`, `daily.json`), GitHub Pages'ten yayınlanır. Yazma API'si yok; değişiklik = git commit + push.
- API: Cloudflare Worker `coffee-the-muse-loyalty` (Durable Objects). Yalnızca tek ortak **personel PIN'i** ile oturum (`POST /panel/login`); e-posta/şifre, kullanıcı, rol yok.
- Dosya depolama (R2/KV) yok; görseller repoda `assets/img/`.

## Eşleme

| Ekran | Karşılık | Durum |
|---|---|---|
| Dashboard: sayaçlar, açık/kapalı | `/panel/stats`, `/panel/events`, `/panel/report`, `/status`, `site.json` hours | Kısmen var |
| Menü – kategoriler/ürünler/boyut/etiket/alerjen/öne çıkan | `data/menu.json`, `featured.json` | Okuma var, **yazma yok** |
| Menü – "Stokta yok" (günlük) | `/panel/menu/availability` | Var (günlük sıfırlanır; kalıcı değil) |
| Toplu fiyat | `data/prices.csv` + `scripts/apply-prices.mjs` | **Yazma yok** |
| Hero / hikâye sahneleri / yükleme metni | `index.html` içinde sabit HTML | **Veri modeli yok** |
| Galeri | `index.html` + `assets/img` | **Veri modeli yok** |
| Duyuru | `/panel/daily` (tek duyuru, tarih aralığı yok); `daily.json` | Kısmen var |
| İşletme bilgisi, saatler | `data/site.json` | Okuma var, **yazma yok**; özel günler yok |
| SEO, bakım modu | `index.html` meta; bakım modu yok | **Yok** |
| Kullanıcılar, roller, audit log | yok (tek PIN) | **Yok** |
| Taslak/yayın, çöp kutusu, created_at/updated_by | yok | **Yok** |
| Dosya yükleme | yok | **Yok** |

## Backend'de eklenmesi gerekenler (onayınızı bekliyor)
1. **İçerik yazma API'si**: menü, öne çıkanlar, site bilgisi, hero/sahneler, galeri, SEO için `GET/PUT /admin/content/:koleksiyon` (Durable Object veya D1'de saklanır; mevcut `data/*.json` şeması aynen korunur, site önce Worker'dan okur, hata olursa JSON'a düşer → geriye dönük uyumlu).
2. **Kimlik doğrulama**: e-posta+şifre, "beni hatırla", şifre sıfırlama, davet; mevcut PIN panel için olduğu gibi kalır.
3. **Rol alanı** (Yönetici/Editör) ve her uçta sunucu tarafı yetki kontrolü.
4. **Dosya depolama**: R2 bucket + yükleme ucu (WebP, boyut sınırı).
5. **Taslak/Yayında durumu** ve **çöp kutusu (30 gün)**; kayıtlara `created_at`, `updated_at`, `updated_by`.
6. **Audit log** tablosu/ucu.
7. **Duyuru**: başlangıç/bitiş tarihi, çoklu kayıt, üst şerit seçeneği.
8. **Özel günler** ve **bakım modu** alanları + sitede okunması.
9. **Hero/hikâye/galeri** için JSON veri modeli ve `index.html`'in bunu okuyacak şekilde değişmesi (site tarafı değişikliği).

## Karar gereken noktalar
- Yetkili işlemler için servis anahtarı istemciye gömülmeyecek; bu yüzden 1–3 olmadan admin uygulaması güvenli şekilde yazamaz.
- Alternatif (daha ucuz, sınırlı): Worker'dan GitHub API ile `data/*.json` commit'lemek; yeni veritabanı gerekmez ama anlık değil (~1 dk Pages yayını), taslak/çöp kutusu zor.
