# Prompt — Aşama 3 düzeltmeleri (menü akışı)

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> Bağlam: `799ff28 Aşama 3: ana sayfadan menüye tek dokunuş` commit'i yerelde var, **push edilmedi**. Düzeltmeleri bunun üzerine ayrı bir commit olarak ekleyin.

---

## Bağlam

Coffee The Muse — statik site (GitHub Pages) + Cloudflare Worker (`worker/`). Aşama 3'te ana sayfaya "Menü & Fiyatlar" CTA'sı,
kategori çipleri, tıklanabilir öne çıkan kartlar ve hızlı çubukta öne alınan "Menü" eklendi. Kod incelemesinde aşağıdaki sorunlar bulundu.
Önceki raporda "ölçüm POST ediyor" diye doğrulandı ama yalnızca isteğin gönderildiğine bakıldı, **yanıtın durumu kontrol edilmedi**.

## 1. KRİTİK — Yeni ölçüm olaylarının hiçbiri kaydedilmiyor

Kanıt:
- `assets/js/analytics.js` → `menu-hero`, `menu-nav`, `menu-chip`, `menu-card`, `menu-quickbar` gönderiyor.
- `worker/src/index.js` (~324. satır) `/event` izin listesi yalnızca:
  `["search", "whatsapp", "call", "directions", "review", "loyalty_register"]` → yeni olaylar `400 invalid_event` alır.
- `worker/src/durable.js` (~398. satır) `StatsDO` ayrıca `^[a-z_]{3,40}$` istiyor → **tire (`-`) içeren adlar** izin listesine eklense bile reddedilir.
- Önceden var olan sorun: `menu` olayı da Worker izin listesinde yok; yani menü tıklamaları Aşama 3'ten önce de hiç sayılmamış.

Yapılacak:
- Olay adlarını alt çizgiye çevir: `menu_hero`, `menu_nav`, `menu_chip`, `menu_card`, `menu_quickbar`, `menu_section` (aşağıdaki 2. madde).
  `index.html` ve `assets/js/menu-data.js` içindeki `data-track` değerlerini ve `analytics.js` `ALLOWED_EVENTS` listesini buna göre güncelle.
- Eski `menu` olayını ve kullanılmayan `masa` olayını istemci listesinden kaldır (artık hiçbir `data-track` bunları kullanmıyor). Kullanıldığını görürsen kaldırma, Worker listesine ekle.
- `worker/src/index.js` izin listesine yeni `menu_*` olaylarını ekle. `durable.js` regex'ine dokunma (alt çizgili adlar zaten geçer).
- İstemci ve Worker listelerinin aynı kalması için iki dosyada da birbirine işaret eden kısa bir yorum bırak.
- Doğrulama: `worker/` içinde `npx wrangler dev` ile yerel Worker'ı çalıştır, `assets/js/config.js` `workerUrl`'ü geçici olarak yerel adrese çevir
  (commit'leme), her CTA'ya tıkla ve `read_network_requests` ile `/event` yanıtlarının **200** döndüğünü, ardından olayların sayaca yazıldığını göster.
  Wrangler çalıştırılamıyorsa `curl -X POST .../event -d '{"event":"menu_hero"}'` ile durum kodlarını raporla.
- **Worker deploy'unu sen yapma.** Raporda kullanıcıya `npx wrangler deploy` komutunu çalıştırması gerektiğini yaz; site push'u ile Worker deploy'u
  ayrı adımlar. Worker deploy edilmeden yeni olaylar 400 almaya devam eder (kullanıcıya zararı yok, sadece sayılmaz).
- README'deki Worker uçları / ölçüm bölümüne yeni olay adlarını ekle.

## 2. "Tüm menü ve fiyatlar" linki yanlış olayla ölçülüyor

`index.html` "Menüden seçmeler" bölüm sonundaki link `data-track="menu-nav"` kullanıyor; üst menü tıklamalarıyla karışıyor.
→ `data-track="menu_section"` yap.

## 3. Masaüstünde "Menüden seçmeler" bölümündeyken hiçbir menü linki aktif değil

`assets/js/main.js` (~471. satır) scroll-spy listesinde hâlâ `"menu"` var, ama `data-nav="menu"` olan link kaldırıldı.
Ziyaretçi bu bölümdeyken hiçbir link vurgulanmıyor (ne Ana Sayfa ne başka).
→ `navSections` dizisinden `"menu"`'yü çıkar; böylece bölümde "Ana Sayfa" aktif kalır, "Hakkımızda"ya gelince geçer.

## 4. Yavaş bağlantıda menü sayfası kullanıcıyı geri zıplatıyor

`assets/js/menu-data.js` `landOnHash`, `muse:site-ready`'de ve menü JSON'dan yeniden render edildikten sonra tekrar çalışıyor.
`data/menu.json` network-first ve 3,5 sn'ye kadar bekleyebiliyor; kullanıcı bu sürede kaydırmaya başlarsa render sonrası hedefe geri çekiliyor.
→ İlk yüklemeden sonra kullanıcı kaydırdıysa (`wheel`, `touchmove`, `keydown`, ya da `scrollY` hedefin ilk konumundan belirgin biçimde farklıysa) ikinci inişi atla.
Hedefe ikinci kez inmek gerekiyorsa Lenis aktifken `lenis.scrollTo(target, { immediate: true, offset })` kullanmayı değerlendir, native `scrollIntoView` ile çakışmasın.
Doğrulama: DevTools "Slow 3G" ile `menu.html#item-flat-white` aç, yüklenirken aşağı kaydır, render bitince sayfanın geri zıplamadığını göster.

## Kapsam dışı (dokunma)

- Fiyatlar: `data/prices.csv` boş kalsın, fiyat uydurma.
- Masa akışı (`masa.html?masa=N`, `menu.html?masa=N`) değişmesin; değişiklik sonrası tekrar kontrol et.
- Görsel tasarım, hero, çipler, hızlı çubuk stili zaten doğru, değiştirme.

## Kabul ölçütleri

- Yerel Worker'da 6 `menu_*` olayının her biri `/event` için **200** döner ve sayaca yazılır (yanıt durumu kanıtla gösterilir).
- `grep -rn 'data-track="menu-' .` boş döner.
- Masaüstünde "Menüden seçmeler" bölümündeyken "Ana Sayfa" aktif.
- Slow 3G'de hedefli menü açılışında geri zıplama yok; hızlı bağlantıda hedefe iniş (başlık örtüşmesi 0) korunuyor.
- `sw.js` `VERSION` → `muse-v23`.
- Konsol temiz; masa akışı çalışıyor.
- Commit: "Aşama 3 düzeltmeleri: ölçüm olay adları, Worker izin listesi, scroll-spy, hedef inişi".
- **Push etme**; raporda iki commit'in push için hazır olduğunu ve Worker deploy'unun ayrıca gerektiğini belirt.
