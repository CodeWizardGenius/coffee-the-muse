/* =========================================================
   Coffee The Muse — masa menüsü + sadakat kartı
   ========================================================= */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG || {};
  const worker = String(config.workerUrl || "").replace(/\/$/, "");
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  const CARD_KEY = "muse.cardId";
  const CODE_KEY = "muse.backupCode";
  const STATE_KEY = "muse.cardState";
  const IOS_HINT_KEY = "muse.iosHintShown";

  const state = {
    menu: null,
    daily: null,
    filter: "all",
    search: "",
    card: null,
    cardId: "",
    backupCode: "",
    stamping: false,
    activeTab: "menu"
  };

  const safeStorage = {
    get(key) {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        /* Gizli modda sessizce devam et. */
      }
    },
    remove(key) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* yoksay */
      }
    }
  };

  const uuid = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };

  const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const makeBackupCode = () => {
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
  };
  const normalizeCode = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
  const formatCode = (value) => normalizeCode(value).replace(/(.{4})(?=.)/g, "$1-");

  const api = async (path, options = {}) => {
    if (!worker) throw new Error("worker_missing");
    const response = await fetch(`${worker}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      credentials: "omit",
      mode: "cors"
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    return { ok: response.ok, status: response.status, data };
  };

  const toast = (message, isError = false) => {
    const node = $("#muse-toast");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("is-error", isError);
    node.hidden = false;
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => {
      node.hidden = true;
    }, 5200);
  };

  /* -------------------------------------------------------
     Sekmeler
     ------------------------------------------------------- */
  const tabs = $$(".masa-tab");
  const panels = $$("[data-panel]");

  const setTab = (name, options = {}) => {
    const target = tabs.find((tab) => tab.dataset.tab === name);
    if (!target) return;

    state.activeTab = name;
    tabs.forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });

    if (options.focus) target.focus({ preventScroll: true });
    if (options.updateHash !== false) {
      const hash = name === "menu" ? "" : `#${name}`;
      history.replaceState(null, "", `${location.pathname}${location.search}${hash}`);
    }
    if (options.scroll !== false) window.scrollTo({ top: 0, behavior: "auto" });

    if (name === "kart") loadCard();
  };

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setTab(tab.dataset.tab));
    tab.addEventListener("keydown", (event) => {
      const index = tabs.indexOf(tab);
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      setTab(tabs[next].dataset.tab, { focus: true });
    });
  });

  $$("[data-open-tab]").forEach((button) => {
    button.addEventListener("click", () => setTab(button.dataset.openTab, { focus: false }));
  });

  /* -------------------------------------------------------
     Masa numarası
     ------------------------------------------------------- */
  const params = new URLSearchParams(location.search);
  const masaRaw = Number(params.get("masa"));
  const masa = Number.isInteger(masaRaw) && masaRaw >= 1 && masaRaw <= 99 ? masaRaw : null;
  const tableNode = $("#masa-table");
  if (tableNode) tableNode.textContent = masa ? `Masa ${masa}` : "Masa";
  if (masa) document.title = `Masa ${masa} | The Muse`;

  /* -------------------------------------------------------
     Menü
     ------------------------------------------------------- */
  const categoryName = (id) => {
    const category = state.menu?.categories?.find((entry) => entry.id === id);
    return category?.name || "Menü";
  };

  const itemMatches = (item) => {
    if (state.filter === "signature" && !item.signature) return false;
    if (state.filter !== "all" && state.filter !== "signature" && item.category !== state.filter) return false;

    if (!state.search) return true;
    const haystack = `${item.name} ${item.description || ""} ${item.portion || ""} ${categoryName(item.category)}`.toLocaleLowerCase("tr");
    return haystack.includes(state.search);
  };

  const renderFilters = () => {
    const container = $("#masa-filters");
    if (!container || !state.menu) return;

    const filters = [
      { id: "all", label: "Tümü" },
      { id: "signature", label: "İmzalar", className: "masa-filter--signature" },
      ...(state.menu.categories || [])
        .slice()
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map((category) => ({ id: category.id, label: category.short || category.name }))
    ];

    container.innerHTML = filters
      .map(
        (filter) =>
          `<button class="masa-filter${filter.className ? ` ${filter.className}` : ""}" type="button" data-filter="${MuseMenu.escapeHtml(filter.id)}" aria-pressed="${state.filter === filter.id}">${MuseMenu.escapeHtml(filter.label)}</button>`
      )
      .join("");

    $$(".masa-filter", container).forEach((button) => {
      button.addEventListener("click", () => {
        state.filter = button.dataset.filter;
        $$(".masa-filter", container).forEach((entry) => entry.setAttribute("aria-pressed", String(entry === button)));
        renderItems();
      });
    });
  };

  const renderItems = () => {
    const container = $("#masa-items");
    const empty = $("#masa-empty");
    if (!container || !state.menu) return;

    const items = (state.menu.items || []).filter(itemMatches);

    if (!items.length) {
      container.innerHTML = "";
      container.setAttribute("aria-busy", "false");
      if (empty) empty.hidden = false;
      return;
    }

    if (empty) empty.hidden = true;
    container.innerHTML = items
      .map((item) => {
        const temperature = MuseMenu.TEMPERATURES[item.temperature];
        const tempClass =
          item.temperature === "soguk"
            ? " masa-badge--cold"
            : item.temperature === "tatli"
              ? " masa-badge--sweet"
              : item.temperature === "karisik"
                ? " masa-badge--mixed"
                : "";
        const price = MuseMenu.itemPrice(item, state.menu.currency) || "Fiyat için sorunuz";
        const soldOut = item.available === false;
        const badges = [
          item.signature ? '<span class="masa-badge masa-badge--signature">Muse imzası</span>' : "",
          temperature ? `<span class="masa-badge${tempClass}">${MuseMenu.temperatureIcon(item.temperature)}${temperature.label}</span>` : "",
          ...MuseMenu.itemTags(item).map((tag) => `<span class="masa-badge">${MuseMenu.escapeHtml(tag)}</span>`),
          soldOut ? '<span class="masa-badge masa-badge--soldout">Bugün yok</span>' : ""
        ].join("");

        return `<article class="masa-item${soldOut ? " is-soldout" : ""}" id="masa-item-${MuseMenu.escapeHtml(item.id)}" tabindex="-1">
          <div class="masa-item__head">
            <div>
              <div class="masa-item__title">
                <h2>${MuseMenu.escapeHtml(item.name)}</h2>
                <span class="masa-item__portion">${MuseMenu.escapeHtml(item.portion || "")}</span>
              </div>
            </div>
            <span class="masa-item__price${MuseMenu.itemPrice(item, state.menu.currency) ? "" : " is-ask"}">${MuseMenu.escapeHtml(price)}</span>
          </div>
          ${item.description ? `<p class="masa-item__desc">${MuseMenu.escapeHtml(item.description)}</p>` : ""}
          <div class="masa-item__meta">
            ${badges}
            ${MuseMenu.allergenChips(item.allergens)}
          </div>
          ${item.allergenNote ? `<p class="masa-item__note">${MuseMenu.escapeHtml(item.allergenNote)}</p>` : ""}
        </article>`;
      })
      .join("");

    container.setAttribute("aria-busy", "false");
  };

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

  const renderDaily = () => {
    const daily = state.daily;
    const block = $("#masa-daily");
    if (!block || !daily) return;

    const suggestion = daily.suggestion;
    const item = suggestion ? state.menu?.items?.find((entry) => entry.id === suggestion.itemId) : null;
    const announcement = daily.announcement?.active ? daily.announcement.text : "";
    const announcementNode = $("#masa-announcement");

    if (!item && !announcement) {
      block.hidden = true;
      return;
    }

    block.hidden = false;

    if (item) {
      $("#masa-daily-label").textContent = dailyLabel(daily);
      $("#masa-daily-title").textContent = item.name;
      $("#masa-daily-note").textContent = suggestion.note || item.description || "";

      const image = $("#masa-daily-image");
      const media = image?.closest(".masa-daily__media");
      if (item.image) {
        image.src = item.image;
        image.srcset = item.imageLarge ? `${item.image} 800w, ${item.imageLarge} 1400w` : "";
        image.alt = item.name;
        image.loading = "lazy";
        if (media) media.hidden = false;
      } else if (media) {
        media.hidden = true;
      }

      const jump = $("#masa-daily-jump");
      jump.hidden = false;
      jump.onclick = () => {
        state.filter = "all";
        state.search = "";
        const search = $("#menu-search");
        if (search) search.value = "";
        $("#menu-search-clear").hidden = true;
        renderFilters();
        renderItems();
        const target = document.getElementById(`masa-item-${item.id}`);
        target?.scrollIntoView({ behavior: "smooth", block: "center" });
        target?.focus({ preventScroll: true });
      };
    } else {
      $("#masa-daily-jump").hidden = true;
      const media = $("#masa-daily-image")?.closest(".masa-daily__media");
      if (media) media.hidden = true;
    }

    if (announcementNode) {
      announcementNode.textContent = announcement;
      announcementNode.hidden = !announcement;
    }
  };

  const renderLegend = () => {
    const legend = $("#allergen-legend");
    if (!legend) return;
    legend.innerHTML = MuseMenu.allergenChips(Object.keys(MuseMenu.ALLERGENS));
  };

  const initMenu = async () => {
    const container = $("#masa-items");
    try {
      const { menu, daily } = await MuseMenu.load();
      state.menu = menu;
      state.daily = daily;

      renderFilters();
      renderItems();
      renderDaily();
      renderLegend();
    } catch (error) {
      if (container) {
        container.innerHTML =
          '<p class="masa-loading">Menü yüklenemedi. İnternet bağlantınızı kontrol edip sayfayı yenileyin.</p>';
        container.setAttribute("aria-busy", "false");
      }
      console.warn("[Muse] Menü yüklenemedi:", error);
    }
  };

  const searchInput = $("#menu-search");
  const searchClear = $("#menu-search-clear");
  let searchTrackTimer = null;

  searchInput?.addEventListener("input", () => {
    state.search = searchInput.value.trim().toLocaleLowerCase("tr");
    if (searchClear) searchClear.hidden = !state.search;
    renderItems();

    window.clearTimeout(searchTrackTimer);
    if (state.search.length >= 2) {
      searchTrackTimer = window.setTimeout(() => window.MuseTrack?.("search"), 800);
    }
  });

  searchClear?.addEventListener("click", () => {
    searchInput.value = "";
    state.search = "";
    searchClear.hidden = true;
    searchInput.focus();
    renderItems();
  });

  /* -------------------------------------------------------
     Sadakat kartı
     ------------------------------------------------------- */
  const setCardStatus = (message, isError = false) => {
    const node = $("#loyalty-status");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("is-error", isError);
  };

  const setLoyaltyComingSoon = () => {
    const soon = $("#loyalty-soon");
    if (soon) soon.hidden = false;

    [
      ".loyalty-card",
      "#reward-banner",
      "#card-qr",
      ".card-backup",
      ".card-history",
      "#loyalty-status",
      "#loyalty-note"
    ].forEach((selector) => {
      const node = $(selector);
      if (node) node.hidden = true;
    });
  };

  const cacheCard = (card) => {
    try {
      safeStorage.set(STATE_KEY, JSON.stringify(card));
    } catch {
      /* yoksay */
    }
  };

  const readCachedCard = () => {
    const raw = safeStorage.get(STATE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const renderStamps = (card) => {
    const grid = $("#stamp-grid");
    if (!grid) return;
    const stamps = Math.max(0, Math.min(9, Number(card?.stamps) || 0));
    const ready = Boolean(card?.rewardReady);

    grid.innerHTML = Array.from({ length: 10 }, (_, index) => {
      if (index < 9) {
        const filled = index < stamps;
        return `<span class="stamp${filled ? " is-filled" : ""}" aria-hidden="true">${filled ? "" : index + 1}</span>`;
      }
      return `<span class="stamp stamp--reward${ready ? " is-ready" : ""}" aria-hidden="true">
        <svg class="stamp__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h16v9H4zM3 7h18v3H3zM12 7v12M12 7c-2.2 0-3.6-1.1-3.6-2.5S9.3 2 10.5 2c1 0 1.5.8 1.5 2.5C12 2.8 12.5 2 13.5 2c1.2 0 2.1.9 2.1 2.5S14.2 7 12 7Z"/></svg>
      </span>`;
    }).join("");

    const count = $("#stamp-count");
    if (count) count.textContent = `${stamps} / 9 damga`;

    const goal = $("#stamp-goal");
    if (goal) goal.textContent = ready ? "İkram hazır" : "10. kahve bizden";

    const banner = $("#reward-banner");
    if (banner) banner.hidden = !ready;

    const cardNode = $("#loyalty-card");
    if (cardNode) cardNode.setAttribute("aria-busy", "false");

    $("#card-number").textContent = state.cardId ? state.cardId.slice(0, 8).toUpperCase() : "····";
  };

  const renderHistory = (card) => {
    const list = $("#history-list");
    if (!list) return;
    const history = Array.isArray(card?.history) ? card.history : [];

    if (!history.length) {
      list.innerHTML = '<li class="card-history__empty">Henüz damga yok. Kasadaki QR kodu okutarak ilk damganızı alın.</li>';
      return;
    }

    const formatter = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
    list.innerHTML = history
      .slice()
      .sort((a, b) => Number(b.ts) - Number(a.ts))
      .map((entry) => {
        const label = entry.type === "redeem" ? "İkram kullanıldı" : "Kahve damgası";
        return `<li><strong>${label}</strong><span>${formatter.format(new Date(Number(entry.ts)))}</span></li>`;
      })
      .join("");
  };

  let qrLibraryPromise = null;
  const ensureQrLibrary = () => {
    if (window.QRCode) return Promise.resolve(true);
    if (qrLibraryPromise) return qrLibraryPromise;

    qrLibraryPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "assets/js/vendor/qrcode.min.js";
      script.onload = () => resolve(Boolean(window.QRCode));
      script.onerror = () => {
        qrLibraryPromise = null;
        resolve(false);
      };
      document.head.appendChild(script);
    });

    return qrLibraryPromise;
  };

  const renderCardQr = async () => {
    if (!worker) return;
    const panel = $("#card-qr");
    const target = $("#card-qr-target");
    if (!panel || !target || !state.cardId) return;
    if (state.activeTab !== "kart") {
      panel.hidden = true;
      return;
    }

    const ready = await ensureQrLibrary();
    if (!ready) {
      panel.hidden = true;
      return;
    }

    if (!target.childElementCount) {
      new window.QRCode(target, {
        text: state.cardId,
        width: 220,
        height: 220,
        colorDark: "#1E1410",
        colorLight: "#FFFFFF",
        correctLevel: window.QRCode.CorrectLevel.M
      });
    }

    const label = "Kart kimliği QR kodu";
    target.querySelectorAll("img").forEach((image) => {
      image.alt = label;
    });
    window.requestAnimationFrame(() => {
      target.querySelectorAll("img").forEach((image) => {
        image.alt = label;
      });
    });

    panel.hidden = false;
  };

  const renderCard = (card) => {
    state.card = card;
    renderStamps(card);
    renderHistory(card);

    const reward = $("#reward-banner");
    if (reward) reward.hidden = !card?.rewardReady;

    renderCardQr();
  };

  const updateBackupCode = () => {
    const code = $("#backup-code");
    if (code) code.textContent = formatCode(state.backupCode) || "········";
  };

  const registerCard = async () => {
    if (!worker || !state.cardId || !state.backupCode) return false;

    const result = await api("/card/register", {
      method: "POST",
      body: JSON.stringify({ cardId: state.cardId, backupCode: state.backupCode })
    });

    if (result.ok) return true;

    if (result.status === 409) {
      state.backupCode = makeBackupCode();
      safeStorage.set(CODE_KEY, state.backupCode);
      updateBackupCode();
      return registerCard();
    }

    return false;
  };

  const loadCard = async () => {
    if (!worker) {
      setLoyaltyComingSoon();
      return;
    }
    if (!state.cardId) return;

    const local = state.card || readCachedCard();
    if (local) renderCard(local);

    try {
      const result = await api(`/card/${encodeURIComponent(state.cardId)}`);
      if (!result.ok) throw new Error("card_fetch_failed");
      renderCard(result.data);
      cacheCard(result.data);
      setCardStatus("Kartınız güncel. Damga eklemek için kasadaki QR kodu okutun.");
    } catch {
      setCardStatus(
        local
          ? "Şu an sunucuya ulaşılamıyor. Son kaydedilen kartınız gösteriliyor."
          : "Kart bilgisi yüklenemedi. İnternet bağlantınızı kontrol edip yeniden deneyin.",
        !local
      );
    }
  };

  const stampErrorMessage = (error, retryAfter) => {
    switch (error) {
      case "token_expired":
        return "QR kodun süresi doldu. Kasadaki güncel kodu okutun.";
      case "token_used":
        return "Bu QR kod daha önce kullanılmış. Kasadaki yeni kodu okutun.";
      case "cooldown":
        return `Bu kart son 10 dakika içinde damga aldı. ${retryAfter ? `${Math.ceil(Number(retryAfter) / 60)} dakika sonra` : "Biraz sonra"} tekrar deneyin.`;
      case "invalid_signature":
      case "invalid_token":
        return "QR kod doğrulanamadı. Kasadaki güncel kodu okutun.";
      default:
        return "Damga eklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.";
    }
  };

  const applyStamp = async (token) => {
    if (!token || state.stamping) return;
    if (!worker) {
      toast("Sadakat sunucusu henüz yapılandırılmadı.", true);
      return;
    }

    state.stamping = true;
    setCardStatus("Damga ekleniyor…");

    try {
      const result = await api("/stamp", {
        method: "POST",
        body: JSON.stringify({ cardId: state.cardId, token })
      });

      if (!result.ok) {
        const message = stampErrorMessage(result.data?.error, result.data?.retryAfter);
        setCardStatus(message, true);
        toast(message, true);
        return;
      }

      renderCard(result.data);
      cacheCard(result.data);
      const stamps = Number(result.data.stamps) || 0;
      setCardStatus("Damganız eklendi.");
      toast(
        result.data.rewardReady
          ? "Dokuz damga tamam! Onuncu kahveniz hazır."
          : `Damga eklendi: ${stamps} / 9. Afiyet olsun!`
      );
    } catch {
      const message = "Damga eklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.";
      setCardStatus(message, true);
      toast(message, true);
    } finally {
      state.stamping = false;
    }
  };

  const initCard = async () => {
    if (!worker) {
      setLoyaltyComingSoon();
      const token = params.get("damga");
      if (token) {
        setTab("kart", { scroll: false, updateHash: true });
        history.replaceState(null, "", `${location.pathname}${masa ? `?masa=${masa}` : ""}#kart`);
      }
      return;
    }

    state.cardId = safeStorage.get(CARD_KEY) || "";
    state.backupCode = safeStorage.get(CODE_KEY) || "";
    const isNewCard = !state.cardId;

    if (state.cardId) state.cardId = state.cardId.toLowerCase();

    if (!state.cardId) {
      state.cardId = uuid();
      safeStorage.set(CARD_KEY, state.cardId);
    }
    if (!state.backupCode) {
      state.backupCode = makeBackupCode();
      safeStorage.set(CODE_KEY, state.backupCode);
    }

    updateBackupCode();
    const cached = readCachedCard();
    if (cached) {
      state.card = cached;
      renderCard(cached);
    } else {
      renderCard({ stamps: 0, history: [], rewardReady: false });
    }

    try {
      const registered = await registerCard();
      if (registered && isNewCard && !safeStorage.get("muse.loyaltyTracked")) {
        window.MuseTrack?.("loyalty_register");
        safeStorage.set("muse.loyaltyTracked", "1");
      }
    } catch {
      /* Kayıt, damga sırasında da tekrar denenebilir. */
    }
    await loadCard();

    const token = params.get("damga");
    if (token) {
      setTab("kart", { scroll: false, updateHash: true });
      await applyStamp(token);
      const clean = `${location.pathname}${masa ? `?masa=${masa}` : ""}#kart`;
      history.replaceState(null, "", clean);
    }
  };

  $("#refresh-card")?.addEventListener("click", () => loadCard());

  $("#copy-backup")?.addEventListener("click", async () => {
    const text = formatCode(state.backupCode);
    try {
      await navigator.clipboard.writeText(text);
      toast("Yedek kodu kopyalandı.");
    } catch {
      toast(`Yedek kodunuz: ${text}`);
    }
  });

  $("#restore-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#restore-code");
    const code = normalizeCode(input?.value);

    if (code.length < 8) {
      toast("Geçerli bir yedek kodu girin.", true);
      return;
    }
    if (!worker) {
      toast("Sadakat sunucusu henüz yapılandırılmadı.", true);
      return;
    }

    if (Number(state.card?.stamps) > 0) {
      const confirmed = window.confirm(
        "Bu cihazdaki mevcut kartın damgaları silinip yedek koddaki kart açılacak. Devam edilsin mi?"
      );
      if (!confirmed) return;
    }

    try {
      const result = await api("/card/recover", {
        method: "POST",
        body: JSON.stringify({ backupCode: code })
      });

      if (!result.ok) {
        toast("Bu yedek koduyla bir kart bulunamadı.", true);
        return;
      }

      state.cardId = String(result.data.cardId || "").toLowerCase();
      safeStorage.set(CARD_KEY, state.cardId);
      safeStorage.remove(STATE_KEY);
      state.card = null;
      const qr = $("#card-qr-target");
      if (qr) qr.innerHTML = "";
      input.value = "";
      toast("Kartınız geri yüklendi.");
      await loadCard();
    } catch {
      toast("Kart geri yüklenemedi. Bağlantınızı kontrol edin.", true);
    }
  });

  /* -------------------------------------------------------
     PWA kurulumu
     ------------------------------------------------------- */
  const installButton = $("#install-button");
  const iosHint = $("#ios-hint");
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  let installPrompt = null;

  if (standalone) {
    if (installButton) installButton.hidden = true;
    if (iosHint) iosHint.hidden = true;
  } else if (isIOS) {
    if (installButton) installButton.hidden = true;
    if (iosHint && !safeStorage.get(IOS_HINT_KEY)) {
      iosHint.hidden = false;
      safeStorage.set(IOS_HINT_KEY, "1");
    }
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    if (!standalone && !isIOS && installButton) installButton.hidden = false;
  });

  installButton?.addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try {
      await installPrompt.userChoice;
    } catch {
      /* yoksay */
    }
    installPrompt = null;
    installButton.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    if (installButton) installButton.hidden = true;
    if (iosHint) iosHint.hidden = true;
  });

  $("#ios-hint-close")?.addEventListener("click", () => {
    if (iosHint) iosHint.hidden = true;
    safeStorage.set(IOS_HINT_KEY, "1");
  });

  /* -------------------------------------------------------
     Garson / hesap çağrısı (yalnızca ?masa=N ve panelde açıksa)
     ------------------------------------------------------- */
  const CALL_LABELS = { waiter: "Garson çağır", bill: "Hesap iste" };
  const CALL_DONE = {
    waiter: "İletildi, personel geliyor.",
    bill: "Hesap isteğiniz iletildi, personel geliyor."
  };
  const callKey = (type) => `muse.call.${masa}.${type}`;
  const callTimers = {};

  const setCallStatus = (message, isError = false) => {
    $$("[data-call-status]").forEach((node) => {
      node.textContent = message;
      node.classList.toggle("is-error", isError);
    });
  };

  const lockCallButton = (type, until) => {
    window.clearInterval(callTimers[type]);
    const buttons = $$(`[data-call-type="${type}"]`);
    const update = () => {
      const remaining = Math.ceil((until - Date.now()) / 1000);
      buttons.forEach((button) => {
        const label = $("span", button);
        if (remaining > 0) {
          button.disabled = true;
          button.classList.add("is-sent");
          if (label) label.textContent = `${type === "bill" ? "Hesap istendi" : "Çağrıldı"} · ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
        } else {
          button.disabled = false;
          button.classList.remove("is-sent");
          if (label) label.textContent = CALL_LABELS[type];
        }
      });
      if (remaining <= 0) {
        window.clearInterval(callTimers[type]);
        safeStorage.remove(callKey(type));
      }
    };
    update();
    callTimers[type] = window.setInterval(update, 1000);
  };

  /* Kafede olma doğrulaması: önce konum, olmazsa personelin söylediği günün kodu.
     Kararı Worker verir; başarılı olursa bu masa için 1 saatlik geçiş anahtarı döner. */
  const passKey = `muse.presence.${masa}`;
  let presenceRequired = true;
  let pendingCall = "";

  const readPass = () => {
    try {
      const saved = JSON.parse(safeStorage.get(passKey) || "null");
      return saved && Number(saved.expiresAt) > Date.now() + 5000 ? String(saved.pass) : "";
    } catch {
      return "";
    }
  };

  const verifyPresence = async (proof) => {
    const result = await api("/table/verify", { method: "POST", body: JSON.stringify({ masa, ...proof }) });
    if (!result.ok) return result.data?.error || "verify_failed";
    safeStorage.set(passKey, JSON.stringify({ pass: result.data.pass, expiresAt: result.data.expiresAt }));
    return "";
  };

  const getPosition = () =>
    new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
      );
    });

  const showCodeForm = (visible) => {
    $$("[data-call-code]").forEach((form) => {
      form.hidden = !visible;
      if (!visible) form.reset();
    });
  };

  const verifyByLocation = async () => {
    setCallStatus("Kafede olduğunuz doğrulanıyor. Telefonunuz konum izni isteyebilir; konumunuz kaydedilmez.");
    const position = await getPosition();
    const error = position ? await verifyPresence(position) : "no_location";
    if (!error) return true;
    setCallStatus(
      error === "too_far"
        ? "Kafede görünmüyorsunuz. Kafedeyseniz personelden bugünün kodunu isteyip girin."
        : "Konumunuz doğrulanamadı. Personelden bugünün kodunu isteyip girin.",
      true
    );
    showCodeForm(true);
    return false;
  };

  const submitCode = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $("button", form);
    const code = String(new FormData(form).get("code") || "").replace(/\D/g, "");
    if (code.length !== 5) {
      setCallStatus("Kod 5 haneli olmalı.", true);
      return;
    }
    button.disabled = true;
    try {
      const error = await verifyPresence({ code });
      if (error) {
        setCallStatus(
          error === "locked"
            ? "Çok fazla hatalı deneme yapıldı. Lütfen personele sözlü seslenin."
            : error === "invalid_code"
              ? "Kod hatalı. Personelden bugünün kodunu isteyin."
              : "Kod doğrulanamadı. Tekrar deneyin veya personele sözlü seslenin.",
          true
        );
        return;
      }
      showCodeForm(false);
      if (pendingCall) await sendCall(pendingCall);
    } catch {
      setCallStatus("Bağlantı kurulamadı. Tekrar deneyin veya personele sözlü seslenin.", true);
    } finally {
      button.disabled = false;
    }
  };

  const sendCall = async (type, retried = false) => {
    if (!masa || !worker) return;
    pendingCall = type;
    $$(`[data-call-type="${type}"]`).forEach((button) => {
      button.disabled = true;
    });

    try {
      if (presenceRequired && !readPass() && !(await verifyByLocation())) {
        lockCallButton(type, 0);
        return;
      }
      setCallStatus("Gönderiliyor…");
      const result = await api("/table/request", {
        method: "POST",
        body: JSON.stringify({ masa, type, pass: readPass() || undefined })
      });

      if (result.data?.error === "presence_required" && !retried) {
        presenceRequired = true;
        safeStorage.remove(passKey);
        await sendCall(type, true);
        return;
      }

      if (result.ok) {
        showCodeForm(false);
        const until = Date.now() + Math.max(30, Number(result.data?.retryAfter) || 120) * 1000;
        safeStorage.set(callKey(type), String(until));
        lockCallButton(type, until);
        setCallStatus(CALL_DONE[type]);
        return;
      }

      const error = result.data?.error;
      const retryAfter = Number(result.data?.retryAfter) || 0;
      if (error === "cooldown" && retryAfter) {
        const until = Date.now() + retryAfter * 1000;
        safeStorage.set(callKey(type), String(until));
        lockCallButton(type, until);
        setCallStatus("İsteğiniz zaten iletildi; personel yolda. Biraz sonra tekrar deneyebilirsiniz.");
        return;
      }
      if (error === "disabled") {
        $$("[data-masa-call]").forEach((node) => {
          node.hidden = true;
        });
        return;
      }
      lockCallButton(type, 0);
      setCallStatus(
        error === "daily_limit"
          ? "Bu masa için bugünkü istek sınırına ulaşıldı. Lütfen personele sözlü seslenin."
          : "İstek gönderilemedi. Tekrar deneyin veya personele sözlü seslenin.",
        true
      );
    } catch {
      lockCallButton(type, 0);
      setCallStatus("Bağlantı kurulamadı. Tekrar deneyin veya personele sözlü seslenin.", true);
    }
  };

  const initTableCall = async () => {
    if (!masa || !worker || !window.MuseSite?.load) return;
    try {
      await window.MuseSite.load();
    } catch {
      return;
    }
    const status = window.MuseSite.getOverride?.();
    if (!status || status.requestsEnabled !== true) return;
    presenceRequired = status.presenceRequired !== false;

    $$("[data-masa-call]").forEach((node) => {
      node.hidden = false;
    });
    const note = $("[data-order-note]");
    if (note) {
      note.textContent =
        "Siparişinizi masada sözlü olarak verebilirsiniz. Güncel fiyatlar için personelimize danışın. Bu sayfadan ödeme alınmaz.";
    }

    Object.keys(CALL_LABELS).forEach((type) => {
      const until = Number(safeStorage.get(callKey(type))) || 0;
      if (until > Date.now()) lockCallButton(type, until);
    });

    $$("[data-call-type]").forEach((button) => {
      button.addEventListener("click", () => sendCall(button.dataset.callType));
    });
    $$("[data-call-code]").forEach((form) => form.addEventListener("submit", submitCode));
  };

  /* -------------------------------------------------------
     Başlangıç
     ------------------------------------------------------- */
  const hash = location.hash.replace("#", "");
  setTab(hash === "kart" || hash === "yorum" ? hash : "menu", { updateHash: false, scroll: false });

  initMenu();
  initCard();
  initTableCall();
})();
