/* =========================================================
   Coffee The Muse — altyapı yapılandırması

   İşletme bilgileri (adres, telefon, saatler, linkler) artık
   data/site.json içindeki tek kaynaktan gelir.
   ========================================================= */
window.MUSE_CONFIG = {
  // Site kök adresi. GitHub Pages alt yolu için sonda "/" olmalı.
  siteUrl: "https://codewizardgenius.github.io/coffee-the-muse/",

  // Cloudflare Worker adresi. Sonda "/" OLMADAN yazın.
  // Boşsa: Kartım sekmesi "Yakında" gösterir, masa sayacı çalışmaz.
  workerUrl: "https://coffee-the-muse-loyalty.zorlu-athletic.workers.dev",

  // Cloudflare Web Analytics token'ı (çerezsiz).
  // Cloudflare Dashboard → Web Analytics → site → JS snippet içindeki
  // data-cf-beacon token değeri. Boşsa beacon yüklenmez.
  analyticsToken: "",

  // loyalty.html (sunucusuz kart) günlük kodu için tuz. Değiştirirseniz
  // eski kodlar geçersiz olur. Herkese açıktır; gerçek bir sır DEĞİLDİR.
  // Bugünün kodu: node scripts/daily-code.mjs
  loyaltySalt: "51b0bb3e08e58b09e8b25a900d9b7266"
};
