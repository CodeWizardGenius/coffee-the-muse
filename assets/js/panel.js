/* =========================================================
   Coffee The Muse — personel paneli
   PIN oturumu, 30 sn dönen damga QR'ı, ikram onayı, masa sayacı
   ========================================================= */
(() => {
  "use strict";

  const config = window.MUSE_CONFIG || {};
  const worker = String(config.workerUrl || "").replace(/\/$/, "");
  const $ = (selector, scope = document) => scope.querySelector(selector);

  const SESSION_KEY = "muse.staffSession";
  const SESSION_EXPIRES_KEY = "muse.staffExpiresAt";
  const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;

  const EVENT_LABELS = {
    menu_hero: "Ana sayfa · Menü & Fiyatlar butonu",
    menu_nav: "Üst/mobil/alt menü · Menü",
    menu_chip: "Kategori çipi",
    menu_card: "Öne çıkan ürün kartı",
    menu_quickbar: "Hızlı çubuk · Menü",
    menu_section: "Tüm menü ve fiyatlar linki",
    search: "Menüde arama",
    whatsapp: "WhatsApp",
    call: "Arama",
    directions: "Yol tarifi",
    review: "Google yorum",
    loyalty_register: "Sadakat kartı kaydı"
  };
  const MENU_EVENTS = ["menu_hero", "menu_nav", "menu_chip", "menu_card", "menu_quickbar", "menu_section"];

  const escapeHtml = (value) =>
    String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  const eventLabel = (event) => EVENT_LABELS[event] || event;

  const state = {
    session: "",
    expiresAt: 0,
    stampUrl: "",
    nextRefreshAt: 0,
    refreshTimer: null,
    tickTimer: null,
    lookup: null,
    refreshing: false,
    wakeLock: null
  };

  const loginView = $("#login-view");
  const dashboard = $("#dashboard-view");
  const logoutButton = $("#logout-button");
  const loginForm = $("#login-form");
  const loginMessage = $("#login-message");
  const pinInput = $("#staff-pin");

  const setMessage = (node, message, isOk = false) => {
    if (!node) return;
    node.textContent = message || "";
    node.classList.toggle("is-ok", Boolean(isOk && message));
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

  const request = async (path, options = {}, auth = true) => {
    if (!worker) throw new Error("worker_missing");

    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (auth && state.session) headers.Authorization = `Bearer ${state.session}`;

    const response = await fetch(`${worker}${path}`, {
      ...options,
      headers,
      credentials: "omit",
      mode: "cors"
    });

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (response.status === 401 && auth && state.session) {
      stopSession("Oturumun süresi doldu. Yeniden giriş yapın.");
    }

    return { response, data };
  };

  const showDashboard = () => {
    loginView.hidden = true;
    dashboard.hidden = false;
    logoutButton.hidden = false;
    $("#session-info").textContent = "Oturum açık";
    refreshToken();
    loadStats();
    loadEvents();
    requestWakeLock();
  };

  const stopSession = (message) => {
    window.clearTimeout(state.refreshTimer);
    state.refreshTimer = null;
    state.session = "";
    state.stampUrl = "";
    state.lookup = null;
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_EXPIRES_KEY);
    try {
      state.wakeLock?.release?.();
    } catch {
      /* yoksay */
    }
    state.wakeLock = null;

    dashboard.hidden = true;
    logoutButton.hidden = true;
    loginView.hidden = false;
    const qr = $("#qr-target");
    if (qr) qr.innerHTML = "";
    const cardState = $("#card-state");
    if (cardState) cardState.hidden = true;
    if (pinInput) pinInput.value = "";
    if (message) setMessage(loginMessage, message);
    pinInput?.focus();
  };

  const drawQr = (token) => {
    const target = $("#qr-target");
    if (!target || !window.QRCode) return;

    target.innerHTML = "";

    const base = new URL("masa.html", window.location.href);
    base.searchParams.set("damga", token);
    base.hash = "kart";
    state.stampUrl = base.href;

    new window.QRCode(target, {
      text: state.stampUrl,
      width: 620,
      height: 620,
      colorDark: "#1E1410",
      colorLight: "#FFFFFF",
      correctLevel: window.QRCode.CorrectLevel.M
    });

    target.querySelectorAll("img").forEach((image) => {
      image.alt = "Müşterinin okutacağı damga QR kodu";
    });
    window.requestAnimationFrame(() => {
      target.querySelectorAll("img").forEach((image) => {
        image.alt = "Müşterinin okutacağı damga QR kodu";
      });
    });
  };

  const tick = () => {
    const timer = $("#qr-timer");
    const progress = $("#qr-progress");
    if (!state.session) return;

    const remaining = Math.max(0, Math.ceil((state.nextRefreshAt - Date.now()) / 1000));
    if (timer) timer.textContent = `${remaining} sn`;
    if (progress) progress.style.transform = `scaleX(${Math.min(1, remaining / 30)})`;
  };

  const refreshToken = async () => {
    if (!state.session || state.refreshing) return;

    state.refreshing = true;
    window.clearTimeout(state.refreshTimer);
    setMessage($("#qr-status"), "Yeni QR hazırlanıyor…");

    try {
      const { response, data } = await request("/panel/token");
      if (!response.ok) {
        setMessage($("#qr-status"), "QR alınamadı. Bağlantıyı kontrol edin.");
        return;
      }

      drawQr(data.token);
      state.nextRefreshAt = Date.now() + 30000;
      state.refreshTimer = window.setTimeout(refreshToken, 30000);
      setMessage($("#qr-status"), "QR müşteriye hazır.");
      tick();
    } catch (error) {
      setMessage($("#qr-status"), "Sunucuya ulaşılamadı. QR yenilenemedi.");
      console.warn("[Muse panel] token:", error);
      state.refreshTimer = window.setTimeout(refreshToken, 5000);
    } finally {
      state.refreshing = false;
    }
  };

  const restoreSession = () => {
    const session = sessionStorage.getItem(SESSION_KEY);
    const expiresAt = Number(sessionStorage.getItem(SESSION_EXPIRES_KEY)) || 0;
    if (!session || !expiresAt || expiresAt <= Date.now()) {
      stopSession("");
      return;
    }

    state.session = session;
    state.expiresAt = expiresAt;
    loginView.hidden = true;
    dashboard.hidden = false;
    logoutButton.hidden = false;
    const remainingHours = Math.max(1, Math.round((expiresAt - Date.now()) / 3600000));
    $("#session-info").textContent = `Oturum açık · ~${remainingHours} saat`;
    refreshToken();
    loadStats();
    loadEvents();
    requestWakeLock();
  };

  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    setMessage(loginMessage, "");

    if (!worker) {
      setMessage(loginMessage, "Worker adresi yapılandırılmadı. assets/js/config.js içindeki workerUrl değerini girin.");
      return;
    }

    const pin = pinInput?.value || "";
    if (!pin) {
      setMessage(loginMessage, "PIN girin.");
      return;
    }

    const button = $("button", loginForm);
    if (button) button.disabled = true;

    try {
      const { response, data } = await request(
        "/panel/login",
        { method: "POST", body: JSON.stringify({ pin }) },
        false
      );

      if (!response.ok) {
        if (data?.error === "locked") {
          const minutes = Math.max(1, Math.ceil((Number(data.retryAfter) || 900) / 60));
          setMessage(loginMessage, `Çok fazla hatalı deneme. ${minutes} dakika sonra tekrar deneyin.`);
        } else if (data?.error === "invalid_pin") {
          const remaining = Number(data.remaining);
          setMessage(
            loginMessage,
            Number.isFinite(remaining) && remaining > 0
              ? `PIN hatalı. ${remaining} deneme hakkı kaldı.`
              : "PIN hatalı."
          );
        } else {
          setMessage(loginMessage, "Giriş yapılamadı. Tekrar deneyin.");
        }
        return;
      }

      state.session = data.token;
      state.expiresAt = Number(data.expiresAt) || Date.now() + 8 * 3600000;
      sessionStorage.setItem(SESSION_KEY, state.session);
      sessionStorage.setItem(SESSION_EXPIRES_KEY, String(state.expiresAt));
      if (pinInput) pinInput.value = "";
      showDashboard();
    } catch (error) {
      setMessage(loginMessage, "Sunucuya ulaşılamadı. Worker adresini ve bağlantıyı kontrol edin.");
      console.warn("[Muse panel] login:", error);
    } finally {
      if (button) button.disabled = false;
    }
  });

  logoutButton?.addEventListener("click", () => stopSession("Oturum kapatıldı."));
  $("#qr-refresh")?.addEventListener("click", refreshToken);

  $("#lookup-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#card-id");
    const raw = input?.value || "";
    const match = raw.match(UUID_PATTERN);
    const cardId = match ? match[0].toLowerCase() : "";

    setMessage($("#lookup-message"), "");
    const cardState = $("#card-state");
    if (cardState) cardState.hidden = true;
    state.lookup = null;

    if (!cardId) {
      setMessage($("#lookup-message"), "Geçerli bir kart kimliği girin veya kart QR'ını okutun.");
      return;
    }

    try {
      const { response, data } = await request(`/card/${encodeURIComponent(cardId)}`, {}, false);
      if (!response.ok) {
        setMessage($("#lookup-message"), "Kart bulunamadı. Kimliği kontrol edin.");
        return;
      }

      state.lookup = data;
      const stamps = Number(data.stamps) || 0;
      $("#lookup-stamps").textContent = `${stamps} / 9`;
      const status = $("#lookup-status");
      const redeem = $("#redeem-button");

      if (data.rewardReady) {
        status.textContent = "İkram hazır. Onayladığınızda kart sıfırlanır ve ikram kullanılmış olarak geçmişe yazılır.";
        redeem.disabled = false;
      } else {
        status.textContent = `İkram için ${9 - stamps} damga daha gerekiyor.`;
        redeem.disabled = true;
      }

      cardState.hidden = false;
    } catch (error) {
      setMessage($("#lookup-message"), "Sunucuya ulaşılamadı.");
      console.warn("[Muse panel] lookup:", error);
    }
  });

  $("#redeem-button")?.addEventListener("click", async () => {
    if (!state.lookup) return;
    const cardId = state.lookup.cardId;
    if (!cardId) {
      setMessage($("#lookup-message"), "Kart kimliği alınamadı. Kartı yeniden getirin.");
      return;
    }

    const confirmed = window.confirm("İkramı kullanmak üzeresiniz. Kart sıfırlanacak. Onaylıyor musunuz?");
    if (!confirmed) return;

    const button = $("#redeem-button");
    if (button) button.disabled = true;

    try {
      const { response, data } = await request("/redeem", {
        method: "POST",
        body: JSON.stringify({ cardId })
      });

      if (!response.ok) {
        setMessage($("#lookup-message"), data?.error === "reward_not_ready" ? "Bu kartta hazır ikram yok." : "İkram kullanılamadı.");
        return;
      }

      state.lookup = data;
      $("#lookup-stamps").textContent = "0 / 9";
      $("#lookup-status").textContent = "İkram kullanıldı. Kart sıfırlandı.";
      setMessage($("#lookup-message"), "İkram onaylandı.", true);
      toast("İkram kullanıldı ve kart sıfırlandı.");
    } catch (error) {
      setMessage($("#lookup-message"), "Sunucuya ulaşılamadı.");
      console.warn("[Muse panel] redeem:", error);
    } finally {
      if (button) button.disabled = true;
    }
  });

  const loadStats = async () => {
    const body = $("#stats-body");
    if (!body || !state.session) return;

    try {
      const { response, data } = await request("/panel/stats?days=7");
      if (!response.ok) {
        body.innerHTML = '<tr><td colspan="3">Sayaç yüklenemedi.</td></tr>';
        return;
      }

      const today = data.today;
      const byMasa = new Map();
      (data.rows || []).forEach((row) => {
        const entry = byMasa.get(row.masa) || { today: 0, week: 0 };
        entry.week += Number(row.count) || 0;
        if (row.day === today) entry.today += Number(row.count) || 0;
        byMasa.set(row.masa, entry);
      });

      const masas = Array.from(byMasa.keys()).sort((a, b) => a - b);
      if (!masas.length) {
        body.innerHTML = '<tr><td colspan="3">Henüz QR taraması kaydedilmedi.</td></tr>';
        $("#stats-summary").textContent = "Bugün ve bu hafta masa bazında açılışlar. Kişisel veri toplanmaz.";
        return;
      }

      const totalToday = masas.reduce((sum, masa) => sum + byMasa.get(masa).today, 0);
      const totalWeek = masas.reduce((sum, masa) => sum + byMasa.get(masa).week, 0);
      $("#stats-summary").textContent = `Bugün ${totalToday} açılış · Bu hafta ${totalWeek} açılış. Kişisel veri toplanmaz.`;

      body.innerHTML = masas
        .map((masa) => {
          const entry = byMasa.get(masa);
          return `<tr><th scope="row">Masa ${masa}</th><td>${entry.today}</td><td>${entry.week}</td></tr>`;
        })
        .join("");
    } catch (error) {
      body.innerHTML = '<tr><td colspan="3">Sunucuya ulaşılamadı.</td></tr>';
      console.warn("[Muse panel] stats:", error);
    }
  };

  const loadEvents = async () => {
    const body = $("#events-body");
    if (!body || !state.session) return;

    try {
      const { response, data } = await request("/panel/events?days=7");
      if (!response.ok) {
        body.innerHTML = '<tr><td colspan="3">Etkileşimler yüklenemedi.</td></tr>';
        return;
      }

      const today = data.today;
      const byEvent = new Map();
      (data.rows || []).forEach((row) => {
        const entry = byEvent.get(row.event) || { today: 0, week: 0 };
        entry.week += Number(row.count) || 0;
        if (row.day === today) entry.today += Number(row.count) || 0;
        byEvent.set(row.event, entry);
      });

      if (!byEvent.size) {
        body.innerHTML = '<tr><td colspan="3">Henüz etkileşim kaydedilmedi.</td></tr>';
        $("#events-summary").textContent = "Bugün ve bu hafta hangi butona basıldı. Kişisel veri toplanmaz.";
        return;
      }

      const totalToday = Array.from(byEvent.values()).reduce((sum, entry) => sum + entry.today, 0);
      const totalWeek = Array.from(byEvent.values()).reduce((sum, entry) => sum + entry.week, 0);
      $("#events-summary").textContent = `Bugün ${totalToday} · Bu hafta ${totalWeek} etkileşim. Kişisel veri toplanmaz.`;

      const menuTotals = MENU_EVENTS.reduce(
        (acc, key) => {
          const entry = byEvent.get(key);
          if (entry) {
            acc.today += entry.today;
            acc.week += entry.week;
          }
          return acc;
        },
        { today: 0, week: 0 }
      );

      const rows = [];
      MENU_EVENTS.forEach((key) => {
        const entry = byEvent.get(key);
        if (!entry) return;
        rows.push(`<tr><th scope="row">${escapeHtml(eventLabel(key))}</th><td>${entry.today}</td><td>${entry.week}</td></tr>`);
      });
      if (menuTotals.today || menuTotals.week) {
        rows.push(
          `<tr class="panel-table__total"><th scope="row">Menüye giriş (toplam)</th><td>${menuTotals.today}</td><td>${menuTotals.week}</td></tr>`
        );
      }

      Array.from(byEvent.keys())
        .filter((key) => !MENU_EVENTS.includes(key))
        .sort()
        .forEach((key) => {
          const entry = byEvent.get(key);
          rows.push(`<tr><th scope="row">${escapeHtml(eventLabel(key))}</th><td>${entry.today}</td><td>${entry.week}</td></tr>`);
        });

      body.innerHTML = rows.join("");
    } catch (error) {
      body.innerHTML = '<tr><td colspan="3">Etkileşimler yüklenemedi.</td></tr>';
      console.warn("[Muse panel] events:", error);
    }
  };

  $("#stats-refresh")?.addEventListener("click", loadStats);
  $("#events-refresh")?.addEventListener("click", loadEvents);

  async function requestWakeLock() {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try {
      state.wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      /* Desteklenmiyorsa yoksay. */
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !state.session) return;
    requestWakeLock();
    if (Date.now() >= state.nextRefreshAt) refreshToken();
  });

  if (!worker) {
    setMessage(loginMessage, "Worker adresi yapılandırılmadı. assets/js/config.js içindeki workerUrl değerini girin.");
  }

  state.tickTimer = window.setInterval(tick, 1000);
  restoreSession();
})();
