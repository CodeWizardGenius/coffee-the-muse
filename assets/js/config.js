/* =========================================================
   Coffee The Muse — ortak yapılandırma

   Tüm alanlar bilinçli olarak boş bırakıldı. Doldurulmayan bir
   alanın özelliği arayüzde sessizce gizlenir.
   ========================================================= */
window.MUSE_CONFIG = {
  // Site kök adresi. GitHub Pages alt yolu için sonda "/" olmalı.
  siteUrl: "https://codewizardgenius.github.io/coffee-the-muse/",

  // Cloudflare Worker adresi. Sonda "/" OLMADAN yazın.
  // Örnek: "https://coffee-the-muse-loyalty.<account>.workers.dev"
  // Boşsa: Kartım sekmesi "Yakında" gösterir, masa sayacı çalışmaz,
  // panel girişi yapılandırma uyarısı verir.
  workerUrl: "https://coffee-the-muse-loyalty.zorlu-athletic.workers.dev",

  // Google İşletme Profili yorum bağlantısı.
  // Örnek: "https://g.page/r/AbCdEfGhIjKlMn/review"
  // veya: "https://search.google.com/local/writereview?placeid=<PLACE_ID>"
  // Boşsa: Google yorum butonu gizlenir.
  googleReviewUrl: "",

  // WhatsApp numarası: ülke kodu dahil, yalnızca rakam.
  // Örnek: "905321234567"
  // Boşsa: WhatsApp butonları ve WhatsApp geri bildirimi gizlenir.
  whatsappNumber: "",

  // Cloudflare Web Analytics token'ı (çerezsiz).
  // Cloudflare Dashboard → Web Analytics → site → "JS snippet" içindeki
  // data-cf-beacon token değeri.
  // Boşsa: beacon yüklenmez.
  analyticsToken: "",

  // İşletme bilgileri — yalnızca doğrulanmış bilgi girilmeli.
  // Açık adres örneği: { street: "Örnek Mah. Örnek Cad. No: 1" }
  address: {
    street: "",
    locality: "",
    region: "",
    postalCode: "",
    country: "TR"
  },

  // Görünen telefon. Örnek: "+90 532 123 45 67"
  // Boşsa: telefon/WhatsApp arama butonları gizlenir.
  phone: "",

  // Yalnızca doğrulanmış saatler. Örnek: "Her gün 09:00 — 23:00"
  // Boşsa: sitede nötr "Saatler için arayın" metni kullanılır.
  hours: "",

  // Google Maps'ten alınan kesin koordinat.
  // Örnek: { latitude: 41.172312, longitude: 27.496845 }
  // Boşsa: harita/schema için yaklaşık değer kullanılmaz; TODO olarak kalır.
  geo: { latitude: null, longitude: null }
};

/* Bağlantıları tek yerden besle; bilinmeyen iletişim bilgisi gösterilmez. */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG;
  const feedbackText =
    "Merhaba, Coffee The Muse ziyaretimle ilgili geri bildirimim: ";

  const apply = () => {
    const digits = String(config.whatsappNumber || "").replace(/\D/g, "");

    document.querySelectorAll("[data-google-review]").forEach((link) => {
      if (config.googleReviewUrl) {
        link.hidden = false;
        link.href = config.googleReviewUrl;
      } else {
        link.hidden = true;
      }
    });

    document.querySelectorAll("[data-whatsapp-feedback]").forEach((link) => {
      if (!digits) {
        link.hidden = true;
        return;
      }
      link.hidden = false;
      link.href = `https://wa.me/${digits}?text=${encodeURIComponent(feedbackText)}`;
    });

    const hasReviewLink = Array.from(
      document.querySelectorAll("[data-google-review], [data-whatsapp-feedback]")
    ).some((link) => !link.hidden);
    document.querySelectorAll("[data-review-block], .review-actions").forEach((block) => {
      block.hidden = !hasReviewLink;
    });

    document.querySelectorAll("[data-whatsapp-link]").forEach((link) => {
      if (!digits) {
        link.hidden = true;
        return;
      }
      link.hidden = false;
      link.href = `https://wa.me/${digits}`;
    });

    document.querySelectorAll("[data-phone-link]").forEach((link) => {
      if (!config.phone) {
        link.hidden = true;
        return;
      }
      const phone = String(config.phone).replace(/[^\d+]/g, "");
      link.hidden = false;
      link.href = `tel:${phone}`;
      if (link.dataset.phoneText !== "keep") link.textContent = config.phone;
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply, { once: true });
  } else {
    apply();
  }
})();
