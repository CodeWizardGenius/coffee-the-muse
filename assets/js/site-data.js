/* =========================================================
   Coffee The Muse — işletme verisi (data/site.json)
   Tüm iletişim, adres, saat ve durum bilgisini tek yerden besler.
   ========================================================= */
(() => {
  "use strict";

  const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const DAY_SHORT = {
    monday: "Pzt",
    tuesday: "Sal",
    wednesday: "Çar",
    thursday: "Per",
    friday: "Cum",
    saturday: "Cmt",
    sunday: "Paz"
  };
  const DAY_ORDER = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

  const state = { site: null, override: null, reviews: null, promise: null };
  // Alt klasördeki sayfalarda da (tools/qr.html) doğru dosyayı okumak için
  // yol bu betiğin konumuna göre çözülür: assets/js/ → ../../data/site.json
  const SITE_JSON = new URL("../../data/site.json", document.currentScript?.src || window.location.href).href;

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  const escapeHtml = (value = "") =>
    String(value).replace(/[&<>"']/g, (character) => {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });

  const minutes = (value) => {
    if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return null;
    const [hour, minute] = value.split(":").map(Number);
    if (hour === 24 && minute === 0) return 1440;
    if (hour > 23 || minute > 59) return null;
    return hour * 60 + minute;
  };

  const clock = (value) => (value === "24:00" ? "00:00" : value);

  const timeParts = (site, now = new Date()) => {
    const timeZone = site.timezone || "Europe/Istanbul";
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(now);

    const get = (type) => parts.find((part) => part.type === type)?.value;
    const weekday = String(get("weekday") || "").toLowerCase();
    const dayIndex = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(weekday);
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);

    return {
      day: DAY_KEYS[dayIndex] || "monday",
      minute: Number(get("hour")) * 60 + Number(get("minute")),
      date
    };
  };

  // Haftalık saat; uygulamada "Kapalı" işaretlenen gün null döner.
  const weeklyHours = (site, day) => {
    const value = site.hours?.[day];
    return value && !value.closed ? value : null;
  };

  const specialDay = (site, date) =>
    (Array.isArray(site.specialDays) ? site.specialDays : []).find((entry) => entry?.date === date) || null;

  // Özel gün (bayram, tatil) haftalık saatin önüne geçer.
  const hoursOn = (site, date, day) => {
    const special = specialDay(site, date);
    if (!special) return weeklyHours(site, day);
    return special.closed ? null : { open: special.open || "10:00", close: special.close || "18:00" };
  };

  const shiftDate = (date, days) => {
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString().slice(0, 10);
  };

  const formatHours = (site) => {
    const entries = DAY_ORDER.map((day) => {
      const value = weeklyHours(site, day);
      return value && minutes(value.open) !== null && minutes(value.close) !== null
        ? { day, label: `${clock(value.open)}–${clock(value.close)}` }
        : { day, label: "Kapalı" };
    });

    const groups = [];
    entries.forEach((entry) => {
      const last = groups[groups.length - 1];
      if (last && last.label === entry.label) last.days.push(entry.day);
      else groups.push({ label: entry.label, days: [entry.day] });
    });

    if (groups.length === 1 && groups[0].days.length === 7) {
      return `Her gün ${groups[0].label}`;
    }

    return groups
      .map((group) => {
        if (group.days.length === 1) return `${DAY_SHORT[group.days[0]]} ${group.label}`;
        return `${DAY_SHORT[group.days[0]]}–${DAY_SHORT[group.days[group.days.length - 1]]} ${group.label}`;
      })
      .join(" · ");
  };

  const statusFor = (site, now = new Date()) => {
    const hours = site.hours || {};
    const current = timeParts(site, now);
    const closedToday = Boolean(site.closedToday) && site.closedDate === current.date;

    if (closedToday) {
      return {
        closed: true,
        closedToday: true,
        message: site.closedMessage || "",
        text: site.closedMessage || "Bugün kapalıyız"
      };
    }

    // Panelden bugün için "açık" kararı verildiyse özel gün kapanışı uygulanmaz.
    const openOverride = site.closedToday === false && site.closedDate === current.date;
    const special = specialDay(site, current.date);
    if (special?.closed && !openOverride) {
      const label = String(special.label || "").trim();
      return { closed: true, closedToday: true, message: label, text: label ? `Bugün kapalıyız · ${label}` : "Bugün kapalıyız" };
    }

    if (!DAY_KEYS.some((day) => minutes(hours[day]?.open) !== null)) return null;
    const today = special?.closed ? weeklyHours(site, current.day) : hoursOn(site, current.date, current.day);
    const open = minutes(today?.open);
    const close = minutes(today?.close);

    const isOpen = open !== null && close !== null && (open <= close ? current.minute >= open && current.minute < close : current.minute >= open || current.minute < close);

    if (isOpen) {
      return {
        closed: false,
        closedToday: false,
        text: `Şu an açık · ${clock(today.close)}'da kapanıyor`
      };
    }

    // Bugün açılış henüz gelmediyse bugünü, geçtiyse sonraki açık günü bul.
    for (let offset = 0; offset < 8; offset += 1) {
      const dayIndex = (DAY_KEYS.indexOf(current.day) + offset) % 7;
      const day = DAY_KEYS[dayIndex];
      const value = hoursOn(site, shiftDate(current.date, offset), day);
      const nextOpen = minutes(value?.open);
      if (nextOpen === null) continue;
      if (offset === 0 && current.minute >= nextOpen) continue;

      const dayLabel = offset === 0 ? "Bugün" : offset === 1 ? "Yarın" : DAY_SHORT[day];
      return {
        closed: true,
        closedToday: false,
        text: `Şu an kapalı · ${dayLabel} ${clock(value.open)}'da açılıyor`
      };
    }

    return { closed: true, closedToday: false, text: "Şu an kapalı" };
  };

  const addressHtml = (address = {}) => {
    const city = [address.postalCode, address.locality].filter(Boolean).join(" ");
    const line = address.region ? `${city}/${address.region}` : city;
    if (!address.street && !line) return "";
    return `${address.street ? `${escapeHtml(address.street)}<br>` : ""}${escapeHtml(line)}`;
  };

  // Panelden verilen "Bugün kapalı" kararı (Worker /status). Yalnızca o günün
  // tarihi için geçerlidir; saatler buradan değiştirilemez. Worker yoksa veya
  // yanıt vermezse null döner ve site.json değerleri aynen kalır.
  const fetchOverride = () => {
    const base = String(window.MUSE_CONFIG?.workerUrl || "").replace(/\/$/, "");
    if (!base) return Promise.resolve(null);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = window.setTimeout(() => controller?.abort(), 2000);
    return fetch(`${base}/status`, { cache: "no-store", credentials: "omit", mode: "cors", signal: controller?.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => (data && data.ok ? data : null))
      .catch(() => null)
      .finally(() => window.clearTimeout(timer));
  };

  const applyOverride = (site, override) => {
    if (!override || !override.override || typeof override.closedToday !== "boolean") return site;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(override.date || ""))) return site;
    if (override.date !== timeParts(site).date) return site;
    return {
      ...site,
      closedToday: override.closedToday,
      closedDate: override.date,
      closedMessage: override.closedToday ? String(override.message || "").slice(0, 160) : ""
    };
  };

  // Google yorumları Worker /reviews üzerinden gelir (Places API). Anahtar
  // yalnızca Worker secret'ında durur. Uç yoksa/hata olursa site.json'daki
  // el ile girilmiş puan/yorum sayısı aynen korunur.
  const fetchReviews = () => {
    const base = String(window.MUSE_CONFIG?.workerUrl || "").replace(/\/$/, "");
    if (!base) return Promise.resolve(null);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = window.setTimeout(() => controller?.abort(), 3000);
    return fetch(`${base}/reviews`, { cache: "no-store", credentials: "omit", mode: "cors", signal: controller?.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => (data && data.ok ? data : null))
      .catch(() => null)
      .finally(() => window.clearTimeout(timer));
  };

  const applyReviews = (site, reviewsData) => {
    if (!reviewsData) return site;
    const rating = Number(reviewsData.rating);
    const count = Number(reviewsData.count);
    const hasRating = Number.isFinite(rating) && rating > 0 && rating <= 5;
    const hasCount = Number.isFinite(count) && count > 0;
    if (!hasRating && !hasCount) return site;

    let ratingUpdated = site.ratingUpdated || "";
    if (Number.isFinite(Number(reviewsData.fetchedAt)) && Number(reviewsData.fetchedAt) > 0) {
      try {
        ratingUpdated = new Intl.DateTimeFormat("tr-TR", {
          timeZone: "Europe/Istanbul",
          day: "numeric",
          month: "long",
          year: "numeric"
        }).format(new Date(Number(reviewsData.fetchedAt)));
      } catch {
        ratingUpdated = site.ratingUpdated || "";
      }
    }

    return {
      ...site,
      ...(hasRating ? { rating } : {}),
      ...(hasCount ? { reviewCount: Math.round(count) } : {}),
      ratingUpdated
    };
  };

  const load = () => {
    if (state.promise) return state.promise;

    state.promise = Promise.all([
      fetch(SITE_JSON, { cache: "no-store" }).then((response) => {
        if (!response.ok) throw new Error("site.json yüklenemedi");
        return response.json();
      }).then((json) =>
        // Yönetim uygulamasında yayınlanan işletme bilgisi, JSON'daki alanların üzerine yazar.
        (window.MUSE_CONTENT ? window.MUSE_CONTENT("site") : Promise.resolve(null)).then((remote) =>
          remote && remote.name && remote.hours ? { ...json, ...remote, address: { ...json.address, ...remote.address } } : json
        )
      ),
      fetchOverride(),
      fetchReviews()
    ])
      .then(([site, override, reviewsData]) => {
        state.site = applyReviews(applyOverride(site, override), reviewsData);
        state.override = override;
        state.reviews = Array.isArray(reviewsData?.reviews) ? reviewsData.reviews : null;
        return state.site;
      })
      .catch((error) => {
        state.promise = null;
        throw error;
      });

    return state.promise;
  };

  // QR kartlarından gelen ?masa=N (1–99); geçersizse null.
  const tableNumber = () => {
    const value = Number(new URLSearchParams(window.location.search).get("masa"));
    return Number.isInteger(value) && value >= 1 && value <= 99 ? value : null;
  };

  const render = (site) => {
    const masaForBanner = tableNumber();
    const tableNodes = $$("[data-site-table]");
    if (masaForBanner && tableNodes.length && !document.title.startsWith("Masa ")) {
      document.title = `Masa ${masaForBanner} · ${document.title}`;
    }
    tableNodes.forEach((node) => {
      node.hidden = !masaForBanner;
      const label = node.querySelector("[data-site-table-number]");
      if (label && masaForBanner) label.textContent = String(masaForBanner);
    });

    const hoursText = formatHours(site);
    const status = statusFor(site);
    const phone = String(site.phone || "").trim();
    const whatsapp = String(site.whatsapp || "").replace(/\D/g, "");
    const digits = phone.replace(/[^\d+]/g, "");
    const masa = tableNumber();
    const masaSuffix = masa ? ` (Masa ${masa})` : "";
    const feedbackText = `Merhaba, Coffee The Muse ziyaretimle ilgili geri bildirimim${masaSuffix}: `;

    $$("[data-site-name]").forEach((node) => {
      node.textContent = site.name || "";
    });

    $$("[data-site-address]").forEach((node) => {
      const html = addressHtml(site.address);
      if (!html) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.innerHTML = html;
    });

    $$("[data-site-hours]").forEach((node) => {
      if (!hoursText) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      // data-site-today: hero pratik satırı gibi "bugün" odaklı yerler kapalı günü gösterir.
      node.textContent = status?.closedToday && node.hasAttribute("data-site-today") ? "Bugün kapalıyız" : hoursText;
    });

    $$("[data-site-status]").forEach((node) => {
      if (!status) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.classList.toggle("is-closed", status.closed);
      node.innerHTML = `<i aria-hidden="true"></i> ${escapeHtml(status.text)}`;
    });
    if (status?.closedToday) {
      $$(".status-strip").forEach((node) => {
        node.hidden = true;
      });
    }

    $$("[data-site-closed]").forEach((node) => {
      node.hidden = !(status && status.closedToday);
    });
    $$("[data-site-closed-message]").forEach((node) => {
      node.textContent = status?.message || "";
      node.hidden = !(status && status.closedToday && status.message);
    });

    $$("[data-site-phone]").forEach((node) => {
      if (!phone) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.href = `tel:${digits}`;
      if (!node.hasAttribute("data-site-keep-label")) node.textContent = phone;
    });

    const email = String(site.email || "").trim();
    $$("[data-site-email]").forEach((node) => {
      node.hidden = !/^[^\s@]+@[^\s@]+$/.test(email);
      if (node.hidden) return;
      node.href = `mailto:${email}`;
      node.textContent = email;
    });

    $$("[data-site-contact-detail]").forEach((node) => {
      node.hidden = !phone && !whatsapp;
    });

    $$("[data-site-whatsapp]").forEach((node) => {
      if (!whatsapp) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      const base = node.dataset.siteWaMessage || "Merhaba, Coffee The Muse hakkında bilgi almak istiyorum";
      const message = `${base.replace(/[.!]?\s*$/, "")}${masaSuffix}`;
      node.href = `https://wa.me/${whatsapp}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
    });

    $$("[data-site-whatsapp-feedback]").forEach((node) => {
      if (!whatsapp) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.href = `https://wa.me/${whatsapp}?text=${encodeURIComponent(feedbackText)}`;
    });

    $$("[data-site-review]").forEach((node) => {
      if (!site.googleReviewUrl) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.href = site.googleReviewUrl;
    });

    // Google puanı yalnızca teyitli veri geldiyse gösterilir; JSON-LD'ye
    // aggregateRating eklenmez.
    const ratingScore = Number(site.rating);
    const reviewCount = Number(site.reviewCount);
    const hasRating = site.rating !== null && site.rating !== "" && Number.isFinite(ratingScore) && ratingScore > 0;
    const hasReviewCount = site.reviewCount !== null && site.reviewCount !== "" && Number.isFinite(reviewCount) && reviewCount > 0;
    $$("[data-site-rating]").forEach((node) => {
      if (!hasRating || !hasReviewCount) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      const scoreNode = $("[data-site-rating-score]", node);
      const countNode = $("[data-site-rating-count]", node);
      const dateNode = $("[data-site-rating-date]", node);
      if (scoreNode) {
        scoreNode.textContent = new Intl.NumberFormat("tr-TR", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1
        }).format(ratingScore);
      }
      if (countNode) countNode.textContent = new Intl.NumberFormat("tr-TR").format(Math.round(reviewCount));
      if (dateNode) {
        const updated = String(site.ratingUpdated || "").trim();
        dateNode.hidden = !updated;
        dateNode.textContent = updated ? `Son güncelleme: ${updated}` : "";
      }
    });

    // Google yorum metinleri (varsa en fazla 3 kart); hepsi escapeHtml ile basılır.
    const reviewsList = $("[data-site-reviews-list]");
    const reviewsGrid = $("[data-site-reviews-grid]");
    const reviews = Array.isArray(state.reviews) ? state.reviews : [];
    if (reviewsList && reviewsGrid) {
      const visible = reviews
        .filter((review) => review && String(review.text || "").trim())
        .slice(0, 3);
      if (visible.length) {
        reviewsGrid.innerHTML = visible
          .map((review) => {
            const author = String(review.author || "Google kullanıcısı");
            const rating = Math.min(5, Math.max(1, Math.round(Number(review.rating) || 0)));
            const initial = escapeHtml(author.trim().charAt(0).toLocaleUpperCase("tr") || "G");
            const authorHtml = review.uri
              ? `<a href="${escapeHtml(review.uri)}" target="_blank" rel="noopener noreferrer">${escapeHtml(author)}</a>`
              : escapeHtml(author);
            // İşletmenin Google'da verdiği cevap (Worker yalnızca onaylı cevabı gönderir).
            const replyText = String(review.reply?.text || "").trim();
            const replyHtml = replyText
              ? `<div class="visit-review-card__reply">
                  <p class="visit-review-card__reply-head"><strong>İşletmenin yanıtı</strong>${review.reply.relative ? ` <time>${escapeHtml(review.reply.relative)}</time>` : ""}</p>
                  <p>${escapeHtml(replyText)}</p>
                </div>`
              : "";
            return `<article class="visit-review-card">
              <header class="visit-review-card__head">
                <span class="visit-review-card__avatar" aria-hidden="true">${initial}</span>
                <span class="visit-review-card__meta">
                  <strong>${authorHtml}</strong>
                  <span class="visit-review-card__stars" role="img" aria-label="5 üzerinden ${rating} yıldız">${"★".repeat(rating)}${"☆".repeat(5 - rating)}</span>
                </span>
                ${review.relative ? `<time class="visit-review-card__time">${escapeHtml(review.relative)}</time>` : ""}
              </header>
              <p>${escapeHtml(review.text)}</p>
              ${replyHtml}
            </article>`;
          })
          .join("");
        reviewsList.hidden = false;
      } else {
        reviewsList.hidden = true;
      }
    }

    const hasReview = Boolean(site.googleReviewUrl) || Boolean(whatsapp);
    $$("[data-site-review-block], .review-actions").forEach((node) => {
      node.hidden = !hasReview;
    });

    $$("[data-site-instagram]").forEach((node) => {
      if (!site.instagram) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.href = site.instagram;
    });

    $$("[data-site-maps]").forEach((node) => {
      const latitude = Number(site.coordinates?.latitude);
      const longitude = Number(site.coordinates?.longitude);
      const hasCoordinates = Number.isFinite(latitude) && Number.isFinite(longitude);
      if (!hasCoordinates && !site.googleMapsUrl) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      // Tek adımda rota; koordinat ve place_id site.json'dan üretilir.
      const destinationParams = new URLSearchParams({ api: "1", destination: `${latitude},${longitude}` });
      if (site.placeId) destinationParams.set("destination_place_id", site.placeId);
      node.href = hasCoordinates
        ? `https://www.google.com/maps/dir/?${destinationParams.toString()}`
        : site.googleMapsUrl;
    });

    $$("[data-site-map]").forEach((node) => {
      const latitude = Number(site.coordinates?.latitude);
      const longitude = Number(site.coordinates?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.src = `https://maps.google.com/maps?q=${latitude},${longitude}&hl=tr&z=16&ie=UTF8&iwloc=&output=embed`;
    });

    $$("[data-site-coordinates]").forEach((node) => {
      const latitude = Number(site.coordinates?.latitude);
      const longitude = Number(site.coordinates?.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        node.hidden = true;
        return;
      }
      node.hidden = false;
      node.textContent = `${latitude.toFixed(5)}° K enlem · ${longitude.toFixed(5)}° D boylam`;
    });

    // Durum bandı / "bugün kapalı" şeridi gerçek yüksekliğini CSS'e taşı;
    // böylece çok satırlı mesajlarda sabit üst öğeler kırpılmaz.
    const updateStatusOffset = () => {
      const offsetSource = $(".site-closed:not([hidden])") || $(".status-strip:not([hidden])");
      const stripHeight = offsetSource ? offsetSource.offsetHeight : 0;
      // Duyuru şeridi (uygulama → Duyurular) durum bandının hemen altında durur.
      const banner = $(".site-banner");
      if (banner) banner.style.top = `calc(var(--header-height) + ${stripHeight}px)`;
      // body üzerine yazılır: body:has(...) kuralı html'den gelen değeri gölgeler.
      document.body.style.setProperty(
        "--status-offset",
        `${stripHeight + (banner ? banner.offsetHeight : 0)}px`
      );
    };
    updateStatusOffset();
    window.addEventListener("resize", updateStatusOffset, { passive: true });

    document.dispatchEvent(new CustomEvent("muse:site-ready", { detail: { site, status, hoursText } }));
  };

  const init = () => {
    const hasTarget = document.querySelector("[data-site-address], [data-site-hours], [data-site-status], [data-site-phone], [data-site-review], [data-site-maps]");
    if (!hasTarget) return;

    load()
      .then(render)
      .catch((error) => {
        console.warn("[Muse] site.json yüklenemedi:", error);
        $$("[data-site-address], [data-site-hours], [data-site-status], [data-site-phone], [data-site-whatsapp], [data-site-review], [data-site-instagram], [data-site-maps]").forEach((node) => {
          node.hidden = true;
        });
      });
  };

  window.MuseSite = {
    load,
    get: () => state.site,
    getOverride: () => state.override,
    getReviews: () => state.reviews || [],
    formatHours,
    statusFor
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
