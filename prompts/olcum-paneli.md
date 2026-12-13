# Prompt — Ölçüm olaylarını personel panelinde göster

> Bu dosyayı olduğu gibi yeni bir Claude Code oturumuna yapıştırın.
> Bağlam: `799ff28` (Aşama 3) ve `2e13fe0` (Aşama 3 düzeltmeleri) commit'leri yerelde var, **push edilmedi**. Bu işi üçüncü, ayrı bir commit olarak ekleyin.

---

## Sorun

Aşama 3 düzeltmelerinden sonra `menu_hero`, `menu_nav`, `menu_chip`, `menu_card`, `menu_quickbar`, `menu_section` olayları ve eski
`search`, `whatsapp`, `call`, `directions`, `review`, `loyalty_register` olayları Worker'a gidiyor ve `StatsDO` içindeki `events` tablosuna yazılıyor.
**Ancak bu sayılar hiçbir yerden okunamıyor:**

- `worker/src/durable.js` (~419. satır) `StatsDO` içinde `GET /events?since=YYYY-AA-GG` var, ama `worker/src/index.js` bunu dışarıya açan bir uç sunmuyor.
- `GET /panel/stats` yalnızca `/stats`'i (masa QR taramaları) döndürüyor.
- `panel.html` / `assets/js/panel.js` yalnızca "Masa · Bugün · Bu hafta" tablosunu gösteriyor.

Sonuç: Menü akışının işe yarayıp yaramadığı (hangi butonun kullanıldığı) ölçülüyor ama kimse göremiyor.

## Yapılacaklar

1. **Worker ucu** — `worker/src/index.js` içine `GET /panel/events?days=7` ekle:
   - `/panel/stats` ile aynı desen: `readStaff` ile personel oturumu zorunlu (yoksa 401), `days` 1–31 arası, `since = addDays(today, -(days-1))`.
   - `env.STATS.idFromName("masa")` nesnesinin `https://stats/events?since=…` ucunu çağır, `{ ok, today, days, since, rows }` döndür.
   - Kök (`/`) yanıtındaki uç listesine `/panel/events` ekle.
   - Kişisel veri yok; satırlar yalnızca `day, event, masa, count`.
2. **Panel** — `panel.html` içinde mevcut sayaç kartının altına "Etkileşimler" kartı ekle (aynı `panel-card` / `panel-table` stili):
   - Sütunlar: Olay · Bugün · Bu hafta. Masa kırılımı gerekmez (masaları topla).
   - Türkçe etiketler: `menu_hero` → "Ana sayfa · Menü & Fiyatlar butonu", `menu_nav` → "Üst/mobil/alt menü · Menü",
     `menu_chip` → "Kategori çipi", `menu_card` → "Öne çıkan ürün kartı", `menu_quickbar` → "Hızlı çubuk · Menü",
     `menu_section` → "Tüm menü ve fiyatlar linki", `search` → "Menüde arama", `whatsapp` → "WhatsApp", `call` → "Arama",
     `directions` → "Yol tarifi", `review` → "Google yorum", `loyalty_register` → "Sadakat kartı kaydı". Bilinmeyen olay adı ham hâliyle gösterilsin.
   - Menü olaylarını üstte, toplam "Menüye giriş" satırıyla (6 `menu_*` olayının toplamı) göster.
   - Veri yoksa: "Henüz etkileşim kaydedilmedi." Hata: "Etkileşimler yüklenemedi."
   - Mevcut "Yenile" butonu ve oturum açılışında `loadStats` ile birlikte bu tabloyu da yükle. Etiket metinlerini `escapeHtml` benzeri bir kaçışla bas (olay adı sunucudan gelir).
3. **Dokümantasyon**
   - Kök `README.md` uç tablosunda `/event` satırı eksik; `| POST | /event | { event, masa? } — çerezsiz olay sayacı |` ve
     `| GET | /panel/events?days=7 | Olay bazında bugün/bu hafta |` satırlarını ekle.
   - `worker/README.md`'ye `GET /panel/events` bölümünü ekle (örnek istek/yanıt).
4. **Önbellek** — `sw.js` `VERSION` → `muse-v24` (panel dosyaları değişiyor).

## Doğrulama

- `worker/` içinde `npx wrangler dev` çalıştır (`.dev.vars.example`'dan yerel `.dev.vars` oluştur; **commit'leme**).
  `assets/js/config.js` `workerUrl`'ü geçici olarak yerel adrese çevir, **commit'leme** ve iş bitince geri al.
- Ana sayfada 6 menü CTA'sına tıkla; her `/event` isteğinin **200** döndüğünü `read_network_requests` ile göster.
- `panel.html`'de yerel PIN ile giriş yap; "Etkileşimler" tablosunda tıklanan olayların sayıldığını ekran görüntüsüyle göster.
- Oturumsuz `GET /panel/events` → **401** döndüğünü göster.
- Masa sayacı tablosu ve masa akışı (`masa.html?masa=N`) bozulmamış olmalı. Konsol temiz.
- `git status`'ta `.dev.vars` ve `config.js` değişikliği **olmamalı**.

## Kapsam dışı

- Fiyatlar (`data/prices.csv` boş kalsın, fiyat uydurma), site tasarımı, menü akışı.
- **Push ve Worker deploy'unu yapma.** Raporun sonunda kullanıcıya iki ayrı adımı yaz:
  1. `git push` → site (3 commit) yayına çıkar.
  2. `worker/` içinde `npx wrangler deploy` → yeni izin listesi ve `/panel/events` aktif olur. Deploy edilmeden menü olayları 400 almaya devam eder.

## Commit

"Panelde etkileşim sayaçları: /panel/events ucu ve olay tablosu"
