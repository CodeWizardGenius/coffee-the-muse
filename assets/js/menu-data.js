/* =========================================================
   Coffee The Muse — menü verisi ve ortak render yardımcıları
   data/menu.json + data/daily.json tek kaynak.
   ========================================================= */
(() => {
  "use strict";

  const ALLERGENS = {
    sut: { label: "Süt", icon: "M12 3c3.2 3.6 5.5 6.4 5.5 9.2A5.5 5.5 0 0 1 12 17.7a5.5 5.5 0 0 1-5.5-5.5C6.5 9.4 8.8 6.6 12 3Z" },
    gluten: { label: "Gluten", icon: "M12 21V4M12 8c-3.4 0-5-1.7-5-4M12 8c3.4 0 5-1.7 5-4M12 13c-3.4 0-5-1.7-5-4M12 13c3.4 0 5-1.7 5-4M12 18c-3.4 0-5-1.7-5-4M12 18c3.4 0 5-1.7 5-4" },
    yumurta: { label: "Yumurta", icon: "M12 3.5c4.2 0 6.5 5 6.5 9.2A6.5 6.5 0 0 1 12 19.2a6.5 6.5 0 0 1-6.5-6.5C5.5 8.5 7.8 3.5 12 3.5Z" },
    kuruyemis: { label: "Kuruyemiş", icon: "M12 3.5c4.7 0 8.5 3.8 8.5 8.5s-3.8 8.5-8.5 8.5S3.5 16.7 3.5 12 7.3 3.5 12 3.5Zm0 3.2c-1.6 2.1-1.6 8.5 0 10.6 1.6-2.1 1.6-8.5 0-10.6Z" }
  };

  const TEMPERATURES = {
    sicak: { label: "Sıcak", className: "" },
    soguk: { label: "Soğuk", className: "menu-card__tag--cold" },
    tatli: { label: "Tatlı", className: "menu-card__tag--sweet" },
    karisik: { label: "Karışık", className: "menu-card__tag--mixed" }
  };

  const temperatureIcon = (value) => {
    if (value === "soguk") {
      return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M8.5 4.5 12 8l3.5-3.5M8.5 19.5 12 16l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
    }
    if (value === "karisik") {
      return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5c-2.2 2.5 2.2 3.3 0 5.8M12 4c-2.2 2.5 2.2 3.3 0 5.8M16 5c-2.2 2.5 2.2 3.3 0 5.8M4 15h16M6 12h12v5a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    if (value === "tatli") {
      return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 19h14M6 9h12v7H6zM8 9V6h8v3M9 12.5h.01M12 12.5h.01M15 12.5h.01" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    return '<svg class="temp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 3c-2 2.4 2 3.2 0 5.6M12 2c-2 2.4 2 3.2 0 5.6M16 3c-2 2.4 2 3.2 0 5.6M5 11h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-6Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  };

  const state = { menu: null, daily: null, featured: null, availability: null, promise: null };

  const workerUrl = () => String(window.MUSE_CONFIG?.workerUrl || "").replace(/\/$/, "");

  // Personelin panelden işaretlediği "Bugün yok" listesi. Worker yoksa veya
  // yanıt vermezse null döner; bu durumda data/menu.json içindeki available kullanılır.
  const fetchAvailability = () => {
    const base = workerUrl();
    if (!base || typeof fetch !== "function") return Promise.resolve(null);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = window.setTimeout(() => controller?.abort(), 2500);
    return fetch(`${base}/menu/availability`, {
      cache: "no-store",
      credentials: "omit",
      mode: "cors",
      signal: controller?.signal
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => (data && data.ok && Array.isArray(data.unavailable) ? data : null))
      .catch(() => null)
      .finally(() => window.clearTimeout(timer));
  };

  // Panelden yayınlanan "Günün önerisi" ve duyuru (Worker /daily).
  // Worker yoksa veya override kapalıysa null döner ve data/daily.json kullanılır.
  const fetchDailyOverride = () => {
    const base = workerUrl();
    if (!base || typeof fetch !== "function") return Promise.resolve(null);
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = window.setTimeout(() => controller?.abort(), 2500);
    return fetch(`${base}/daily`, {
      cache: "no-store",
      credentials: "omit",
      mode: "cors",
      signal: controller?.signal
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => (data && data.ok && data.override && data.daily ? data.daily : null))
      .catch(() => null)
      .finally(() => window.clearTimeout(timer));
  };

  const applyAvailability = (items, availability) => {
    if (!Array.isArray(items) || !availability) return items;
    const off = new Set(availability.unavailable);
    const marked = items.map((item) => (off.has(item.id) ? { ...item, available: false } : item));
    return availability.mode === "hide" ? marked.filter((item) => item.available !== false) : marked;
  };

  const escapeHtml = (value = "") =>
    String(value).replace(/[&<>"']/g, (character) => {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });

  const formatPrice = (price, currency = "TRY") => {
    if (price === null || price === undefined || price === "") return "";
    const number = Number(price);
    if (!Number.isFinite(number) || number <= 0) return "";
    try {
      return new Intl.NumberFormat("tr-TR", {
        style: "currency",
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      }).format(number);
    } catch {
      return `${number} ₺`;
    }
  };

  const priceLabel = (price, currency = "TRY") => formatPrice(price, currency) || "Fiyat için sorunuz";

  const SIZE_LABELS = { Small: "Küçük", Medium: "Orta", Large: "Büyük" };

  // Boyut fiyatları: "Küçük ₺90 · Büyük ₺120"; boyut yoksa boş döner.
  const sizesLabel = (item, currency = "TRY") =>
    Object.keys(SIZE_LABELS)
      .map((name) => {
        const size = (item.sizes || []).find((entry) => entry?.name === name);
        const price = formatPrice(size?.price, currency);
        return price ? `${SIZE_LABELS[name]}\u00a0${price}` : ""; // boyut ile fiyatı ayrı satıra düşmesin
      })
      .filter(Boolean)
      .join(" · ");

  // Boyut fiyatı girilmişse o, yoksa tek fiyat; ikisi de yoksa "Fiyat için sorunuz".
  const itemPrice = (item, currency = "TRY") => sizesLabel(item, currency) || formatPrice(item.price, currency);

  const HIDDEN_TAGS = new Set(["Sıcak", "Soğuk"]); // zaten sıcaklık rozetiyle gösteriliyor
  const itemTags = (item) => (item.tags || []).filter((tag) => tag && !HIDDEN_TAGS.has(tag));

  // Bilgi hiç girilmediyse "alerjen yok" sanılmasın: boş liste = yok, alan yok = bilinmiyor.
  const allergensKnown = (item) => Array.isArray(item.allergens);

  const allergenChips = (allergens, variant = "") => {
    if (!Array.isArray(allergens)) return '<span class="allergen-chip allergen-chip--ask">Alerjen için sorunuz</span>';
    return allergens
      .filter((key) => ALLERGENS[key])
      .map((key) => {
        const allergen = ALLERGENS[key];
        return `<span class="allergen-chip${variant}" title="${escapeHtml(allergen.label)} içerir">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${allergen.icon}"/></svg>
          <span>${escapeHtml(allergen.label)}</span>
        </span>`;
      })
      .join("");
  };

  // Yemeklerde sıcaklık girilmez; girilmediyse rozet hiç çizilmez.
  const temperatureTag = (item, base) => {
    const temperature = TEMPERATURES[item.temperature];
    if (!temperature) return "";
    const variant = temperature.className.replace("menu-card__tag", base);
    return `<span class="${base}${variant ? ` ${variant}` : ""}">${temperatureIcon(item.temperature)}${temperature.label}</span>`;
  };

  const paragraph = (value) => (value ? `<p>${escapeHtml(value)}</p>` : "");

  const imageSet = (item, sizes) => {
    if (!item.image) return "";
    const large = item.imageLarge || item.image;
    // Orandaki görsel boyutu: CLS'yi önlemek için width/height öznitelikleri.
    const dimensions = {
      "menu-espresso": [800, 1200],
      "menu-flatwhite": [800, 1200],
      "menu-filter": [800, 534],
      "menu-iced": [800, 534],
      "menu-cheesecake": [800, 534],
      "menu-croissant": [800, 640]
    }[(item.image.split("/").pop() || "").replace(/\.webp$/i, "")];
    const sizeAttributes = dimensions ? ` width="${dimensions[0]}" height="${dimensions[1]}"` : "";
    return `src="${escapeHtml(item.image)}"${sizeAttributes} srcset="${escapeHtml(item.image)} 800w, ${escapeHtml(large)} 1400w" sizes="${sizes}"`;
  };

  const load = () => {
    if (state.promise) return state.promise;

    state.promise = Promise.all([
      // Yönetim uygulamasında yayınlanan menü varsa o, yoksa data/menu.json
      (window.MUSE_CONTENT ? window.MUSE_CONTENT("menu") : Promise.resolve(null)).then((remote) => {
        if (remote && Array.isArray(remote.items) && Array.isArray(remote.categories) && remote.items.length) return { ...remote, __remote: true };
        return fetch("data/menu.json", { cache: "no-cache" }).then((response) => {
          if (!response.ok) throw new Error("Menü verisi yüklenemedi");
          return response.json();
        });
      }),
      fetch("data/daily.json", { cache: "no-cache" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
      fetch("data/featured.json", { cache: "no-cache" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
      fetchAvailability(),
      fetchDailyOverride(),
      window.MUSE_ANNOUNCEMENTS ? window.MUSE_ANNOUNCEMENTS() : Promise.resolve([])
    ])
      .then(([menu, daily, featured, availability, dailyOverride, announcements]) => {
        // Uygulamadan gelen menüde "öne çıkar" işaretli ürünler ana sayfa kartlarını belirler (en fazla 6).
        if (menu && menu.__remote && menu.items.some((i) => i.featured)) {
          const picked = menu.items.filter((i) => i.featured && i.available !== false)
            .sort((a, b) => (a.featuredOrder || 99) - (b.featuredOrder || 99)).slice(0, 6);
          if (picked.length) featured = { ...(featured || {}), items: picked };
        }
        // Öne çıkan seçilmediyse vitrin kartları yayınlanan menüdeki güncel ad, fiyat ve stokla çizilir.
        if (menu?.__remote && featured?.items) {
          featured = { ...featured, items: featured.items.flatMap((entry) => {
            const current = menu.items.find((item) => item.id === entry.id);
            return current ? [{ ...entry, ...current }] : [];
          }) };
        }
        if (availability) {
          menu = { ...menu, items: applyAvailability(menu.items, availability) };
          if (featured?.items) featured = { ...featured, items: applyAvailability(featured.items, availability) };
        }
        if (dailyOverride) daily = dailyOverride;
        // Uygulamadaki duyurular; garson panelinden o gün için yazılan duyuru varsa önce o gelir.
        // Üst şeritte gösterilenler masa sayfasında şerit olmadığı için orada da burada çıkar.
        const hasStrip = Boolean(document.querySelector(".site-header"));
        const notes = announcements.filter((item) => !item.banner || !hasStrip);
        if (notes.length) {
          const lines = notes.map((item) => [item.title, item.text].filter(Boolean).join(": "));
          if (daily?.announcement?.active && daily.announcement.text) lines.unshift(daily.announcement.text);
          const image = notes.map((item) => item.image).find((url) => /^https:\/\//.test(url || "")) || "";
          daily = { ...(daily || {}), announcement: { active: true, text: lines.join(" · "), image } };
        }
        state.menu = menu;
        state.daily = daily;
        state.featured = featured;
        state.availability = availability;
        return { menu, daily, featured, availability };
      })
      .catch((error) => {
        state.promise = null;
        throw error;
      });

    return state.promise;
  };

  const getItem = (id, menu = state.menu) =>
    menu?.items?.find((item) => item.id === id) || null;

  const getCategories = (menu = state.menu) =>
    (menu?.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));

  const getCategoryItems = (categoryId, menu = state.menu) =>
    (menu?.items || []).filter((item) => item.category === categoryId);

  const getFeatured = (menu = state.menu) =>
    (menu?.items || [])
      .filter((item) => item.featured)
      .sort((a, b) => (a.featuredOrder || 0) - (b.featuredOrder || 0));

  const getSignatures = (menu = state.menu) =>
    (menu?.items || []).filter((item) => item.signature);

  const renderFeaturedCards = (container, menu, featured) => {
    const items = featured?.items?.length ? featured.items : getFeatured(menu);
    const currency = featured?.currency || menu.currency;
    if (!items.length) {
      container.innerHTML = '<p class="menu-error">Menü yakında burada olacak.</p>';
      return;
    }

    container.innerHTML = items
      .map((item, index) => {
        const price = itemPrice(item, currency);
        const badges = [
          item.signature
            ? '<span class="menu-card__signature">Muse imzası</span>'
            : "",
          item.available === false
            ? '<span class="menu-card__soldout">Bugün yok</span>'
            : ""
        ].join("");

        return `<a class="menu-card-link" href="menu.html#item-${escapeHtml(item.id)}" data-track="menu_card">
          <article class="menu-card${item.available === false ? " is-soldout" : ""}">
            <div class="menu-card__media">
              ${item.image ? `<img ${imageSet(item, "(min-width: 900px) 32vw, 50vw")} alt="${escapeHtml(item.name)}" loading="lazy" decoding="async">` : ""}
              ${temperatureTag(item, "menu-card__tag")}
              <span class="menu-card__index" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
              ${badges}
            </div>
            <div class="menu-card__body">
              <div class="menu-card__title-row"><h3>${escapeHtml(item.name)}</h3><span class="menu-card__mark" aria-hidden="true">+</span></div>
              ${paragraph(item.description)}
              <p class="menu-card__meta">${escapeHtml([item.portion, price || "Fiyat için sorunuz"].filter(Boolean).join(" · "))}</p>
              ${allergenChips(item.allergens)}
            </div>
          </article>
        </a>`;
      })
      .join("");
  };

  const renderCategoryChips = (container, menu) => {
    const categories = getCategories(menu);
    if (!categories.length) {
      container.hidden = true;
      return;
    }
    container.innerHTML = categories
      .map(
        (category) =>
          `<a class="menu-chip" href="menu.html#${escapeHtml(category.id)}" data-track="menu_chip">${escapeHtml(category.short || category.name)}</a>`
      )
      .join("");
    container.hidden = false;
  };

  const renderFullMenu = (container, menu) => {
    const categories = getCategories(menu);
    container.innerHTML = categories
      .map((category, index) => {
        const items = getCategoryItems(category.id, menu);
        return `<div class="menu-category" id="${escapeHtml(category.id)}">
          <header class="menu-category__head">
            <span class="menu-category__num">${String(index + 1).padStart(2, "0")}</span>
            <h2>${escapeHtml(category.title || category.name)} <em>${escapeHtml(category.accent)}</em></h2>
            ${paragraph(category.description)}
          </header>
          <div class="menu-items">
            ${items
              .map((item) => {
                const price = itemPrice(item, menu.currency);
                const soldOut = item.available === false;
                return `<article class="menu-item${soldOut ? " is-soldout" : ""}" id="item-${escapeHtml(item.id)}" ${allergensKnown(item) ? `data-allergens="${escapeHtml(item.allergens.join(" "))}"` : "data-allergens-unknown"} data-category="${escapeHtml(item.category)}">
                  <div class="menu-item__main">
                    <h3>${escapeHtml(item.name)} <span>${escapeHtml(item.portion || "")}</span></h3>
                    ${paragraph(item.description)}
                    ${allergenChips(item.allergens)}
                    ${item.allergenNote ? `<p class="menu-item__note">${escapeHtml(item.allergenNote)}</p>` : ""}
                  </div>
                  <div class="menu-item__side">
                    ${item.signature ? '<span class="menu-item__badge">Muse imzası</span>' : ""}
                    ${itemTags(item).map((tag) => `<span class="menu-item__tag">${escapeHtml(tag)}</span>`).join("")}
                    ${temperatureTag(item, "menu-item__tag")}
                    <span class="menu-item__price${price ? "" : " menu-item__price--ask"}">${escapeHtml(price || "Fiyat için sorunuz")}</span>
                    ${soldOut ? '<span class="menu-item__soldout">Bugün yok</span>' : ""}
                  </div>
                </article>`;
              })
              .join("")}
          </div>
        </div>`;
      })
      .join("");
  };

  const renderCategoryNav = (container, menu) => {
    const categories = getCategories(menu);
    container.innerHTML = [
      '<span class="menu-categories__label">MENÜ</span>',
      ...categories.map(
        (category) =>
          `<a href="#${escapeHtml(category.id)}" data-category-link>${escapeHtml(category.short || category.name)}</a>`
      )
    ].join("");
  };

  const renderSignatures = (container, menu) => {
    const items = getSignatures(menu);
    container.innerHTML = items
      .map((item, index) => {
        const hasImage = Boolean(item.image);
        return `<article class="signature-card">
          <div class="signature-card__media">${
            hasImage
              ? `<img ${imageSet(item, "(min-width: 900px) 33vw, 100vw")} alt="${escapeHtml(item.name)}" loading="lazy" decoding="async">`
              : ""
          }</div>
          <div class="signature-card__body">
            <span>${String(index + 1).padStart(2, "0")}</span>
            <h3>${escapeHtml(item.name)}</h3>
            ${paragraph(item.description)}
          </div>
        </article>`;
      })
      .join("");
  };

  // Tarih damgası eski bilgiyi "bugün" gibi sunmayı engeller.
  const dailyIsFresh = (daily) => {
    if (!daily || !daily.date) return true;
    try {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
      return daily.date === today;
    } catch (error) {
      return true;
    }
  };

  const dailyLabel = (daily) =>
    dailyIsFresh(daily) ? daily?.suggestion?.eyebrow || "Günün önerisi" : "Öne çıkan";

  const renderDaily = (daily) => {
    if (!daily) return;
    const suggestion = daily.suggestion;
    const item = suggestion ? getItem(suggestion.itemId) : null;
    const announcement = daily.announcement?.active ? daily.announcement.text : "";

    document.querySelectorAll("[data-daily]").forEach((block) => {
      if (!item && !announcement) {
        block.hidden = true;
        return;
      }

      const parts = [];
      if (announcement) {
        const image = daily.announcement.image;
        if (image) parts.push(`<img class="daily-note__image" src="${escapeHtml(image)}" alt="" loading="lazy" decoding="async">`);
        parts.push(`<p class="daily-note__announcement"><span aria-hidden="true">✦</span> ${escapeHtml(announcement)}</p>`);
      }
      if (item) {
        parts.push(`<p class="daily-note__suggestion">
          <span class="daily-note__label">${escapeHtml(dailyLabel(daily))}</span>
          <strong>${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(suggestion.note || item.description || "")}</span>
          <a href="menu.html#item-${escapeHtml(item.id)}">Menüde gör <span class="arrow arrow--ne" aria-hidden="true">↗</span></a>
        </p>`);
      }

      block.innerHTML = parts.join("");
      block.hidden = false;
    });

    document.querySelectorAll("[data-daily-text]").forEach((node) => {
      node.textContent = announcement || "";
      node.closest("[data-daily-simple]")?.toggleAttribute("hidden", !announcement);
    });
  };

  const showErrors = (error) => {
    document.querySelectorAll("[data-menu-featured], [data-menu-full], [data-menu-signatures]").forEach((container) => {
      container.innerHTML =
        '<p class="menu-error">Menü yüklenemedi. <a href="menu.html">Menü sayfasını açın</a> veya personelimize sorun.</p>';
      container.setAttribute("aria-busy", "false");
    });
    if (window.console) console.warn("[Muse] Menü verisi yüklenemedi:", error);
  };

  // #item-… veya #<kategori> hedefine iner; hedef ürünü kısa süre vurgular.
  // Yükleme yavaşsa (network-first menü) kullanıcı kaydırmaya başlayabilir;
  // bu durumda hedefe geri zıplatmayız.
  let hasLanded = false;
  let landedScrollY = 0;
  let userInteracted = false;
  ["wheel", "touchmove", "keydown"].forEach((type) => {
    window.addEventListener(type, () => { userInteracted = true; }, { passive: true });
  });

  const landOnHash = () => {
    if (!document.querySelector("[data-menu-full]")) return;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const target = hash ? document.getElementById(hash) : null;
    if (!target) return;

    // Kullanıcı hedefe inmeden kaydırdıysa geri zıplatma.
    if (userInteracted || (hasLanded && Math.abs(window.scrollY - landedScrollY) > 200)) return;

    // scroll-margin-top yapışkan başlık/çubuğu hesaba katar.
    target.scrollIntoView({ block: "start" });
    hasLanded = true;
    landedScrollY = window.scrollY;

    if (target.classList.contains("menu-item")) {
      target.classList.add("is-target");
      window.setTimeout(() => target.classList.remove("is-target"), 2200);
    }
  };

  document.addEventListener("muse:site-ready", landOnHash);

  const render = async () => {
    const { menu, daily, featured } = await load();

    document.querySelectorAll("[data-menu-featured]").forEach((container) => {
      renderFeaturedCards(container, menu, featured);
    });
    document.querySelectorAll("[data-menu-chips]").forEach((container) => {
      renderCategoryChips(container, menu);
    });
    document.querySelectorAll("[data-menu-full]").forEach((container) => {
      renderFullMenu(container, menu);
    });
    document.querySelectorAll("[data-menu-categories]").forEach((container) => {
      renderCategoryNav(container, menu);
    });
    document.querySelectorAll("[data-menu-signatures]").forEach((container) => {
      renderSignatures(container, menu);
    });

    renderDaily(daily);

    document.querySelectorAll("[aria-busy='true'][data-menu-featured], [aria-busy='true'][data-menu-full], [aria-busy='true'][data-menu-categories], [aria-busy='true'][data-menu-signatures]").forEach((container) => {
      container.setAttribute("aria-busy", "false");
    });

    document.dispatchEvent(new CustomEvent("muse:menu-ready", { detail: { menu, daily } }));

    // Menü listesi JS ile yeniden oluşturulduğu için #item-… / #<kategori>
    // hedefine tarayıcının ilk atlayışı kaybolabilir; burada tekrar iniyoruz.
    if (document.querySelector("[data-menu-full]")) {
      requestAnimationFrame(landOnHash);
    }
  };

  const init = () => {
    const hasMenuTarget = document.querySelector(
      "[data-menu-featured], [data-menu-chips], [data-menu-full], [data-menu-signatures], [data-menu-categories], [data-daily]"
    );
    if (!hasMenuTarget) return;

    render().catch(showErrors);
  };

  window.MuseMenu = {
    ALLERGENS,
    TEMPERATURES,
    temperatureIcon,
    load,
    render,
    getItem,
    getCategories,
    getCategoryItems,
    getFeatured,
    getSignatures,
    formatPrice,
    itemPrice,
    itemTags,
    priceLabel,
    escapeHtml,
    allergenChips,
    paragraph
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
