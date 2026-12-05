/* =========================================================
   Coffee The Muse — A6 masa QR kartı üretici
   ========================================================= */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG || {};
  const $ = (selector) => document.querySelector(selector);

  const form = $("#qr-form");
  const sheet = $("#qr-sheet");
  const message = $("#qr-message");
  const printButtons = [$("#print-button"), $("#print-button-2")].filter(Boolean);

  const setMessage = (text) => {
    if (message) message.textContent = text || "";
  };

  const normalizeMenuBase = (value) => {
    const url = new URL(value, window.location.href);
    if (!/masa\.html$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/?$/, "/") + "masa.html";
    }
    url.search = "";
    url.hash = "";
    return url;
  };

  const menuUrlFor = (base, masa) => {
    const url = new URL(base.href);
    url.searchParams.set("masa", String(masa));
    return url.href;
  };

  const LOGO = `<svg class="qr-card__logo" viewBox="0 0 80 80" fill="none" aria-hidden="true" focusable="false">
      <circle cx="40" cy="40" r="38" stroke="currentColor" stroke-opacity=".28"/>
      <circle cx="40" cy="40" r="33.5" stroke="#C08552" stroke-opacity=".8" stroke-width="1.1" stroke-linecap="round" stroke-dasharray="1 5.5"/>
      <path d="M23 39h26v8.2c0 7.35-5.96 13.3-13.3 13.3S23 54.55 23 47.2V39Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M49 41.6h2.4a5.6 5.6 0 0 1 0 11.2H49" stroke="currentColor" stroke-width="1.8"/>
      <path d="M24.5 65.5h31" stroke="currentColor" stroke-width="1.8"/>
    </svg>`;

  const makeCard = (masa, base) => {
    const card = document.createElement("article");
    card.className = "qr-card";
    card.innerHTML = `
      <div class="qr-card__brand">${LOGO}<small>COFFEE</small><strong>The Muse</strong></div>
      <p class="qr-card__table">Masa <span>${masa}</span></p>
      <div class="qr-card__code" data-qr></div>
      <p class="qr-card__hint"><strong>Menü için okut</strong>Kameranızı karekoda tutun</p>
      <p class="qr-card__foot">Muratlı · Tekirdağ</p>
    `;

    const target = card.querySelector("[data-qr]");
    target.setAttribute("role", "img");
    target.setAttribute("aria-label", `Masa ${masa} menü QR kodu`);

    if (window.QRCode) {
      new window.QRCode(target, {
        text: menuUrlFor(base, masa),
        width: 680,
        height: 680,
        colorDark: "#1E1410",
        colorLight: "#FFFFFF",
        correctLevel: window.QRCode.CorrectLevel.M
      });
      target.querySelectorAll("img").forEach((image) => {
        image.alt = `Masa ${masa} menü QR kodu`;
      });
      window.requestAnimationFrame(() => {
        target.querySelectorAll("img").forEach((image) => {
          image.alt = `Masa ${masa} menü QR kodu`;
        });
      });
    }

    return card;
  };

  const makeReviewCard = (reviewUrl) => {
    const card = document.createElement("article");
    card.className = "qr-card qr-card--review";
    card.innerHTML = `
      <div class="qr-card__brand">${LOGO}<small>COFFEE</small><strong>The Muse</strong></div>
      <p class="qr-card__table">Deneyiminizi<br>paylaşın</p>
      <div class="qr-card__code" data-qr></div>
      <p class="qr-card__hint"><strong>Google'da yorum yazın</strong>Görüşünüz bizim için değerli</p>
      <p class="qr-card__foot">Muratlı · Tekirdağ</p>
    `;

    const target = card.querySelector("[data-qr]");
    target.setAttribute("role", "img");
    target.setAttribute("aria-label", "Google yorum QR kodu");

    if (window.QRCode) {
      new window.QRCode(target, {
        text: reviewUrl,
        width: 680,
        height: 680,
        colorDark: "#1E1410",
        colorLight: "#FFFFFF",
        correctLevel: window.QRCode.CorrectLevel.M
      });
      target.querySelectorAll("img").forEach((image) => {
        image.alt = "Google yorum QR kodu";
      });
      window.requestAnimationFrame(() => {
        target.querySelectorAll("img").forEach((image) => {
          image.alt = "Google yorum QR kodu";
        });
      });
    }

    return card;
  };

  const generate = () => {
    setMessage("");

    if (!window.QRCode) {
      setMessage("QR kütüphanesi yüklenemedi. Sayfayı yenileyin.");
      return;
    }

    const count = Math.min(Math.max(Number($("#table-count")?.value) || 0, 1), 40);
    const start = Math.min(Math.max(Number($("#table-start")?.value) || 1, 1), 99);
    const baseValue = $("#base-url")?.value?.trim();
    const reviewValue = $("#review-url")?.value?.trim();
    const includeReview = $("#include-review")?.checked;

    if (!baseValue) {
      setMessage("Masa menüsü adresini girin.");
      return;
    }

    if (start + count - 1 > 99) {
      setMessage("Masa numarası 99'u geçemez. Başlangıç veya sayıyı azaltın.");
      return;
    }

    let base;
    try {
      base = normalizeMenuBase(baseValue);
    } catch {
      setMessage("Masa menüsü adresi geçerli bir URL değil.");
      return;
    }

    let reviewUrl = "";
    if (includeReview && reviewValue) {
      try {
        reviewUrl = new URL(reviewValue).href;
      } catch {
        setMessage("Google yorum bağlantısı geçerli bir URL değil.");
        return;
      }
    }

    sheet.innerHTML = "";
    const fragment = document.createDocumentFragment();

    for (let index = 0; index < count; index += 1) {
      fragment.appendChild(makeCard(start + index, base));
    }

    if (includeReview) {
      if (reviewUrl) {
        fragment.appendChild(makeReviewCard(reviewUrl));
      } else {
        setMessage("Google yorum bağlantısı boş olduğu için yorum kartı eklenmedi. Diğer kartlar hazır.");
      }
    }

    sheet.appendChild(fragment);
    printButtons.forEach((button) => {
      button.disabled = false;
    });

    if (!message?.textContent) {
      setMessage(`${count} masa kartı hazır. Yazdırma önizlemesinden kontrol edin.`);
    }
  };

  const setup = () => {
    const base = new URL("masa.html", config.siteUrl || new URL("../", window.location.href));
    const baseInput = $("#base-url");
    if (baseInput) baseInput.value = base.href;

    const reviewInput = $("#review-url");
    const withSite = window.MuseSite
      ? window.MuseSite.load().catch(() => null)
      : Promise.resolve(null);

    withSite.then((site) => {
      if (reviewInput && site?.googleReviewUrl) reviewInput.value = site.googleReviewUrl;

      form?.addEventListener("submit", (event) => {
        event.preventDefault();
        generate();
      });

      printButtons.forEach((button) => {
        button.addEventListener("click", () => window.print());
      });

      generate();
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setup, { once: true });
  } else {
    setup();
  }
})();
