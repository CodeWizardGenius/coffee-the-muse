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
npm run dist               # release\The Muse Yönetim Setup x.y.z.exe (NSIS, 64 bit)
```
32 bit Windows 7 için: `npx electron-builder --win nsis --ia32`. `latest.yml` otomatik güncelleme için kullanılır.
İkonlar `assets/icons/`ten üretilmiştir: `electron/icon.png` (pencere, tepsi), `build/icon.ico` (exe, kısayol, installer). `electron/set-icon.cjs` ikonu exe'ye paketleme sırasında yazar.

## Bildirimler
Uygulama açıkken masa çağrıları 10 saniyede, Google yorumları 5 dakikada bir kontrol edilir; ses ve Windows bildirimi verilir. Pencere kapatılınca uygulama tepside çalışmaya devam eder (tamamen kapatmak için tepsi > Çıkış).

## Backend kurulumu (bir kez)
1. `cd worker`; `wrangler secret put ADMIN_BOOTSTRAP_TOKEN` (uzun rastgele değer).
2. `wrangler r2 bucket create muse-media`, sonra `wrangler.toml`'daki `[[r2_buckets]]` satırlarının `#` işaretini kaldırın.
3. `ALLOWED_ORIGINS` içinde `app://muse` (masaüstü uygulaması) bulunur; geliştirme için `http://localhost:1420` ekleyin.
4. `wrangler deploy`.
5. İlk yönetici: `POST {WORKER}/admin/bootstrap` gövde `{ "token": "...", "email": "...", "password": "en az 10 karakter", "name": "..." }`.

## Otomatik güncelleme
`package.json > build.publish` GitHub Releases'e bakar. `npm run dist` çıktısını (`.exe`, `.blockmap`, `latest.yml`) bir release'e yükleyin. İmzasız uygulamada Windows SmartScreen uyarı gösterebilir.

## Güvenlik notu
Electron 22'nin Chromium'u eskidir ve yama almaz; Windows 7 desteği için kabul edilen bir ödünleşimdir. Uygulama yalnızca kendi Worker'ınıza bağlanır, dış sayfaları uygulama içinde açmaz (tarayıcıya yönlendirir), `contextIsolation` ve `sandbox` açıktır.

## Bilinen eksikler
- Oturum belirteci `localStorage`/`sessionStorage`'da; Windows kimlik deposuna (keytar/safeStorage) taşınmalı.
- Sürükle-bırak sıralama yerine yukarı/aşağı düğmeleri var.
- CSV/Excel içe-dışa aktarma, canlı önizleme, görsel kırpma/döndürme ve markalı PDF menü yok. Menü PDF'i yazdır → PDF olarak kaydet.
- Tepsideki "Bakım modunu aç/kapat" Ayarlar ekranını açar; anahtar orada elle çevrilir.
- Paylaşım (Open Graph) başlığı ve görseli `index.html` içinde sabittir; uygulamadan değişmez.
