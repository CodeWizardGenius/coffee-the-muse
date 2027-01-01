# Kullanım notu: menü, logo, süper yönetici ve yedekler

## Menüyü değiştirme (kod gerekmez)

Yönetim uygulamasında ya da telefonda **Site Menüsü** sayfası:

1. **Yeni kategori** / **Yeni ürün** ile ekleyin; var olanı değiştirmek için üstüne basın. Ad, açıklama, fotoğraf, fiyat (boy boy da olur), etiket ve alerjen girilir.
2. Kasaya bağlı ürünün fiyatı ve tükendi bilgisi kasadan gelir, burada değişmez. Bağlı olmayan ürünün fiyatı doğrudan listede yazılır; toplu zam için ürünleri işaretleyip **Fiyatları değiştir**'i kullanın.
3. Üç ayrı durum vardır:
   - **Var:** sitede satışta görünür.
   - **Tükendi:** sitede "Bugün yok" yazısıyla görünür.
   - **Pasif (Gizli):** sitede ve Google'a gönderilen menüde hiç görünmez, silinmez. Kategori pasif yapılırsa içindeki ürünler de görünmez.
4. **Yayınla**'ya basın. Basmadan önce değişiklikler siteye çıkmaz.

### Kasadaki ürünleri siteye alma

1. **Site Menüsü → Kasadan ekle**: kasadaki ürünler kategorileriyle gelir. Sitede aynı adla duran ürün kasadakine bağlanır, açıklaması ve fotoğrafı kalır.
2. Siteye koymak istemediklerinizin işaretini kaldırın; bir daha sorulmaz, isterseniz aynı pencereden sonra eklersiniz.
3. **Yayınla**'ya basın.

Bundan sonra fiyat **Kasa Ürünleri**'nden, tükendi bilgisi **Var / Tükendi**'den ya da kasadan değişir; site yarım dakika içinde güncellenir, Yayınla'ya basmak gerekmez. Kasadan silinen ürün siteden de kalkar. Kasaya yeni ürün eklenince Site Menüsü'nün üstünde hatırlatma çıkar.

Alerjeni girilmemiş üründe sitede "Alerjen için sorunuz" yazar. Alerjeni gerçekten olmayan üründe **Alerjen yok**'u seçin. Birden çok ürünü işaretleyip **Alerjen gir** ile topluca girebilirsiniz.

`data/menu.json`, sunucuya ulaşılamadığında sitenin gösterdiği yedektir. Ürün listesi çok değişince `npm run sync-menu` ile yenilenir; fiyat yazılmaz, yedekte "Fiyat için sorunuz" görünür.

## Logoyu değiştirme (tek dosya)

Ana logo: **`assets/brand/logo.*`** (SVG, PNG, WebP ya da JPG). Klasörde tek bir `logo` dosyası olmalıdır.

1. Eski `assets/brand/logo.jpg` dosyasını silip yenisini koyun. En iyisi zemini saydam, açık renkli, en az 1000 piksel bir PNG ya da SVG.
2. Kök klasörde çalıştırın:

   ```powershell
   npm run update-logo
   ```

3. Komut site logosunu, favicon'u, telefon ve ana ekran ikonlarını, `.ico` ve `.icns` dosyalarını, tepsi ikonunu, adisyondaki siyah logoyu ve bağlantı paylaşım görselini üretip yerlerine koyar, sitenin önbellek sürümünü artırır. Uygulama derlenirken de logo değiştiyse kendiliğinden çalışır.
4. Yayınlayın: site için `git push`, telefon sürümü için `npm --prefix admin run phone` ve `wrangler deploy`, masaüstü için yeni sürüm (`admin/README.md` > Yeni sürüm yayınlama).

- Küçük ikonlarda logonun üst bölümündeki simge kullanılır ve kendiliğinden ayrılır. İstediğiniz gibi ayrılmazsa simgeyi `assets/brand/logo-mark.png` (ya da `.svg`) olarak ekleyin.
- Paylaşım görselinin zemini ve yazısı `assets/brand/paylasim-zemini.jpg` dosyasındadır.
- Python ve Pillow gerekir: `python -m pip install Pillow`. SVG için bilgisayarda Edge ya da Chrome olmalıdır.
- Kök sayfa deposu (`CodeWizardGenius.github.io`) ayrıdır, oradaki logo elle değiştirilir.

## Süper yönetici

Tek hesaptır ve her bölüme girer. Diğer yöneticiler bu hesabın yetkisini, adını, PIN'ini ve şifresini değiştiremez, oturumlarını kapatamaz. **Cihazlar ve Sistem Bilgileri** sayfasını, kullanıcıların rollerini ve İşlem Geçmişi'nde kendi yaptıklarını yalnızca o görür. Masaüstü uygulamasını da yalnızca o kapatabilir: tepsideki **Çıkış** yalnızca onun oturumunda görünür. Diğer yöneticiler kişi ekleyebilir, PIN ve şifre kodu verebilir; ekledikleri kişi yalnızca kasayı kullanır, başka yetkiyi süper yönetici verir.

Hesap, sunucudaki `SUPER_ADMIN_EMAIL` gizli değişkeniyle belirlenir (depo herkese açık olduğu için e-posta kodda yazmaz):

```powershell
npx wrangler secret put SUPER_ADMIN_EMAIL --config worker/wrangler.toml
```

Sunucu her başladığında bu e-postalı hesabı süper yönetici yapar; güncelleme ve sıfırlama bunu bozmaz. Şifre unutulursa değişkeni geçici olarak `yok` yapın, başka bir yönetici **Şifre kodu** versin, sonra e-postayı yeniden girin.

## Yedekler

Her gece 05:00'te satışların, Muse Kartların, site içeriğinin ve hesapların kopyası kendiliğinden alınır. **Ayarlar > Yedekler** sayfasında görünür.

- **Ayda bir:** listeden bir yedeği **İndir** ile alıp USB belleğe koyun. Dosyada satışlar ve müşteri kartları olduğu için kimseyle paylaşmayın.
- **Bir şey silindiyse** (süper yönetici): yedeğin yanındaki **Geri yükle** > **Bugünle karşılaştır**. Uygulama neyin eksik olduğunu gösterir. **Yalnızca eksikleri geri getir** var olan hiçbir şeye dokunmaz.
- **Tamamen bu yedeğe dön**, yedekten sonra yapılan satışları siler. Önce o anın da yedeği alınır, yanlışlık olursa ona dönebilirsiniz.
- Yedekte olmayanlar: galeri fotoğrafları, WhatsApp mesajları, cihaz bilgileri.
