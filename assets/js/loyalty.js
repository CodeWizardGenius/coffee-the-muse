/* =========================================================
   Coffee The Muse — sunucusuz sadakat kartı (loyalty.html)

   9 damga = 10. kahve ikram. Damga, her gün değişen 6 haneli
   kodla eklenir: SHA-256("YYYY-AA-GG|" + loyaltySalt) → 6 hane.
   Tarih Europe/Istanbul saatine göre hesaplanır.

   UYARI: Kart localStorage'da tutulur ve tuz (salt) config.js'te
   herkese açıktır. Teknik bilgisi olan biri kodu hesaplayabilir
   veya damgaları elle değiştirebilir. Ayrıntı ve sunucuya taşıma
   önerisi README.md'de ("Sunucusuz kart") yer alır.
   ========================================================= */
(() => {
  "use strict";

  const STORAGE_KEY = "muse-local-loyalty-v1";
  const LOCK_KEY = "muse-local-loyalty-lock";
  const STAMPS_FOR_REWARD = 9;
  const MAX_ATTEMPTS = 5;
  const LOCK_MINUTES = 10;
  const HISTORY_LIMIT = 40;

  const config = window.MUSE_CONFIG || {};
  const salt = String(config.loyaltySalt || "").trim();
  const $ = (selector) => document.querySelector(selector);

  const form = $("#stamp-form");
  const input = $("#stamp-code");
  const submit = $("#stamp-submit");
  const label = $("#stamp-label");
  const hint = $("#stamp-hint");
  const status = $("#loyalty-status");

  const setStatus = (text, tone = "") => {
    if (!status) return;
    status.textContent = text || "";
    status.classList.toggle("is-error", tone === "error");
    status.classList.toggle("is-success", tone === "success");
  };

  /* ---------- Tarih ve günlük kod ---------- */
  // en-CA biçimi YYYY-MM-DD verir; saat dilimi kafeninki.
  const todayKey = () =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());

  const dailyCode = async (dateKey) => {
    const bytes = new TextEncoder().encode(`${dateKey}|${salt}`);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const value = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
    return String(value % 1000000).padStart(6, "0");
  };

  /* ---------- Depolama ---------- */
  const emptyCard = () => ({ stamps: 0, lastStampDate: "", history: [] });

  const readCard = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!raw || typeof raw !== "object") return emptyCard();
      return {
        stamps: Math.max(0, Math.min(STAMPS_FOR_REWARD, Number.parseInt(raw.stamps, 10) || 0)),
        lastStampDate: typeof raw.lastStampDate === "string" ? raw.lastStampDate : "",
        history: Array.isArray(raw.history) ? raw.history.filter((entry) => entry && Number(entry.ts)) : []
      };
    } catch (error) {
      return emptyCard();
    }
  };

  const writeCard = (card) => {
    card.history = card.history.slice(-HISTORY_LIMIT);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(card));
  };

  const readLock = () => {
    try {
      const lock = JSON.parse(localStorage.getItem(LOCK_KEY) || "null");
      return lock && typeof lock === "object" ? lock : { attempts: 0, until: 0 };
    } catch (error) {
      return { attempts: 0, until: 0 };
    }
  };

  const writeLock = (lock) => localStorage.setItem(LOCK_KEY, JSON.stringify(lock));

  /* ---------- Çizim ---------- */
  const GIFT_ICON =
    '<svg class="stamp__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10h16v9H4zM3 7h18v3H3zM12 7v12M12 7c-2.2 0-3.6-1.1-3.6-2.5S9.3 2 10.5 2c1 0 1.5.8 1.5 2.5C12 2.8 12.5 2 13.5 2c1.2 0 2.1.9 2.1 2.5S14.2 7 12 7Z"/></svg>';

  const render = (card) => {
    const ready = card.stamps >= STAMPS_FOR_REWARD;
    const stampedToday = card.lastStampDate === todayKey();

    const grid = $("#stamp-grid");
    if (grid) {
      grid.innerHTML = Array.from({ length: STAMPS_FOR_REWARD + 1 }, (_, index) => {
        if (index < STAMPS_FOR_REWARD) {
          const filled = index < card.stamps;
          return `<span class="stamp${filled ? " is-filled" : ""}">${filled ? "" : index + 1}</span>`;
        }
        return `<span class="stamp stamp--reward${ready ? " is-ready" : ""}">${GIFT_ICON}</span>`;
      }).join("");
    }

    const count = $("#stamp-count");
    if (count) count.textContent = `${card.stamps} / ${STAMPS_FOR_REWARD} damga`;

    const banner = $("#reward-banner");
    if (banner) banner.hidden = !ready;

    if (form) {
      form.classList.toggle("loyalty-form--reward", ready);
      if (label) label.textContent = ready ? "İkram onayı (personel)" : "Günün kodu";
      if (hint) {
        hint.textContent = ready
          ? "Personelimiz ikramı verirken günün kodunu buraya girer; kart sıfırlanır."
          : stampedToday
            ? "Bugünün damgası eklendi. Yarın yeni kodla bir damga daha alabilirsiniz."
            : "Kahvenizi aldıktan sonra kasadaki personelden günün 6 haneli kodunu isteyin.";
      }
      if (submit) submit.textContent = ready ? "İkramı onayla" : "Damga ekle";
      const disabled = !ready && stampedToday;
      if (input) input.disabled = disabled;
      if (submit) submit.disabled = disabled;
    }

    const list = $("#history-list");
    if (list) {
      if (!card.history.length) {
        list.innerHTML = '<li class="card-history__empty">Henüz damga yok.</li>';
      } else {
        const formatter = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
        list.innerHTML = card.history
          .slice()
          .sort((a, b) => Number(b.ts) - Number(a.ts))
          .map((entry) => {
            const text = entry.type === "redeem" ? "İkram kullanıldı" : "Kahve damgası";
            return `<li><strong>${text}</strong><span>${formatter.format(new Date(Number(entry.ts)))}</span></li>`;
          })
          .join("");
      }
    }
  };

  /* ---------- Gönderim ---------- */
  const handleSubmit = async (event) => {
    event.preventDefault();
    const card = readCard();
    const today = todayKey();
    const ready = card.stamps >= STAMPS_FOR_REWARD;

    const lock = readLock();
    if (lock.until > Date.now()) {
      const minutes = Math.ceil((lock.until - Date.now()) / 60000);
      setStatus(`Çok fazla hatalı deneme. ${minutes} dakika sonra tekrar deneyin.`, "error");
      return;
    }

    const value = (input?.value || "").replace(/\D/g, "");
    if (value.length !== 6) {
      setStatus("Kod 6 haneli olmalı.", "error");
      input?.focus();
      return;
    }

    if (!ready && card.lastStampDate === today) {
      setStatus("Bugünün damgası zaten eklendi.", "error");
      return;
    }

    const expected = await dailyCode(today);
    if (value !== expected) {
      const attempts = (lock.attempts || 0) + 1;
      writeLock(attempts >= MAX_ATTEMPTS ? { attempts: 0, until: Date.now() + LOCK_MINUTES * 60000 } : { attempts, until: 0 });
      setStatus(
        attempts >= MAX_ATTEMPTS
          ? `Çok fazla hatalı deneme. ${LOCK_MINUTES} dakika sonra tekrar deneyin.`
          : "Kod hatalı. Lütfen personelden günün kodunu kontrol edin.",
        "error"
      );
      input?.select();
      return;
    }

    writeLock({ attempts: 0, until: 0 });
    const now = Date.now();

    if (ready) {
      card.stamps = 0;
      card.history.push({ type: "redeem", ts: now });
      writeCard(card);
      setStatus("İkram onaylandı. Afiyet olsun! Kartınız yeniden başladı.", "success");
    } else {
      card.stamps += 1;
      card.lastStampDate = today;
      card.history.push({ type: "stamp", ts: now });
      writeCard(card);
      setStatus(
        card.stamps >= STAMPS_FOR_REWARD
          ? "Dokuzuncu damga! Bir sonraki kahveniz bizden."
          : `Damga eklendi. ${STAMPS_FOR_REWARD - card.stamps} damga sonra kahve bizden.`,
        "success"
      );
    }

    if (input) input.value = "";
    render(card);
  };

  /* ---------- Başlat ---------- */
  const start = () => {
    const card = readCard();
    render(card);

    // Kart kullanılamıyor olsa bile form sayfayı yeniden yüklemesin.
    form?.addEventListener("submit", (event) => event.preventDefault());

    let unavailable = "";
    if (!salt) unavailable = "Kart henüz yapılandırılmadı (config.js → loyaltySalt).";
    else if (!window.crypto?.subtle) unavailable = "Bu tarayıcı güvenli bağlantı gerektiriyor; sayfayı https ile açın.";
    else {
      try {
        localStorage.setItem(`${STORAGE_KEY}-probe`, "1");
        localStorage.removeItem(`${STORAGE_KEY}-probe`);
      } catch (error) {
        unavailable = "Tarayıcınız bu sayfada veri saklamaya izin vermiyor (gizli sekme olabilir).";
      }
    }

    if (unavailable) {
      setStatus(unavailable, "error");
      if (input) input.disabled = true;
      if (submit) submit.disabled = true;
      return;
    }

    form?.addEventListener("submit", handleSubmit);
  };

  start();
})();
