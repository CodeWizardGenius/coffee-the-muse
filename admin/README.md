# The Muse Yönetim (masaüstü admin)

Electron 22 + React + TypeScript + Vite + Tailwind. **Windows 7 SP1 ve üzeri** çalışır (Electron 22, Windows 7'yi destekleyen son sürümdür; macOS'ta da çalışır).
Yeni backend yoktur: `worker/` altındaki Cloudflare Worker'ın `/admin/*` uçlarının istemcisidir. Backend erişimi yalnızca `src/api/client.ts` üzerinden yapılır.

## Kurulum
```powershell
cd admin
copy .env.example .env     # VITE_API_URL ve VITE_SITE_URL
npm install
npm run dev                # tarayıcıda http://localhost:1420
npm run electron:start     # derleyip masaüstü penceresinde açar
```

## Installer
```powershell
npm run dist               # release\muse-admin-setup-x.y.z.exe (NSIS, 32 ve 64 bit)
```
İkonlar ve logolar tek dosyadan, `assets/brand/logo.*`, üretilir (kök klasörde `npm run update-logo`; `npm run build` ve `npm run phone` da logo değiştiyse çalıştırır): `electron/icon.ico` (pencere, görev çubuğu, tepsi, exe, kısayol, installer), `electron/tray.png` ve `build/icon.icns` (macOS), `public/logo-print.webp` (adisyon çıktısı). `electron/set-icon.cjs` ikonu exe'ye paketleme sırasında yazar.

## Bildirimler
Uygulama açıkken masa çağrıları 10 saniyede, Google yorumları 5 dakikada bir kontrol edilir, WhatsApp mesajları anında gelir; ses ve Windows bildirimi verilir. Pencere kapatılınca uygulama tepside çalışmaya devam eder (tamamen kapatmak için tepsi > Çıkış; yalnızca süper yöneticide, bkz. Uygulamayı kapatma).

### WhatsApp bildirimi
**Ayarlar > Site ve Bildirimler > WhatsApp bildirimi** (yalnızca yönetici): alıcı numaralar, her numaranın hangi bildirimi aldığı, deneme mesajı ve son 90 günün gönderim geçmişi. Kurulum ve sunucu tarafı: `worker/README.md` > WhatsApp bildirimi.
- "Gönderildi" yalnızca Meta'nın mesajı kabul ettiğini gösterir; telefona ulaştığı bilinmez (bunun için Meta webhook'u gerekir, kurulmadı).
- Gitmeyen mesajın nedeni `src/lib/whatsapp.ts` içindeki kod listesinden gelir.

## WhatsApp Mesajları
Kafenin hattına yazılanlar burada görünür ve buradan yanıtlanır (yönetici ve editör; garson göremez). Hattın bağlanması ve sunucu tarafı: `worker/README.md` > WhatsApp mesajları.
- Bağlantıyı `NotificationsProvider` bütün sayfalarda açık tutar (`src/lib/inbox.ts`): yeni mesajda ses, Windows bildirimi ve menüde okunmamış sayısı çıkar.
- Sohbet, pencere öndeyken açıksa okundu sayılır; müşteri o zaman mavi tik görür.
- Yanıtlar yalnızca metindir. Müşterinin son mesajından 24 saat sonra yanıt kutusu kapanır.
- Müşterinin fotoğrafı, sesi, videosu ve belgesi açılır; program ve sıkıştırılmış dosyalar indirilmez.
- Yok: gruplar, aramalar, durumlar, dosya gönderme, yeni kişiye ilk mesaj.

## Facebook Sayfası
Kısa tanıtım, telefon, e-posta, site adresi, çalışma saatleri ve künye buradan değişir (yalnızca yönetici). Kurulum ve sunucu tarafı: `worker/README.md` > Facebook Sayfası.
- Yalnızca değişen alanlar gider; kaydedilen bilgi Facebook'tan geri okunarak doğrulanır. Çevrimdışı kuyruğa alınmaz.
- "İşletme sayfasından al" telefonu, e-postayı ve haftalık saatleri doldurur; kaydetmek ayrıca gerekir. Özel günler Facebook'a gitmez.
- Adres, kuruluş tarihi, fiyat aralığı, hizmet bölgesi, logo, kapak ve WhatsApp düğmesi yalnızca Facebook'ta değişir.

## Facebook Mesajları
Sayfaya yazılanlar burada okunur ve yanıtlanır (yönetici ve editör). Açıkken 30 saniyede bir, başka sayfadayken 5 dakikada bir yenilenir; yeni mesajda ses ve bildirim gelir.
- Yazışmayı yalnızca yönetici siler; uygulamadan kalkar, Facebook'ta kalır. Tek mesaj silinemez (Meta izin vermiyor).
- Son mesajın üzerinden 24 saat geçince yanıt kutusu kapanır. Sohbet başına son 20 mesaj görünür.

## Cihazlar ve Sistem Bilgileri
Bilgisayarlar (`electron/device.cjs`) ve telefon sürümü (`src/lib/deviceInfo.ts`) girişten 15 saniye sonra ve 5 dakikada bir durumunu sunucuya yollar (`src/lib/deviceReport.ts`). **Ayarlar > Cihazlar ve Sistem** sayfasını yalnızca süper yönetici görür; henüz atanmadıysa yöneticiler görür.
- Üstteki sayılar listeyi süzer (tümü, açık, kapalı, uyarısı olan), arama bütün bilgilere bakar (ad, kişi, rol, IP, MAC, model). Soldan seçilen cihazın bilgileri, son 7 günü ve hataları sağda açılır; 1024 pikselden dar ekranda liste ve cihaz sırayla görünür. Acil uyarısı olan başta durur.
- IP, MAC, ağdaki ad ve cihaz kimliği yanındaki düğmeyle, bütün bilgiler üstteki düğmeyle kopyalanır. Cihazın veremediği bilgiler her bölümün altında nedeniyle sayılır.
- Sayfa açıkken açık cihazlardan yarım dakikada bir taze bilgi istenir: istek, ekranların 10 saniyede bir sorduğu masa çağrılarının yanıtıyla gider. Mutfak hesabı çağrı sormadığı için 5 dakikada bir bildirir.
- Bilgisayar: model, bellek (toplam, kullanılan, boş), işlemci, çekirdek, anlık kullanım, disk, pil, yerel ve genel IP, bağlantı türü, gecikme, MAC, ekran, sürüm, açık kalma süresi, hatalar. Hata metninden kullanıcı klasörü, e-posta ve uzun sayılar çıkarılır.
- Telefon ve tablet: tarayıcı işlemci modelini ve kullanımını, diski, yerel IP'yi, MAC adresini vermez; iPhone ayrıca pili, belleği ve bağlantı türünü vermez. Bunlar "Desteklenmiyor" altında sayılır. Android'de model ve gerçek sürüm yalnızca Chrome tabanlı tarayıcılarda okunur.
- Disk, ağ kartı, pil ve model PowerShell'e sorulur (saatte bir, ağ değişince ya da sayfa açıkken en çok 5 dakikada bir): Electron 22'nin Node'unda bunların işlevi yok. Komut Windows 7'deki PowerShell 2'de de çalışır.
- Genel IP'yi cihaz değil sunucu yazar. Hatalar sunucu alana dek `device.json` içinde bekler; çöken uygulamanın hatası sonraki açılışta gider.
- Ölçümler ve hatalar 30 gün, 90 gündür açılmayan telefonlar silinir. Eşikler ve WhatsApp özeti (yalnızca bilgisayarlar): `worker/src/devices.js`.
- **Rapor indir**, ekrandaki cihazları Excel'de açılan CSV olarak kaydeder. Giriş ekranında çalışanlara bu bilgilerin toplandığı yazar.

## Bilgisayar açılınca başlatma
Uygulama Windows oturumu açılınca kendiliğinden başlar; Windows parola soruyorsa önce parola girilmelidir. İlk çalışmada açık gelir, **Ayarlar > Site ve Bildirimler > Otomatik başlatma**'dan o bilgisayar için kapatılır (`electron/autostart.cjs`). Görev Yöneticisi'nden kapatılırsa uygulama yeniden açmaz. Uygulama kaldırılınca kayıt da silinir.
İnternet uygulamadan sonra gelirse oturum düşmez: "Sunucuya bağlanılıyor…" görünür, bağlanınca açılır. "Beni hatırla" ile açılan oturum 30 gün sürer, sonra yeniden giriş istenir.

## Kasa (masa, adisyon, ödeme, rapor)
SuitablePOS'taki akışın karşılığıdır: **Masalar ve Kasa**, **Kasa Ürünleri**, **Satış Raporu** (yalnızca yönetici). Sunucu tarafı `worker/src/pos.js` (`PosDO`), ilk masa ve ürün listesi `worker/src/pos-seed.js` içindedir; liste yalnızca ilk açılışta bir kez yüklenir.
- SuitablePOS ile bağlantısı yoktur: birinde girilen sipariş diğerinde görünmez. Site menüsü ürüne `posId` ile bağlanır (`src/lib/menu.ts`): bağlı ürünün fiyatı ve tükendi bilgisi kasadan okunur, sitede ayrıca saklanmaz.
- Mali fiş kesmez, yazarkasaya ya da kart cihazına bağlanmaz; ödemenin yalnızca kaydını tutar.
- İnternet gerekir. Bağlantı koparsa sipariş kuyruğa alınmaz, "Yeniden gönder" ile aynı kimlikle yinelenir ve iki kez yazılmaz.
- Tutarlar kuruş cinsinden tam sayıdır. Gün 04.00'te değişir.
- **Muse Kart**: adisyona müşterinin sitedeki sadakat kartı bağlanır (QR okuyucu, 8 haneli kart numarası ya da yedek kod). Adisyon kapanınca damga kazandıran her ürün 1 damga olur, 9 damgada bir kahve ikram edilir, artan damga kartta kalır. Damga ve ikramın doğrusu adisyondur: geri alınan satışın damgası da geri alınır. Karta ulaşılamazsa sunucu 5 dakikada bir yeniden dener. **Müşteri Devamlılığı** sayfası geliş sıklığını gösterir; ad ve telefon tutulmaz.
- **Silme ve indirim nedeni**: kaydedilmiş ürün azaltılırken ya da silinirken ve indirim verilirken neden seçilir (herkes için zorunlu). Hazır nedenler `src/lib/pos.ts` içindedir (`REMOVE_REASONS`, `DISCOUNT_REASONS`); sunucu nedeni düz yazı saklar, liste değişince eski kayıtlar bozulmaz. Neden İşlem Geçmişi'nde görünür, müşteriye yazdırılan adisyonda görünmez. **Satış Raporu > Silme, indirim ve ikram** çalışan başına toplar: silme yapıldığı güne, indirim adisyonun kapandığı güne ve indirimi verene yazılır; %100 indirim ikram sayılır, Muse Kart ikramı sayılmaz. İki masa birleşir ve ikisinde de indirim varsa toplam, hedef masadaki indirimi verene yazılır. 0.1.31 ve öncesi neden göndermez; sunucu kabul eder, raporda "neden yazılmadı" görünür.
- **Tek ürünün ikramı**: adisyondaki ürünün yanındaki hediye düğmesi, adedi ve nedeni seçilir (`op_gift`). İndirimden ayrı tutulur; raporda ikram edene, adisyonun kapandığı güne yazılır. İkram edilen kahve damga kazandırmaz, Muse Kart'la ücretsiz olan kahve ayrıca ikram edilemez. Hızlı satışta yoktur.
- **Ürün seçerek ödeme**: ödeme penceresinde ürünler adet adet seçilir. Adisyondaki indirim ürünlere paylaştırılır, kalanların hepsi seçilince kalan tutarın tamamı alınır; böylece kuruş artmaz. Aynı hesap iki yerdedir ve birlikte değişmelidir: `src/lib/pos.ts` > `shareOf` ve `worker/src/pos.js` > `shareOf`. Tutmazsa sunucu ödemeyi 409 ile reddeder.
- Ürün fotoğrafları kasanın kendi deposundadır (400 piksellik kare WebP), siteye çıkmaz. **Toplu fotoğraf** dosyaları adına göre eşleştirir: "Latte.jpg" → Latte. Fotoğrafı olmayan üründe kategori simgesi görünür.
- Yok: mutfak yazıcısı, veresiye (cari), müşteri kaydı, reçete ve stok miktarı, terazi, Caller ID.

### Mutfak ekranı
Kaydedilen siparişteki yemekler **Mutfak** sayfasına fiş olarak düşer: Gelen, Hazırlanıyor, Hazır. Mutfak hesabı yalnızca bu sayfayı görür, yanıtta tutar yoktur; yönetici ve editör de açabilir. Canlı bağlantı kasanınkiyle aynıdır (`src/lib/kitchen.ts`, `worker/src/pos-live.js` > `kind`), mutfağa yalnızca fişler gider.
- Fiş, birlikte kaydedilen ürünlerdir. Adet artarsa yeni fiş açılır; silinen ürün fişte çizili kalır. Masa taşınınca ya da ödenince fiş kaybolmaz, taşınan fişte ilk masa da yazar.
- Bekleyen fiş 10 dakikada sarı, 20 dakikada kırmızı olur (`src/pages/KitchenPage.tsx` > `LATE`). "Hazır" fiş 30 dakika sonra kendiliğinden kalkar (`READY_MS`); bu sürede masanın kartında "Yemek hazır" yazar. Önceki günün fişleri görünmez, fişler 7 gün sonra silinir.
- Hangi kategorilerin düşeceğini yönetici **Mutfağa düşenler** ile seçer. Kapalı olanlar saklanır (`KITCHEN_OFF`: içecekler kapalı başlar), bu yüzden yeni kategori kendiliğinden düşer.
- Zil, sesli bildirim açıksa ve sayfa açıkken çalar. Telefon ve tabletlerde sayfa açıkken ekran kapanmaz.

### Süper yönetici
`SUPER_ADMIN_EMAIL` gizli değişkenindeki hesaptır. Rolü `admin`'dir, ayrıca `users.super = 1` olur (`worker/src/admin.js` > `seedSuper`, `guard`): eski uygulama sürümleri de çalışmaya devam eder. Sunucu her başladığında eşleşme yeniden kurulur. Başka yöneticilerin bu hesaba ad, rol, PIN, şifre kodu ve oturum kapatma istekleri 403 `super_protected` ile reddedilir; bu e-postayla yeni hesap da açamazlar. Kendi rolünü o da düşüremez (`super_fixed`). Rolleri yalnızca o görür: `GET /admin/users` ve `GET /admin/audit` başkasına rol göndermez (`publicUser`, `op_auditList`), rol değiştirme ve garsondan başka rolle kişi ekleme 403 `super_only` ile reddedilir. Uygulamada kişinin kendi rolü de görünmez (`src/components/nav.ts` > `seesRoles`). Süper yönetici rolleri Kullanıcılar'da (etiket ve role göre süzme), İşlem Geçmişi'nde (kişi listesi, verilen ve değişen rol) ve Cihazlar'da görür; rol gelmediyse `RolePill` ve `nameWithRole` boş kalır. Kendi yaptıklarını da yalnızca o görür: `GET /admin/audit` ve kasanın `events` ucu başkasına süper yöneticinin kayıtlarını göndermez (`op_auditList`, `op_superIds`, `worker/src/pos-log.js` > `list`), PIN'iyle yaptıkları da buna dahildir. Süper yönetici henüz atanmadıysa yöneticiler görür. Kurulum ve şifre unutma: kökteki `KULLANIM.md`.

### Uygulamayı kapatma
Masaüstü uygulamasını yalnızca süper yönetici kapatabilir; henüz atanmadıysa yöneticiler. Onun oturumu açıkken tepsi menüsünde **Çıkış** görünür, başkasında ve giriş ekranında yoktur. Çarpı ve Alt+F4 herkeste pencereyi tepsiye indirir. Kararı `src/lib/auth.tsx` bildirir, bütün çıkış yollarını `electron/main.cjs` > `before-quit` denetler.
- Engellenmeyenler: bilgisayarın kapatılması ya da Windows oturumunun kapatılması, Görev Yöneticisi'nden sonlandırma, uygulamayı kaldırma. Güncelleme de uygulamayı kapatıp yeniden açar.
- Kararı bilgisayarda açık olan hesap belirler, kasadaki PIN değil. Ortak bilgisayarda süper yönetici hesabı açık kalırsa herkes kapatabilir.
- Uygulama takılırsa başkası **Çıkış** ile kapatamaz; bilgisayar yeniden başlatılır ya da Görev Yöneticisi kullanılır.
- Kurulum dosyası elle çalıştırılacaksa uygulama önce kapatılmalıdır (Windows 7 denemesinde kurulum açık uygulamayı kapatamadı, 0.1.38'de de böyleydi). Kendiliğinden güncelleme bundan etkilenmez.

### Garsonlar ve PIN
Yetkiler: **Yönetici** (her şey), **Editör** (kasa, yorumlar, menü), **Garson** (yalnızca Masalar ve Kasa), **Mutfak** (yalnızca Mutfak ekranı). Asıl denetim sunucudadır (`worker/src/admin.js` > `mayUse`); menüde gizlemek yalnızca görünüştür.
- Ortak bilgisayarda **Ayarlar > Kullanıcılar > Kasada PIN sor** açılır (o bilgisayarın ayarıdır, kapalı gelir). Masalar ve Kasa PIN'le açılır, 15 saniye dokunulmazsa kilitlenir; sepette kaydedilmemiş ürün ya da açık pencere varsa 1 dakika bekler ve sepet yerinde kalır.
- PIN yalnızca kasadaki kişiyi belirler, bilgisayarda açık olan hesabın yetkisini kısmaz. Bu yüzden ortak bilgisayarda yönetici değil, editör hesabı açık kalmalıdır.
- PIN sunucuda özetlenmiş olarak saklanır; 5 yanlış denemede 5 dakika kilitlenir. E-postası olmayan garson yalnızca PIN ile çalışır.

### Telefon sürümü
Aynı uygulama telefon tarayıcısında `{WORKER}/yonetim/` adresinden açılır ve ana ekrana eklenebilir. `npm run phone` onu `worker/public/` içine derler (git'te yoktur); **Worker yayınlanmadan önce çalıştırılmalıdır**, yoksa telefonlarda eski sürüm kalır.
- Karekodu ve adresi **Ayarlar > Kullanıcılar > Telefondan kullanım**'dadır. **Şifre kodu** penceresindeki karekod, kişinin telefonunda doğrudan şifre belirleme ekranını açar.
- Telefonda PIN geçmez, herkes kendi hesabıyla girer. Yalnızca PIN'i olan garsona **E-posta ekle** ile hesap açılır.
- Telefon kaybolursa **Oturumları kapat** kişinin bütün cihazlardaki oturumunu düşürür (`users.session_at`); ardından şifre kodu verilmelidir.
- 768 pikselden dar ekranda menü düğmeyle açılır, 1024 pikselden darda ürünler ve adisyon sırayla görünür. Masaüstüne özgü bölümler (PIN sorma, adisyon yazdırma, YouTube, Windows bildirimi) telefonda yoktur (`src/lib/phone.ts` > `PHONE`).
- Yok: telefon kilitliyken bildirim. iOS 15.4 ve üzeri gerekir. iPhone'da ana ekrana eklenen uygulama girişi bir kez daha ister.
- Güvenlik başlıkları ve ana ekran bilgileri `phone/` klasöründedir; Worker'ın adresi değişirse `phone/_headers` içindeki `wss://` adresi de değişmelidir.

### Satış Raporu
Biten her günün toplamı `day_sums` tablosunda saklanır, uzun aralıklar bu yüzden hızlı açılır (`worker/src/pos.js` > `daySums`). Geçmiş bir satış geri alınınca o günün toplamı silinir ve yeniden hesaplanır. Bugünü içeren rapor, kasa değiştikçe kendiliğinden yenilenir.

**Gün sonu kasa sayımı** (yalnızca yönetici): sayılan nakit, POS cihazının toplamı ve Z raporu yazılır, fark hesaplanır. Günü kilitlemez, yeniden kaydedilince üzerine yazar; önceki değer İşlem Geçmişi'nde kalır. Beklenen tutar sayım anındaki hâliyle saklanır (`counts.sys_*`), sonradan satış değişirse rapor bunu yazar. Kasadan alınan para (gider) ayrıca izlenmez, nota yazılır.

### Canlı bağlantı
Açık kasa ekranları `/admin/pos/live` WebSocket'ine bağlıdır (`src/lib/live.ts`, `src/lib/till.ts`, `worker/src/pos-live.js`): başka ekranda yapılan değişiklik beklemeden görünür. Bağlantı kurulamazsa durum en geç 10 saniyede bir yeniden okunur.

### İşlem Geçmişi
Adisyondaki her değişiklik, kaydıyla aynı veritabanı işleminde yazılır (`worker/src/pos-log.js`, `events` tablosu): kişi, bilgisayar, işlem, masa, ürün, eski ve yeni değer. Kaydedilmemiş sepetteki hareketler uygulamadan birkaç saniyede bir topluca gider, internet yoksa bilgisayarda bekler (`src/lib/cartLog.ts`). Kayıtlar 12 ay saklanır. 0.1.24'ten önceki kasa kayıtları **Site ve kullanıcılar** sekmesindedir.

### Yedekler
**Ayarlar > Yedekler** (yönetici): son yedeğin durumu, elle yedek alma ve ZIP olarak indirme. Karşılaştırma, geri yükleme ve dosyadan yükleme yalnızca süper yöneticidedir. 36 saat yeni yedek alınamazsa Panel'de uyarı çıkar. Sunucu tarafı: `worker/README.md` > Yedekler. Ekranlar: `src/pages/BackupsPage.tsx`, `src/components/RestoreBackup.tsx`, `src/lib/backup.ts`.

## Menü QR kodları
**Menü QR Kodları** sayfası sitedeki menüyü açan kartları A4'e 4 küçük ya da 1 büyük olarak yazdırır, kodu PNG olarak kaydeder. QR yalnızca adresi taşır; menü değişince yeniden basılmaz.
- **Masalar için**: `masa.html?masa=N` (N 1-99). Garson çağrısı bu numarayla gelir. Kasadaki masa adlarıyla (Bahçe 1, Cam 2…) bağı yoktur; yalnızca ilk açılıştaki kart sayısı kasadaki masa sayısından alınır.
- **Genel menü**: `menu.html`.
- `public/qrcode.min.js`, sitedeki `assets/js/vendor/qrcode.min.js` ile aynı dosyadır. Modül olarak çalışmadığı için `index.html`'den yüklenir.

## YouTube
Yan menüdeki **YouTube** sayfası YouTube'u uygulamanın içinde açar. Başka sayfaya geçilince ya da pencere tepsiye inince çalmaya devam eder; masa çağrısı zili çalarken video yaklaşık 2 saniye susar. Uygulamadan çıkış yapılınca (oturum kapatılınca) durur.
- **Yalıtım** (`electron/youtube.cjs`): kendi oturumu (`persist:youtube`) vardır; Node'a, `window.muse` köprüsüne ve yönetim oturumuna erişemez. Yalnızca YouTube ve Google giriş sayfaları açılır, diğer bağlantılar tarayıcıya gider. İndirme, kamera, mikrofon ve bildirim izinleri kapalıdır.
- **Reklam engelleme** (`electron/youtube-preload.cjs`): video reklamları oynatıcıya gelen veriden ayıklanır, sayfadaki reklam kutuları gizlenir, reklam sunucularına giden istekler kesilir. Reklamı ayıklanan videoyu YouTube çoğunlukla 6-20 saniye bekletir; bu, engellemenin bedelidir ve uygulamadan kaldırılamaz.
- **Video biçimi**: eski bilgisayarlar zorlanmasın diye AV1/VP9 yerine H.264 istenir (en çok 1080p).
- **"Bir hata oluştu. Yenileyin veya daha sonra tekrar deneyin."**: YouTube, tarayıcı doğrulaması tamamlanmayan videoyu yaklaşık 45 saniye sonra böyle keser. Windows 7'deki nedeni, uygulamanın adını YouTube'dan gizlemesiydi; 0.1.21'den beri gizlenmez (`electron/youtube.cjs`, `setUserAgent`). Uygulama videoyu kaldığı yerden yeniden açar (hemen, 30 saniye ve 2 dakika sonra; en çok 3 deneme). Ayrıntılar tepsi > **YouTube hata kaydı** dosyasındadır; dosya yalnızca o bilgisayarda durur.
- **Geçmiş**: üstteki düğme, çalınan videoları günlere göre yanda listeler; dokununca video baştan açılır, tek tek ya da toptan silinir. En az 5 saniye çalan video yazılır, aynı video bir kez durur, son 1000 video saklanır. Kayıt yalnızca o bilgisayardadır (uygulamanın veri klasöründe `youtube-gecmis.json`, `electron/youtube.cjs` > `remember`), Google hesabındaki YouTube geçmişinden bağımsızdır. Küçük resimler `i.ytimg.com`'dan gelir.
- Reklam engellemek YouTube'un kullanım şartlarına aykırıdır; YouTube sayfasını değiştirince bozulabilir ya da YouTube oynatmayı durdurabilir. Resmî reklamsız seçenek YouTube Premium'dur.

## Backend kurulumu (bir kez)
1. `cd worker`; `wrangler secret put ADMIN_BOOTSTRAP_TOKEN` (uzun rastgele değer).
2. `wrangler r2 bucket create muse-media`, sonra `wrangler.toml`'daki `[[r2_buckets]]` satırlarının `#` işaretini kaldırın.
3. `ALLOWED_ORIGINS` içinde `app://muse` (masaüstü uygulaması) bulunur; geliştirme için `http://localhost:1420` ekleyin.
4. `npm --prefix ../admin run phone`, sonra `wrangler deploy`.
5. İlk yönetici: `POST {WORKER}/admin/bootstrap` gövde `{ "token": "...", "email": "...", "password": "en az 10 karakter", "name": "..." }`. `SUPER_ADMIN_EMAIL` girildiyse e-posta onunla aynı olmalıdır.

## Otomatik güncelleme
Kurulu uygulama açılışta, uykudan uyanınca ve 30 dakikada bir GitHub Releases'e bakar; oradaki sürüm numarası daha büyükse arka planda indirir, kurulum ekranı göstermeden kurar ve yeniden açılır (`electron/updater.cjs`). Hiçbir düğmeye basmak gerekmez: bilgisayar 1 dakika kullanılmayınca ya da pencere 1 dakikadır tepsideyken/küçültülmüşken kurulur.
- Kaydedilmemiş iş, açık iletişim kutusu ya da son 10 dakikada yazılmış bir şey varsa beklenir.
- "Beni hatırla" seçilmemiş oturum da güncellemeden sonra açık kalır (Windows hesabına bağlı şifreyle bir kereliğine saklanır).
- YouTube çalıyorsa durması (1 dakika sessizlik) beklenir. Hiç durmazsa en çok 12 saat sonra kurulur ve video kaldığı yerden devam eder.
- Beklemeden kurmak için üstteki şeritte **Şimdi güncelle**'ye basılır; süper yönetici tepsi > Çıkış ile kapatınca da kurulur.
- Kurulamayan sürüm 24 saat sonra yeniden denenir.

Elle bakmak için: tepsi > Güncellemeleri denetle.

### Yeni sürüm yayınlama
```powershell
npm version patch --no-git-tag-version   # 0.1.9 -> 0.1.10
# değişiklikleri commit edip push'layın
# sunucu ya da telefon sürümü de değiştiyse önce: npm run phone, sonra worker klasöründe wrangler deploy
npm run release                          # derler ve GitHub Releases'e yükler (gh ile giriş yapılmış olmalı)
```
Sürüm numarası artmadan yayınlanan değişiklik bilgisayarlara ulaşmaz. Depo herkese açık olduğundan kurulum dosyası da herkese açıktır. Uygulama imzasızdır: ilk elle kurulumda SmartScreen uyarabilir. Güncellemede yalnızca dosyanın `latest.yml`'deki özeti (sha512) doğrulanır, yani güvenlik GitHub hesabının güvenliğine bağlıdır.

## Güvenlik notu
Electron 22'nin Chromium'u eskidir ve yama almaz; Windows 7 desteği için kabul edilen bir ödünleşimdir. Yönetim arayüzü yalnızca kendi Worker'ınıza bağlanır. Uygulama içinde açılan tek dış site YouTube'dur (yukarıdaki yalıtımla); eski Chromium yüzünden oradaki risk güncel bir tarayıcıdan yüksektir. Diğer dış sayfalar tarayıcıya yönlendirilir, `contextIsolation` ve `sandbox` açıktır.

Windows 10 öncesinde sunucu sertifikaları Windows'un değil, Electron'un içindeki kök listesiyle doğrulanır (`electron/main.cjs`, `ChromeRootStoreUsed`): güncellemesiz Windows 7 bugünkü kökleri tanımaz ve uygulama hiç bağlanamazdı. Bu liste Electron 22 ile donmuştur; sunucu ileride bambaşka bir köke geçerse eski Windows'ta bağlantı yeniden kesilebilir.

## Bilinen eksikler
- Oturum belirteci `localStorage`/`sessionStorage`'da; Windows kimlik deposuna (keytar/safeStorage) taşınmalı.
- Sürükle-bırak sıralama yerine yukarı/aşağı düğmeleri var.
- CSV/Excel içe-dışa aktarma, canlı önizleme, görsel kırpma/döndürme ve markalı PDF menü yok. Menü PDF'i yazdır → PDF olarak kaydet.
- Tepsideki "Bakım modunu aç/kapat" Ayarlar ekranını açar; anahtar orada elle çevrilir.
- Paylaşım (Open Graph) başlığı ve görseli `index.html` içinde sabittir; uygulamadan değişmez.

## Emojiler (Windows 7)

Windows 7'de emoji yazı tipi olmadığı için uygulama yalnızca orada Twemoji'yi yükler (`src/lib/emoji.ts`, `src/assets/twemoji.woff2`); Windows bildirimlerinde emojiler metinden çıkarılır. Yazı tipi npm'deki `twemoji-colr-font` 15.0.3'ten alındı, paket artık desteklenmediği için dosya projede tutulur. Emoji çizimleri [Twemoji](https://github.com/twitter/twemoji), [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); lisansın tamamı `public/twemoji-LICENSE.txt`.
