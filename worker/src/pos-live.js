/* =========================================================
   Coffee The Muse — Kasanın canlı bağlantısı
   - Açık kasa ekranları WebSocket ile bağlı kalır; değişen adisyon hepsine anında gider, kimse sürekli sormaz
   - Bağlantılar PosDO uyurken de açık kalır (hibernation); "ping" kasayı uyandırmadan yanıtlanır
   - Giriş denetimi admin.js'te yapılır: /admin/pos/live yalnızca 1 dakikalık bilet kabul eder
   ========================================================= */
export class PosLive {
  constructor(ctx) {
    this.ctx = ctx;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  accept(request, rev) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [request.headers.get("x-uid")]);
    server.serializeAttachment({ until: Number(request.headers.get("x-until")) }); // oturumun bittiği an (saniye)
    server.send(JSON.stringify({ t: "hello", rev }));
    return new Response(null, { status: 101, webSocket: client });
  }

  send(message) {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return;
    const text = JSON.stringify(message);
    for (const ws of sockets) {
      try {
        if (ws.deserializeAttachment().until * 1000 < Date.now()) this.end(ws);
        else ws.send(text);
      } catch { /* kapanmakta olan bağlantı: ekran yeniden bağlanınca durumu baştan okur */ }
    }
  }

  /** Hesabı kapatılan ya da yetkisi değişen kullanıcının ekranları */
  drop(uid) {
    for (const ws of this.ctx.getWebSockets(uid)) try { this.end(ws); } catch { /* zaten kapanıyor */ }
  }

  /** Kapanış haberi geç ulaşabiliyor; ekran "bye" gelince kendisi kapatıp oturumunu denetler. */
  end(ws) { ws.send('{"t":"bye"}'); ws.close(4001, "session_ended"); }
}
