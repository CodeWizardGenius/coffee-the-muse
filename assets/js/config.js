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

/* Yönetim uygulamasında yayınlanan içerik (Worker /content/:anahtar).
   Yayınlanmış kayıt yoksa, Worker yanıt vermezse ya da 3 sn aşılırsa null döner;
   çağıran taraf data/*.json dosyasına düşer. */
window.MUSE_CONTENT = (function () {
  var cache = {};
  return function (key) {
    if (cache[key]) return cache[key];
    var base = (window.MUSE_CONFIG.workerUrl || "").replace(/\/$/, "");
    if (!base) return (cache[key] = Promise.resolve(null));
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 3000) : null;
    cache[key] = fetch(base + "/content/" + key, { mode: "cors", credentials: "omit", signal: controller ? controller.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return d && d.ok && d.content && typeof d.content === "object" ? d.content : null; })
      .catch(function () { return null; })
      .then(function (v) { if (timer) clearTimeout(timer); return v; });
    return cache[key];
  };
})();

/* Bugün geçerli duyurular (uygulama → Duyurular): aktif, başlamış ve bitmemiş olanlar. */
window.MUSE_ANNOUNCEMENTS = function () {
  return window.MUSE_CONTENT("announcements").then(function (doc) {
    var today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
    return (doc && Array.isArray(doc.items) ? doc.items : []).filter(function (item) {
      return item && item.active && (item.title || item.text) && (!item.start || item.start <= today) && (!item.end || item.end >= today);
    });
  });
};
