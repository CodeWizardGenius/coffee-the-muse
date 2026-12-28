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
    menu_hero: "Ana sayfa · Menü butonu",
    menu_nav: "Üst/mobil/alt menü · Menü",
    menu_chip: "Kategori çipi",
    menu_card: "Öne çıkan ürün kartı",
    menu_quickbar: "Hızlı çubuk · Menü",
    menu_section: "Tüm menü linki",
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
    startOps();
  };

  const stopSession = (message) => {
    stopOps();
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
    startOps();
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
      const summaryText = `Bugün ${totalToday} açılış · Bu hafta ${totalWeek} açılış. Kişisel veri toplanmaz.`;
      $("#stats-summary").textContent = summaryText;

      const html = masas
        .map((masa) => {
          const entry = byMasa.get(masa);
          return `<tr><th scope="row">Masa ${masa}</th><td>${entry.today}</td><td>${entry.week}</td></tr>`;
        })
        .join("");
      body.innerHTML = html;
      savePanelCache("stats", { summary: summaryText, html });
    } catch (error) {
      const cached = readPanelCache("stats");
      if (cached) {
        $("#stats-summary").textContent = `${cached.summary} (Son kaydedilen — bağlantı yok)`;
        body.innerHTML = cached.html;
      } else {
        body.innerHTML = '<tr><td colspan="3">Sunucuya ulaşılamadı.</td></tr>';
      }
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

      const html = rows.join("");
      const summaryText = `Bugün ${totalToday} · Bu hafta ${totalWeek} etkileşim. Kişisel veri toplanmaz.`;
      $("#events-summary").textContent = summaryText;
      body.innerHTML = html;
      savePanelCache("events", { summary: summaryText, html });
    } catch (error) {
      const cached = readPanelCache("events");
      if (cached) {
        $("#events-summary").textContent = `${cached.summary} (Son kaydedilen — bağlantı yok)`;
        body.innerHTML = cached.html;
      } else {
        body.innerHTML = '<tr><td colspan="3">Etkileşimler yüklenemedi.</td></tr>';
      }
      console.warn("[Muse panel] events:", error);
    }
  };

  $("#stats-refresh")?.addEventListener("click", loadStats);
  $("#events-refresh")?.addEventListener("click", loadEvents);

  /* =========================================================
     İşletme operasyonu: masa çağrıları, durum, ayarlar, stok
     ========================================================= */
  const SOUND_KEY = "muse.panelSound";
  const CALL_TYPE_LABELS = { waiter: "Garson", bill: "Hesap" };
  const ops = {
    pollTimer: null,
    tickTimer: null,
    seen: null,
    open: [],
    serverOffset: 0,
    audio: null,
    menu: null,
    unavailable: new Set(),
    loadingCalls: false
  };

  const readSoundPref = () => {
    try {
      return localStorage.getItem(SOUND_KEY) !== "0";
    } catch {
      return true;
    }
  };

  const soundInput = $("#calls-sound");
  if (soundInput) {
    soundInput.checked = readSoundPref();
    soundInput.addEventListener("change", () => {
      try {
        localStorage.setItem(SOUND_KEY, soundInput.checked ? "1" : "0");
      } catch {
        /* yoksay */
      }
      if (soundInput.checked) primeAudio();
    });
  }

  // Tarayıcılar sesi ancak bir kullanıcı etkileşiminden sonra açar.
  function primeAudio() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    try {
      if (!ops.audio) ops.audio = new AudioContext();
      if (ops.audio.state === "suspended") ops.audio.resume();
    } catch {
      ops.audio = null;
    }
  }
  document.addEventListener("pointerdown", () => soundInput?.checked && primeAudio(), { once: true });
  document.addEventListener("keydown", () => soundInput?.checked && primeAudio(), { once: true });

  const alertNewCall = () => {
    if (soundInput?.checked && ops.audio && ops.audio.state === "running") {
      try {
        const context = ops.audio;
        [0, 0.22].forEach((offset, index) => {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.type = "sine";
          oscillator.frequency.value = index ? 1046 : 784;
          gain.gain.setValueAtTime(0.0001, context.currentTime + offset);
          gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + offset + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + offset + 0.2);
          oscillator.connect(gain).connect(context.destination);
          oscillator.start(context.currentTime + offset);
          oscillator.stop(context.currentTime + offset + 0.22);
        });
      } catch {
        /* ses çalınamazsa görsel uyarı yeterli */
      }
    }
    if (soundInput?.checked && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate([180, 80, 180]);
      } catch {
        /* yoksay */
      }
    }
  };

  const minutesAgo = (createdAt) => {
    const diff = Math.max(0, Date.now() + ops.serverOffset - createdAt);
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return "az önce";
    if (minutes < 60) return `${minutes} dk önce`;
    return `${Math.floor(minutes / 60)} sa ${minutes % 60} dk önce`;
  };

  const renderCalls = () => {
    const list = $("#calls-list");
    const count = $("#calls-count");
    if (!list) return;

    if (count) {
      count.textContent = String(ops.open.length);
      count.hidden = !ops.open.length;
    }

    if (!ops.open.length) {
      list.innerHTML = '<li class="panel-calls__empty">Açık çağrı yok.</li>';
      return;
    }

    // Odak kaybolmasın: mevcut satırları yeniden kullan.
    const active = document.activeElement?.closest?.("[data-call-id]")?.dataset.callId;
    list.innerHTML = ops.open
      .map((call) => {
        const label = CALL_TYPE_LABELS[call.type] || call.type;
        return `<li class="panel-call panel-call--${escapeHtml(call.type)}" data-call-id="${escapeHtml(call.id)}">
          <span class="panel-call__masa">Masa ${Number(call.masa)}</span>
          <span class="panel-call__type">${escapeHtml(label)}</span>
          <span class="panel-call__time" data-created="${Number(call.createdAt)}">${escapeHtml(minutesAgo(call.createdAt))}</span>
          <button class="panel-call__done" type="button" data-close-call="${escapeHtml(call.id)}" aria-label="Masa ${Number(call.masa)} ${escapeHtml(label.toLowerCase())} çağrısını tamamlandı olarak işaretle">Tamamlandı</button>
        </li>`;
      })
      .join("");

    if (active) list.querySelector(`[data-call-id="${CSS.escape(active)}"] button`)?.focus();
  };

  const loadCalls = async () => {
    if (!state.session || ops.loadingCalls) return;
    ops.loadingCalls = true;
    try {
      const { response, data } = await request("/panel/requests");
      if (!response.ok) {
        $("#calls-summary").textContent = "Çağrılar yüklenemedi. Bağlantıyı kontrol edin.";
        return;
      }

      ops.serverOffset = Number(data.now) ? Number(data.now) - Date.now() : 0;
      const open = Array.isArray(data.open) ? data.open : [];
      const fresh = ops.seen ? open.filter((call) => !ops.seen.has(call.id)) : [];
      ops.seen = new Set(open.map((call) => call.id));
      ops.open = open;
      renderCalls();
      $("#calls-code-value").textContent = String(data.presenceCode || "");
      $("#calls-code").hidden = !data.presenceCode;

      if (fresh.length) {
        const text = fresh
          .map((call) => `Masa ${Number(call.masa)}: ${(CALL_TYPE_LABELS[call.type] || "").toLowerCase()} istiyor`)
          .join(". ");
        const live = $("#calls-live");
        if (live) live.textContent = `Yeni çağrı. ${text}.`;
        toast(`Yeni çağrı · ${text}`);
        alertNewCall();
      }

      const today = data.counts?.today || {};
      const week = data.counts?.week || {};
      $("#calls-summary").textContent =
        `Bugün ${Number(today.total) || 0} çağrı (garson ${Number(today.waiter) || 0}, hesap ${Number(today.bill) || 0}) · ` +
        `Bu hafta ${Number(week.total) || 0}. 10 saniyede bir yenilenir.`;
    } catch (error) {
      $("#calls-summary").textContent = "Sunucuya ulaşılamadı. Çağrılar güncellenemiyor.";
      console.warn("[Muse panel] requests:", error);
    } finally {
      ops.loadingCalls = false;
    }
  };

  $("#calls-list")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-close-call]");
    if (!button) return;
    const id = button.dataset.closeCall;
    button.disabled = true;
    try {
      const { response } = await request("/panel/requests/close", { method: "POST", body: JSON.stringify({ id }) });
      if (!response.ok) {
        button.disabled = false;
        toast("Çağrı kapatılamadı. Tekrar deneyin.", true);
        return;
      }
      const row = button.closest("[data-call-id]");
      const next = row?.nextElementSibling?.querySelector("button") || row?.previousElementSibling?.querySelector("button");
      ops.open = ops.open.filter((call) => call.id !== id);
      renderCalls();
      (next ? $(`[data-close-call="${CSS.escape(next.dataset.closeCall)}"]`) : $("#calls-refresh"))?.focus();
    } catch {
      button.disabled = false;
      toast("Sunucuya ulaşılamadı.", true);
    }
  });

  $("#calls-refresh")?.addEventListener("click", loadCalls);

  /* ---------------- Bugün kapalı ---------------- */
  const renderStatus = (data) => {
    const current = $("#status-current");
    const closedInput = $("#status-closed");
    const messageInput = $("#status-message");
    if (!data) return;
    if (closedInput) closedInput.checked = data.override ? Boolean(data.closedToday) : false;
    if (messageInput) messageInput.value = data.override && data.closedToday ? data.message || "" : "";
    if (current) {
      current.textContent = data.override
        ? data.closedToday
          ? `Şu an sitede: Bugün kapalıyız${data.message ? ` — “${data.message}”` : ""} (${data.date}).`
          : `Şu an sitede: Bugün açık (panelden, ${data.date}).`
        : "Şu an sitede: normal saatler (data/site.json). Panelden bugün için bir karar verilmedi.";
    }
  };

  const loadStatus = async () => {
    try {
      const { response, data } = await request("/panel/status");
      if (response.ok) renderStatus(data);
      else setMessage($("#status-message-out"), "Durum yüklenemedi.");
    } catch {
      setMessage($("#status-message-out"), "Sunucuya ulaşılamadı.");
    }
  };

  const saveStatus = async (payload) => {
    const out = $("#status-message-out");
    setMessage(out, "");
    try {
      const { response, data } = await request("/panel/status", { method: "POST", body: JSON.stringify(payload) });
      if (!response.ok) {
        setMessage(out, "Durum kaydedilemedi.");
        return;
      }
      renderStatus(data);
      setMessage(out, payload.clear ? "Site normal saatlere döndü." : "Yayınlandı. Sitede birkaç saniye içinde görünür.", true);
    } catch {
      setMessage(out, "Sunucuya ulaşılamadı.");
    }
  };

  $("#status-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const closed = Boolean($("#status-closed")?.checked);
    if (closed && !window.confirm("Sitede bugün için “Bugün kapalıyız” gösterilecek. Onaylıyor musunuz?")) return;
    saveStatus({ closed, message: String($("#status-message")?.value || "").slice(0, 160) });
  });

  $("#status-reset")?.addEventListener("click", () => saveStatus({ closed: false, clear: true }));

  /* ---------------- Ayarlar ---------------- */
  const resetSelect = $("#set-reset");
  if (resetSelect && !resetSelect.options.length) {
    resetSelect.innerHTML = Array.from({ length: 24 }, (_, hour) => {
      const label = `${String(hour).padStart(2, "0")}:00`;
      return `<option value="${hour}">${label}</option>`;
    }).join("");
  }

  const renderSettings = (settings) => {
    if (!settings) return;
    $("#set-requests").checked = Boolean(settings.requestsEnabled);
    $("#set-presence").checked = settings.presenceRequired !== false;
    $("#set-cooldown").value = settings.cooldownSeconds;
    $("#set-limit").value = settings.dailyLimit;
    $("#set-reset").value = String(settings.resetHour);
    $("#set-soldout").value = settings.soldoutMode;
  };

  const loadSettings = async () => {
    try {
      const { response, data } = await request("/panel/settings");
      if (response.ok) renderSettings(data.settings);
      else setMessage($("#settings-message"), "Ayarlar yüklenemedi.");
    } catch {
      setMessage($("#settings-message"), "Sunucuya ulaşılamadı.");
    }
  };

  $("#settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const out = $("#settings-message");
    setMessage(out, "");
    const payload = {
      requestsEnabled: Boolean($("#set-requests")?.checked),
      presenceRequired: Boolean($("#set-presence")?.checked),
      cooldownSeconds: Number($("#set-cooldown")?.value),
      dailyLimit: Number($("#set-limit")?.value),
      resetHour: Number($("#set-reset")?.value),
      soldoutMode: $("#set-soldout")?.value === "hide" ? "hide" : "show"
    };
    try {
      const { response, data } = await request("/panel/settings", { method: "POST", body: JSON.stringify(payload) });
      if (!response.ok) {
        setMessage(out, "Ayarlar kaydedilemedi.");
        return;
      }
      renderSettings(data.settings);
      setMessage(out, "Kaydedildi.", true);
      loadStock();
    } catch {
      setMessage(out, "Sunucuya ulaşılamadı.");
    }
  });

  /* ---------------- Günün önerisi ve duyuru ---------------- */
  // Uygulamadan yayınlanan menü; yoksa ya da sunucuya ulaşılamazsa sitenin yedeği.
  const loadMenu = async () => {
    if (ops.menu) return;
    const remote = await window.MUSE_CONTENT?.("menu");
    if (remote?.items?.length && remote.categories) {
      ops.menu = remote;
      return;
    }
    const response = await fetch("data/menu.json", { cache: "no-cache" });
    if (response.ok) ops.menu = await response.json();
  };

  const populateDailySelect = () => {
    const select = $("#daily-item");
    const menu = ops.menu;
    if (!select || !menu || select.dataset.populated === "1") return;

    const current = select.value;
    const categories = (menu.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const items = menu.items || [];
    const groups = categories
      .map((category) => {
        const options = items
          .filter((item) => item.category === category.id)
          .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`)
          .join("");
        return options ? `<optgroup label="${escapeHtml(category.name)}">${options}</optgroup>` : "";
      })
      .join("");

    select.innerHTML = `<option value="">Ürün seçmeyin (yalnızca duyuru)</option>${groups}`;
    if (current) select.value = current;
    select.dataset.populated = "1";
  };

  const renderDaily = (data) => {
    const current = $("#daily-current");
    const itemSelect = $("#daily-item");
    const noteInput = $("#daily-note");
    const announcementInput = $("#daily-announcement");
    if (!data) return;

    const daily = data.override ? data.daily : null;
    if (itemSelect) itemSelect.value = daily?.suggestion?.itemId || "";
    if (noteInput) noteInput.value = daily?.suggestion?.note || "";
    if (announcementInput) announcementInput.value = daily?.announcement?.active ? daily.announcement.text || "" : "";

    if (current) {
      if (!daily) {
        current.textContent = "Şu an sitede: data/daily.json kullanılıyor. Panelden aktif bir öneri/duyuru yok.";
      } else {
        const item = daily.suggestion?.itemId
          ? ops.menu?.items?.find((entry) => entry.id === daily.suggestion.itemId)?.name || daily.suggestion.itemId
          : "";
        const parts = [];
        if (item) parts.push(`Öneri: ${item}`);
        if (daily.announcement?.active && daily.announcement.text) parts.push(`Duyuru: “${daily.announcement.text}”`);
        current.textContent = `Şu an sitede (${daily.date || "güncel"}): ${parts.join(" · ") || "Boş"}.`;
      }
    }
  };

  const loadDaily = async () => {
    try {
      await loadMenu();
      populateDailySelect();
      const { response, data } = await request("/panel/daily");
      if (response.ok) renderDaily(data);
      else setMessage($("#daily-message"), "Günün önerisi yüklenemedi.");
    } catch {
      setMessage($("#daily-message"), "Sunucuya ulaşılamadı.");
    }
  };

  const saveDaily = async (payload) => {
    const out = $("#daily-message");
    setMessage(out, "");
    try {
      const { response, data } = await request("/panel/daily", { method: "POST", body: JSON.stringify(payload) });
      if (!response.ok) {
        setMessage(out, "Kaydedilemedi. Alanları kontrol edin.");
        return;
      }
      renderDaily(data);
      setMessage(
        out,
        payload.clear ? "Kaldırıldı. Site data/daily.json değerine döndü." : "Yayınlandı. Sitede hemen görünür.",
        true
      );
    } catch {
      setMessage(out, "Sunucuya ulaşılamadı.");
    }
  };

  $("#daily-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const itemId = String($("#daily-item")?.value || "").trim();
    const note = String($("#daily-note")?.value || "").trim().slice(0, 160);
    const announcement = String($("#daily-announcement")?.value || "").trim().slice(0, 160);
    if (!itemId && !announcement) {
      setMessage($("#daily-message"), "En az bir ürün seçin veya duyuru metni yazın.");
      return;
    }
    saveDaily({ itemId, note, announcement, announcementActive: Boolean(announcement) });
  });

  $("#daily-clear")?.addEventListener("click", () => saveDaily({ clear: true }));
  $("#daily-refresh")?.addEventListener("click", loadDaily);

  /* ---------------- Bugün tükenenler ---------------- */
  const renderStock = () => {
    const list = $("#stock-list");
    const menu = ops.menu;
    if (!list || !menu) return;

    const categories = (menu.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const items = menu.items || [];
    list.innerHTML = categories
      .map((category) => {
        const rows = items
          .filter((item) => item.category === category.id)
          .map((item) => {
            const off = ops.unavailable.has(item.id);
            return `<li class="panel-stock__row${off ? " is-off" : ""}">
              <span class="panel-stock__name">${escapeHtml(item.name)}</span>
              <button class="panel-stock__toggle" type="button" data-stock-item="${escapeHtml(item.id)}" aria-pressed="${off}" aria-label="${escapeHtml(item.name)}: ${off ? "bugün yok" : "var"}. Değiştirmek için basın.">
                <span class="panel-stock__state">${off ? "Bugün yok" : "Var"}</span>
              </button>
            </li>`;
          })
          .join("");
        return `<div class="panel-stock__group"><h3>${escapeHtml(category.name)}</h3><ul>${rows}</ul></div>`;
      })
      .join("");

    const offCount = items.filter((item) => ops.unavailable.has(item.id)).length;
    $("#stock-summary").textContent = offCount
      ? `${offCount} ürün bugün yok olarak işaretli. İşaretler her gün ${ops.resetLabel || "04:00"}'te otomatik sıfırlanır.`
      : `Tüm ürünler var. İşaretler her gün ${ops.resetLabel || "04:00"}'te otomatik sıfırlanır.`;

    const missing = items.filter((item) => item.price === null || item.price === undefined || item.price === "").length;
    const warning = $("#stock-price-warning");
    if (warning) {
      warning.hidden = !missing;
      warning.textContent = missing
        ? `${missing} ürünün fiyatı eksik; menüde “Fiyat için sorunuz” görünür. Fiyatlar yönetim uygulamasında Kasa Ürünleri ve Site Menüsü sayfalarından girilir.`
        : "";
    }
  };

  const applyAvailabilityData = (data) => {
    ops.unavailable = new Set(Array.isArray(data?.unavailable) ? data.unavailable : []);
    const hour = Number(data?.resetHour);
    ops.resetLabel = Number.isInteger(hour) ? `${String(hour).padStart(2, "0")}:00` : "04:00";
  };

  const loadStock = async () => {
    try {
      await loadMenu();
      if (!ops.menu) throw new Error("menu");
      const { response, data } = await request("/panel/menu/availability");
      if (!response.ok) {
        setMessage($("#stock-message"), "Stok durumu yüklenemedi.");
        return;
      }
      applyAvailabilityData(data);
      renderStock();
    } catch (error) {
      setMessage($("#stock-message"), "Menü veya stok durumu yüklenemedi.");
      console.warn("[Muse panel] stock:", error);
    }
  };

  $("#stock-list")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-stock-item]");
    if (!button) return;
    const itemId = button.dataset.stockItem;
    const available = ops.unavailable.has(itemId);
    button.disabled = true;
    setMessage($("#stock-message"), "");
    try {
      const { response, data } = await request("/panel/menu/availability", {
        method: "POST",
        body: JSON.stringify({ itemId, available })
      });
      if (!response.ok) {
        button.disabled = false;
        setMessage($("#stock-message"), "Kaydedilemedi. Tekrar deneyin.");
        return;
      }
      applyAvailabilityData(data);
      renderStock();
      $(`[data-stock-item="${CSS.escape(itemId)}"]`)?.focus();
      const name = ops.menu?.items?.find((item) => item.id === itemId)?.name || itemId;
      setMessage($("#stock-message"), `${name}: ${available ? "var" : "bugün yok"}.`, true);
    } catch {
      button.disabled = false;
      setMessage($("#stock-message"), "Sunucuya ulaşılamadı.");
    }
  });

  $("#stock-refresh")?.addEventListener("click", loadStock);

  /* ---------------- Yaşam döngüsü ---------------- */
  function startOps() {
    stopOps();
    ops.seen = null;
    loadCalls();
    loadStatus();
    loadSettings();
    loadStock();
    loadDaily();
    loadReport();
    renderChecklist();
    ops.pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") loadCalls();
    }, 10000);
    ops.tickTimer = window.setInterval(() => {
      document.querySelectorAll(".panel-call__time[data-created]").forEach((node) => {
        node.textContent = minutesAgo(Number(node.dataset.created));
      });
    }, 30000);
  }

  function stopOps() {
    window.clearInterval(ops.pollTimer);
    window.clearInterval(ops.tickTimer);
    ops.pollTimer = null;
    ops.tickTimer = null;
    ops.open = [];
    ops.seen = null;
  }

  /* =========================================================
     P2: Çevrimdışı önbellek, PWA kurulumu, rapor/CSV, vardiya listesi
     ========================================================= */
  const CACHE_KEY = "muse.panelCache";
  const CHECKLIST_KEY = "muse.shiftChecklist";

  function readPanelCache(key) {
    try {
      const all = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      return all[key] || null;
    } catch {
      return null;
    }
  }

  function savePanelCache(key, value) {
    try {
      const all = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      all[key] = value;
      localStorage.setItem(CACHE_KEY, JSON.stringify(all));
    } catch {
      /* yoksay */
    }
  }

  const offlineBanner = $("#panel-offline");
  const syncOffline = () => {
    if (offlineBanner) offlineBanner.hidden = navigator.onLine !== false;
  };
  window.addEventListener("online", () => {
    syncOffline();
    if (state.session) {
      loadCalls();
      loadStats();
      loadEvents();
      loadReport();
    }
  });
  window.addEventListener("offline", syncOffline);
  syncOffline();

  // Panel PWA "Ana ekrana ekle"
  const installBtn = $("#panel-install");
  let deferredInstall = null;
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (!isStandalone) {
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstall = event;
      if (installBtn) installBtn.hidden = false;
    });
    installBtn?.addEventListener("click", async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try {
        await deferredInstall.userChoice;
      } catch {
        /* yoksay */
      }
      deferredInstall = null;
      installBtn.hidden = true;
    });
    window.addEventListener("appinstalled", () => {
      deferredInstall = null;
      if (installBtn) installBtn.hidden = true;
    });
  }

  /* ---------------- Rapor ve CSV dışa aktarma ---------------- */
  const renderReport = (data, isCached = false) => {
    if (!data) return;
    const summary = data.summary || {};
    $("#report-yesterday").textContent = String(Number(summary.yesterday) || 0);
    $("#report-today").textContent = String(Number(summary.today) || 0);
    $("#report-week").textContent = String(Number(summary.week) || 0);

    const hoursList = $("#report-hours");
    const hours = Array.isArray(data.hours) ? data.hours.slice(0, 6) : [];
    if (hoursList) {
      hoursList.innerHTML = hours.length
        ? hours
            .map(
              (entry) =>
                `<li>${String(entry.hour).padStart(2, "0")}:00–${String((entry.hour + 1) % 24).padStart(2, "0")}:00 · <strong>${Number(entry.count)}</strong></li>`
            )
            .join("")
        : "<li>Seçilen aralıkta henüz çağrı kaydı yok.</li>";
    }
    const lead = $("#report-summary");
    if (lead) {
      lead.textContent = isCached
        ? "Bağlantı yok — son kaydedilen çağrı özeti gösteriliyor. Kişisel veri içermez."
        : `Son ${Number(data.days) || 7} gün masa çağrısı özeti ve en yoğun saatler. Kişisel veri içermez.`;
    }
  };

  async function loadReport() {
    if (!state.session) return;
    const days = Number($("#report-days")?.value) || 7;
    try {
      const { response, data } = await request(`/panel/report?days=${days}`);
      if (!response.ok) {
        setMessage($("#report-message"), "Rapor yüklenemedi.");
        return;
      }
      setMessage($("#report-message"), "");
      renderReport(data, false);
      savePanelCache("report", data);
    } catch {
      const cached = readPanelCache("report");
      if (cached) renderReport(cached, true);
      else setMessage($("#report-message"), "Sunucuya ulaşılamadı.");
    }
  }

  const csvCell = (value) => {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const downloadCsv = (filename, headers, rows) => {
    const lines = [headers.map(csvCell).join(","), ...rows.map((row) => row.map(csvCell).join(","))];
    const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  $("#report-days")?.addEventListener("change", loadReport);
  $("#report-refresh")?.addEventListener("click", loadReport);

  $("#csv-requests")?.addEventListener("click", async () => {
    const days = Number($("#report-days")?.value) || 7;
    try {
      const { response, data } = await request(`/panel/report?days=${days}`);
      if (!response.ok) return setMessage($("#report-message"), "CSV indirilemedi.");
      const rows = (data.daily || []).map((row) => [row.day, row.waiter, row.bill, row.total]);
      downloadCsv(`muse-masa-cagrilari-${days}g.csv`, ["Tarih", "Garson", "Hesap", "Toplam"], rows);
      setMessage($("#report-message"), "Masa çağrıları CSV indirildi.", true);
    } catch {
      setMessage($("#report-message"), "Sunucuya ulaşılamadı.");
    }
  });

  $("#csv-stats")?.addEventListener("click", async () => {
    const days = Number($("#report-days")?.value) || 7;
    try {
      const { response, data } = await request(`/panel/stats?days=${days}`);
      if (!response.ok) return setMessage($("#report-message"), "CSV indirilemedi.");
      const rows = (data.rows || []).map((row) => [row.day, row.masa, row.count]);
      downloadCsv(`muse-masa-taramalari-${days}g.csv`, ["Tarih", "Masa", "Tarama"], rows);
      setMessage($("#report-message"), "Masa taramaları CSV indirildi.", true);
    } catch {
      setMessage($("#report-message"), "Sunucuya ulaşılamadı.");
    }
  });

  $("#csv-events")?.addEventListener("click", async () => {
    const days = Number($("#report-days")?.value) || 7;
    try {
      const { response, data } = await request(`/panel/events?days=${days}`);
      if (!response.ok) return setMessage($("#report-message"), "CSV indirilemedi.");
      const rows = (data.rows || []).map((row) => [row.day, row.event, eventLabel(row.event), row.masa, row.count]);
      downloadCsv(`muse-etkilesimler-${days}g.csv`, ["Tarih", "Olay", "Ad", "Masa", "Sayi"], rows);
      setMessage($("#report-message"), "Etkileşimler CSV indirildi.", true);
    } catch {
      setMessage($("#report-message"), "Sunucuya ulaşılamadı.");
    }
  });

  /* ---------------- Vardiya kontrol listesi (yalnızca bu cihazda) ---------------- */
  const CHECKLIST_GROUPS = [
    {
      id: "open",
      title: "Açılış",
      items: [
        ["open_machine", "Kahve makinesi ısındı ve kalibrasyon tamam"],
        ["open_showcase", "Vitrin ve taze ürünler yerleştirildi"],
        ["open_pos", "Kasa, POS ve damga tableti hazır"],
        ["open_clean", "Masalar, bar ve lavabo temiz"],
        ["open_lights", "Işıklar ve müzik açık"],
        ["open_door", "Kapı ve dış oturma alanı düzenlendi"]
      ]
    },
    {
      id: "close",
      title: "Kapanış",
      items: [
        ["close_machine", "Kahve makinesi temizlendi ve kapatıldı"],
        ["close_showcase", "Vitrin toplandı, soğutma kontrol edildi"],
        ["close_pos", "Kasa gün sonu alındı"],
        ["close_clean", "Bar, zemin ve lavabo temizlendi"],
        ["close_lights", "Işıklar ve müzik kapatıldı"],
        ["close_door", "Kapı ve kilitler kontrol edildi"]
      ]
    }
  ];

  const todayIstanbul = () => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };

  const readChecklist = () => {
    const today = todayIstanbul();
    try {
      const parsed = JSON.parse(localStorage.getItem(CHECKLIST_KEY) || "{}");
      if (parsed.date === today && parsed.checked && typeof parsed.checked === "object") {
        return parsed;
      }
    } catch {
      /* sıfırdan başla */
    }
    return { date: today, checked: {} };
  };

  const writeChecklist = (record) => {
    try {
      localStorage.setItem(CHECKLIST_KEY, JSON.stringify(record));
    } catch {
      /* yoksay */
    }
  };

  function renderChecklist() {
    const grid = $("#checklist-grid");
    if (!grid) return;
    const record = readChecklist();
    const total = CHECKLIST_GROUPS.reduce((sum, group) => sum + group.items.length, 0);
    const done = Object.values(record.checked).filter(Boolean).length;
    const summary = $("#checklist-summary");
    if (summary) {
      summary.textContent = `Bugün (${record.date}): ${done} / ${total} tamamlandı. İşaretlemeler yalnızca bu cihazda kalır, sunucuya gönderilmez.`;
    }

    grid.innerHTML = CHECKLIST_GROUPS.map(
      (group) => `<div class="panel-checklist__group">
        <h3>${escapeHtml(group.title)}</h3>
        <ul>
          ${group.items
            .map(
              ([id, label]) => `<li>
                <label class="panel-checklist__item">
                  <input type="checkbox" data-check-id="${escapeHtml(id)}"${record.checked[id] ? " checked" : ""}>
                  <span>${escapeHtml(label)}</span>
                </label>
              </li>`
            )
            .join("")}
        </ul>
      </div>`
    ).join("");
  }

  $("#checklist-grid")?.addEventListener("change", (event) => {
    const input = event.target.closest("[data-check-id]");
    if (!input) return;
    const record = readChecklist();
    record.checked[input.dataset.checkId] = input.checked;
    writeChecklist(record);
    renderChecklist();
  });

  $("#checklist-reset")?.addEventListener("click", () => {
    writeChecklist({ date: todayIstanbul(), checked: {} });
    renderChecklist();
  });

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
    loadCalls();
  });

  if (!worker) {
    setMessage(loginMessage, "Worker adresi yapılandırılmadı. assets/js/config.js içindeki workerUrl değerini girin.");
  }

  state.tickTimer = window.setInterval(tick, 1000);
  restoreSession();
})();
