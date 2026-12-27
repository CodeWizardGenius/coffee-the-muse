/* Sunucuyla canlı bağlantı (worker/src/pos-live.js); kasa ve mesajlar kullanır.
   load durumu baştan okur ve bağlantının 1 dakikalık biletini döndürür; bağlantı kurulamazsa en geç 10 saniyede bir yinelenir. */
import { API_URL } from "../api/client";

const BEAT_MS = 20000, PROBE_MS = 3000, RETRY_MAX_MS = 10000, KEEP_OPEN_MS = 5000;

interface Options<M> {
  path: string; load: () => Promise<string>; message: (m: M) => void; live: (on: boolean) => void; error: (e: unknown) => void;
  /** Oturum kapandı: önceki kullanıcının verisi ekranda kalmasın */ reset: () => void;
}

/** Dönen işlev bağlantıyı açık tutar; verdiği işlev bırakır. */
export function liveLine<M extends { t: string }>({ path, load, message, live, error, reset }: Options<M>) {
  let users = 0, tries = 0, retryTimer = 0, stopTimer = 0;
  let socket: WebSocket | null = null;
  let stopBeat = () => {}, probe = () => {};

  async function connect() {
    clearTimeout(retryTimer);
    if (!users) return;
    try { open(await load()); } catch (e) { error(e); retry(); }
  }
  function retry() {
    clearTimeout(retryTimer);
    if (users) retryTimer = window.setTimeout(connect, Math.min(1000 * 2 ** tries++, RETRY_MAX_MS));
  }
  function open(ticket: string) {
    if (socket || !users) return;
    const ws = socket = new WebSocket(`${API_URL.replace(/^http/, "ws")}${path}`, ["muse", ticket]);
    let answered = true;
    const end = () => { if (socket === ws) { close(); retry(); } };
    const beat = window.setInterval(() => { // kablo çekilince tarayıcı haber vermez; yanıt gelmiyorsa bağlantı ölüdür
      if (!answered) return end();
      answered = false;
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    }, BEAT_MS);
    let probing = 0;
    probe = () => { // telefon uykudayken bağlantı haber vermeden kopar: ekran açılınca bir sonraki yoklama beklenmez
      if (ws.readyState !== WebSocket.OPEN || probing) return;
      answered = false; ws.send("ping");
      probing = window.setTimeout(() => { probing = 0; if (!answered) end(); }, PROBE_MS);
    };
    ws.onclose = ws.onerror = end;
    ws.onmessage = ({ data }) => {
      answered = true;
      if (data === "pong") return;
      const m = JSON.parse(data) as M;
      if (m.t === "bye") return end(); // hesap kapatıldı ya da yetkisi değişti: yeniden bağlanırken oturum denetlenir
      if (m.t === "hello") { tries = 0; live(true); }
      message(m);
    };
    stopBeat = () => { clearInterval(beat); clearTimeout(probing); probe = () => {}; ws.onclose = ws.onerror = ws.onmessage = null; };
  }
  function close() {
    stopBeat(); clearTimeout(retryTimer);
    const ws = socket; socket = null;
    ws?.close();
    live(false);
  }

  const wake = () => { if (!users || document.hidden) return; if (socket) probe(); else { tries = 0; connect(); } };
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("muse-logout", () => { close(); reset(); });

  return () => {
    clearTimeout(stopTimer);
    if (++users === 1 && !socket) { tries = 0; connect(); }
    return () => { if (!--users) stopTimer = window.setTimeout(close, KEEP_OPEN_MS); }; // sayfa değişirken bağlantı kopmasın
  };
}
