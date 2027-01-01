import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRightLeft, ChefHat, Clock, Gift, ListChecks, Minus, Percent, Plus, Printer, ReceiptText, Search, ShoppingBag, Users, X } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { Chip, Field, Modal } from "../components/ui";
import { CategoryIcon, ProductPhoto } from "../components/ProductPhoto";
import { CardBox, type Coffee } from "../components/CardBox";
import { PinGate, useLocked } from "../components/PinGate";
import { useAuth } from "../lib/auth";
import { logCart, setCartAccount, type CartMove } from "../lib/cartLog";
import { PHONE } from "../lib/phone";
import { usePin } from "../lib/pin";
import { useTill } from "../lib/till";
import { ask, confirmLeave } from "../lib/dialog";
import { clock, DISCOUNT_REASONS, has, METHODS, parseTl, REMOVE_REASONS, shareOf, tl } from "../lib/pos";
import type { PayMethod, PosCard, PosLine, PosOrder, PosProduct, PosState, PosTable } from "../api/types";

type CartLine = { id: string; product: PosProduct; qty: number; note: string };
const READY_MS = 30 * 60000; // teslim edildi denmese de yazı bu süre sonra kalkar (worker/src/pos.js > READY_MS)
type Picked = { lineId: string; qty: number }[];
const since = (ts: number) => { const m = Math.max(0, Math.floor((Date.now() - ts) / 60000)); return m < 60 ? `${m} dk` : `${Math.floor(m / 60)} sa ${m % 60} dk`; };

export const PosPage = () => <PinGate><Till /></PinGate>;

function Till() {
  const { user } = useAuth();
  const who = usePin();
  const { state, err, refresh, apply } = useTill();
  const [place, setPlace] = useState<PosTable | "quick" | null>(null);
  const [onlyBusy, setOnlyBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []); // "12 dk" yazıları ilerlesin
  useEffect(() => setCartAccount(user!.id), [user]);
  // Kilitlenince yarım sepet yoksa masalara dönülür; sıradaki kişi başkasının masasında başlamasın
  useEffect(() => { if (!who && !(window as any).__museDirty) setPlace(null); }, [who]);
  const inside = !!place;
  useEffect(() => { // telefonun geri tuşu açık masadan masalara döner, sayfadan çıkmaz
    if (!PHONE || !inside) return;
    let popped = false;
    const mark = () => history.pushState(history.state, "");
    const hash = location.hash;
    const pop = async () => { if (await confirmLeave()) { popped = true; setPlace(null); } else mark(); };
    mark();
    window.addEventListener("popstate", pop);
    return () => { window.removeEventListener("popstate", pop); if (!popped && location.hash === hash) history.back(); };
  }, [inside]);

  if (!state) return <p className="pt-6 text-lg">{err || "Yükleniyor…"}</p>;
  if (place) {
    const table = place === "quick" ? null : place;
    return <OrderScreen key={table?.id ?? "quick"} table={table} state={state} offline={err} order={table ? state.open.find((o) => o.tableId === table.id) ?? null : null}
      onChange={apply} onRefresh={refresh} onBack={() => setPlace(null)} onGo={setPlace} />;
  }

  const areas = [...new Set(state.tables.map((t) => t.area))];
  const busy = state.open.filter((o) => o.tableId);
  return (
    <div className="space-y-6 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl">Masalar</h1>
        <button className={onlyBusy ? "btn-primary" : "btn-ghost"} aria-pressed={onlyBusy} onClick={() => setOnlyBusy(!onlyBusy)}>Dolu masalar ({busy.length})</button>
        <button className="btn-primary" onClick={() => setPlace("quick")}><ShoppingBag size={20} /> Hızlı satış</button>
      </div>
      {err && <p className="font-semibold text-red-600">{err}</p>}
      {areas.map((area) => {
        const tables = state.tables.filter((t) => t.area === area && (!onlyBusy || busy.some((o) => o.tableId === t.id)));
        return tables.length > 0 && (
          <section key={area}>
            <h2 className="mb-3 text-2xl">{area}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 max-md:grid-cols-2">
              {tables.map((t) => {
                const o = busy.find((x) => x.tableId === t.id);
                return (
                  <button key={t.id} onClick={() => setPlace(t)} className={`flex min-h-[7.5rem] flex-col justify-between rounded-2xl p-4 text-left transition ${o ? "bg-caramel text-espresso hover:brightness-110" : "border border-espresso/15 hover:bg-white/60 dark:border-cream/15 dark:hover:bg-white/10"}`}>
                    {o ? <>
                      <span className="flex flex-wrap items-center gap-x-2"><span className="mr-auto text-xl font-semibold">{t.name}</span>
                        {o.readyAt > Date.now() - READY_MS && <span className="flex items-center gap-1 text-sm font-bold"><ChefHat size={16} /> Yemek hazır</span>}</span>
                      <span><b className={`block whitespace-nowrap tabular-nums ${fit(tl(o.due), [7, "text-3xl"], [9, "text-2xl"], [99, "text-xl"])}`}>{tl(o.due)}</b><span className="flex items-center gap-1 text-sm"><Clock size={14} /> {since(o.openedAt)} <Users size={14} className="ml-2" /> {o.guests}</span></span>
                    </> : <><span className="opacity-70">{t.name}</span><span className="text-sm opacity-70">Boş</span></>}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      {onlyBusy && !busy.length && <p className="text-lg opacity-70">Dolu masa yok.</p>}
    </div>
  );
}

function OrderScreen({ table, order, state, offline, onChange, onRefresh, onBack, onGo }: {
  table: PosTable | null; order: PosOrder | null; state: PosState; offline: string;
  onChange: (o: PosOrder, rev?: number) => void; onRefresh: () => void; onBack: () => void; onGo: (t: PosTable) => void;
}) {
  const cats = [...new Set(state.products.map((p) => p.category))];
  const [cat, setCat] = useState(cats[0] ?? "");
  const [q, setQ] = useState("");
  const [cart, showCart] = useState<CartLine[]>([]);
  const cartNow = useRef(cart); // ekran yenilenmeden gelen ikinci dokunuş da güncel sepeti görsün
  const setCart = (next: CartLine[]) => { cartNow.current = next; showCart(next); };
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false); // yanıt gelmedi: sunucuya yazılmış olabilir, yalnızca aynısı yeniden gönderilir
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [modal, setModal] = useState<"pay" | "discount" | "move" | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string; from: number; qty: number } | null>(null);
  const [quickCard, setQuickCard] = useState<PosCard | null>(null); // hızlı satışta adisyon henüz yok, kart burada durur
  const [quickReward, setQuickReward] = useState("");
  const [side, setSide] = useState<"products" | "bill">(order ? "bill" : "products"); // dar ekranda ürünler ve adisyon sırayla görünür
  const [gifting, setGifting] = useState(""); // ikram edilen satır
  const giftLine = order?.lines.find((l) => l.id === gifting);
  const hidden = useLocked();
  useEffect(() => { if (hidden) { setRemoving(null); setGifting(""); } }, [hidden]); // kilitlenince nedeni başkası seçmesin
  useEffect(() => { document.querySelector("main")?.scrollTo(0, 0); }, [side]);
  const quickId = useRef(crypto.randomUUID());
  const quickMethod = useRef<PayMethod | null>(null);

  useEffect(() => {
    (window as any).__museDirty = cart.length > 0;
    return () => { (window as any).__museDirty = false; };
  }, [cart.length]);

  /** Sepet hareketi İşlem Geçmişi'ne yazılır; notlar sipariş kaydedilince ürünle birlikte yazılır. */
  const log = (type: CartMove["type"], product: PosProduct, from: number, to: number, note?: string) =>
    logCart({ type, productId: product.id, tableId: table?.id ?? null, from, to, note });
  const lockedNow = useRef(locked); lockedNow.current = locked;
  useLayoutEffect(() => { // useEffect geç kalır: sayfadan çıkılırken PinGate garsonu ondan önce unutur
    const leave = () => {
      for (const l of cartNow.current) log("cart_remove", l.product, l.qty, 0, lockedNow.current ? "Bağlantı koptu, kaydedildiği bilinmeden çıkıldı" : "Kaydetmeden çıkıldı");
      cartNow.current = [];
    };
    window.addEventListener("pagehide", leave);
    return () => { window.removeEventListener("pagehide", leave); leave(); };
  }, []);

  const run = async (fn: () => Promise<{ order: PosOrder; rev?: number }>) => {
    if (busy) return null;
    setBusy(true); setErr(""); setMsg("");
    try { const r = await fn(); onChange(r.order, r.rev); return r.order; }
    catch (e) { setErr(errorText(e)); if (e instanceof ApiError) onRefresh(); return null; }
    finally { setBusy(false); }
  };
  /** Sepeti yollayan istekler: bağlantı koparsa sepet kilitlenir, yineleme aynı kimliklerle gider. */
  const send = (op: string, body: object) => run(async () => {
    try { const r = await api.pos<{ order: PosOrder; rev?: number }>(op, body); setLocked(false); setCart([]); return r; }
    catch (e) { setLocked(!(e instanceof ApiError)); throw e; }
  });

  const freeLine = table ? undefined : cart.find((l) => l.id === quickReward);
  const cartReward = freeLine?.product.price ?? 0;
  const cartTotal = cart.reduce((s, l) => s + l.product.price * l.qty, 0) - cartReward;
  const payload = cart.map((l) => ({ id: l.id, productId: l.product.id, qty: l.qty, note: l.note }));
  const add = (product: PosProduct) => {
    if (locked || busy) return;
    setMsg("");
    const line = cartNow.current.find((l) => l.product.id === product.id && !l.note);
    if (line) return setQtyInCart(line, line.qty + 1);
    setCart([...cartNow.current, { id: crypto.randomUUID(), product, qty: 1, note: "" }]);
    log("cart_add", product, 0, 1);
  };
  const patch = (id: string, p: Partial<CartLine>) => setCart(cartNow.current.map((l) => (l.id === id ? { ...l, ...p } : l)).filter((l) => l.qty > 0));
  const setQtyInCart = (line: CartLine, qty: number) => { patch(line.id, { qty }); log(qty ? "cart_qty" : "cart_remove", line.product, line.qty, qty, line.note); };
  const save = async () => { const o = await send("add", { tableId: table!.id, lines: payload }); setSide("bill"); if (o) setMsg("Sipariş kaydedildi ✓"); return o; };
  const quick = async (method: PayMethod) => {
    quickMethod.current = method;
    const o = await send("quick", { id: quickId.current, lines: payload, method, expected: cartTotal, cardId: quickCard?.id, rewardLineId: freeLine?.id });
    if (o) { setQuickCard(null); setQuickReward(""); quickId.current = crypto.randomUUID(); setMsg(`Satış tamamlandı: ${tl(o.total)}${o.stamps ? ` · karta ${o.stamps} damga` : ""} ✓`); }
  };
  const remove = async (reason: string) => {
    const { id, qty, from } = removing!;
    const o = await run(() => api.pos("qty", { orderId: order!.id, lineId: id, qty, from, reason }));
    setRemoving(null); // olmadıysa hata adisyonun üstünde yazar
    if (o && o.status !== "open") onBack();
  };
  const gift = async (free: number, reason?: string) => {
    await run(() => api.pos("gift", { orderId: order!.id, lineId: giftLine!.id, free, from: giftLine!.free, reason }));
    setGifting("");
  };
  const back = async () => { if (await confirmLeave()) onBack(); };

  const bar = document.getElementById("bottom-bar"); // Layout.tsx
  const products = state.products.filter((p) => (q.trim() ? has(p.name, q) : p.category === cat));
  const step = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-espresso/20 disabled:opacity-40 dark:border-cream/25";

  return (
    <div className="grid gap-4 pt-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className={`space-y-4 ${side === "bill" ? "max-lg:hidden" : ""}`}>
        {(err || offline) && <p role="alert" className="font-semibold text-red-600 lg:hidden">{err || offline}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-ghost" onClick={back}><ArrowLeft size={20} /> Masalar</button>
          <div className="relative min-w-[12rem] flex-1"><Search className="absolute left-3 top-3.5 opacity-50" size={20} />
            <input className="field pl-10" placeholder="Ürün ara…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        {!q.trim() && <div className="flex gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:pb-1 md:flex-wrap">
          {cats.map((c) => <button key={c} aria-pressed={c === cat} onClick={() => setCat(c)} className={`flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-[0.95rem] font-semibold ${c === cat ? "bg-caramel text-espresso" : "border border-espresso/20 hover:bg-espresso/5 dark:border-cream/25 dark:hover:bg-cream/10"}`}><CategoryIcon category={c} size={20} />{c}</button>)}
        </div>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
          {products.map((p) => { const inCart = cart.reduce((n, l) => (l.product.id === p.id ? n + l.qty : n), 0); return (
            <button key={p.id} disabled={!p.available || locked || busy} onClick={() => add(p)}
              className={`relative flex items-center gap-3 rounded-2xl border p-2 text-left transition hover:bg-white disabled:opacity-45 dark:hover:bg-white/10 ${inCart ? "border-caramel bg-caramel/15" : "border-espresso/15 bg-white/60 dark:border-cream/15 dark:bg-white/5"}`}>
              <ProductPhoto product={p} className="h-16 w-16 shrink-0 rounded-xl md:h-20 md:w-20" />
              <span className="min-w-0 flex-1"><span className="line-clamp-2 font-semibold leading-snug">{p.name}</span>
                <span className="mt-1 block">{p.available ? tl(p.price) : <b className="text-red-600 dark:text-red-400">Tükendi</b>}</span></span>
              {inCart > 0 && <span className="absolute -right-2 -top-2 flex h-8 min-w-[2rem] items-center justify-center rounded-full bg-caramel px-2 font-bold text-espresso">{inCart}</span>}
            </button>
          ); })}
          {!products.length && <p className="opacity-70">Ürün bulunamadı.</p>}
        </div>
      </div>

      <aside className={`card h-fit space-y-4 max-md:p-4 lg:sticky lg:top-4 ${side === "products" ? "max-lg:hidden" : ""}`}>
        <button className="btn-ghost w-full lg:hidden" onClick={back}><ArrowLeft size={20} /> Masalar</button>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-xl">{table?.name ?? "Hızlı satış"}</h1>
          {order && <>
            <button className={step} disabled={busy || order.guests <= 1} onClick={() => run(() => api.pos("note", { orderId: order.id, guests: order.guests - 1 }))} aria-label="Kişi azalt"><Minus size={18} /></button>
            <span className="flex items-center gap-1"><Users size={18} /> {order.guests}</span>
            <button className={step} disabled={busy} onClick={() => run(() => api.pos("note", { orderId: order.id, guests: order.guests + 1 }))} aria-label="Kişi ekle"><Plus size={18} /></button>
          </>}
        </div>
        {(err || offline) && <p role="alert" className="font-semibold text-red-600">{err || offline}</p>}
        {msg && <p role="status" className="font-semibold text-green-700 dark:text-green-300">{msg}</p>}
        {table ? order && <CardBox cardId={order.cardId} earning={order.stamps} rewardLineId={order.rewardLineId} disabled={busy}
            coffees={order.lines.filter((l) => l.stamp).map((l): Coffee => ({ id: l.id, name: l.name, price: l.price }))}
            onCard={(card) => run(() => api.pos("card", { orderId: order.id, cardId: card?.id ?? null }))}
            onReward={(lineId) => run(() => api.pos("reward", { orderId: order.id, lineId }))} />
          : <CardBox cardId={quickCard?.id ?? ""} known={quickCard} earning={quickCard ? cart.reduce((n, l) => n + (l.product.stamp ? l.qty : 0), 0) - (freeLine ? 1 : 0) : 0} rewardLineId={freeLine?.id ?? ""} disabled={busy || locked}
            coffees={cart.filter((l) => l.product.stamp).map((l): Coffee => ({ id: l.id, name: l.product.name, price: l.product.price }))}
            onCard={(card) => { setQuickCard(card); setQuickReward(""); }} onReward={(lineId) => setQuickReward(lineId ?? "")} />}

        <div className="space-y-3 lg:max-h-[45vh] lg:overflow-auto">
          {order?.lines.map((l) => (
            <div key={l.id} className="flex items-center gap-2">
              <button className={step} disabled={busy} onClick={() => setRemoving({ id: l.id, name: l.name, from: l.qty, qty: l.qty - 1 })} aria-label={`${l.name} azalt`}>{l.qty > 1 ? <Minus size={18} /> : <X size={18} />}</button>
              <div className="min-w-0 flex-1"><b>{l.qty}×</b> {l.name}{l.note && <div className="text-sm text-caramel">{l.note}</div>}{l.free > 0 && <div className="text-sm font-semibold">{l.free < l.qty ? `${l.free} adedi ikram` : "İkram"} · {l.freeReason}</div>}<div className="text-xs opacity-60">{clock(l.createdAt)} · {l.createdBy}</div></div>
              <span className={l.free === l.qty ? "line-through opacity-60" : ""}>{tl(l.price * l.qty)}</span>
              <button className={`${step} ${l.free ? "!border-caramel bg-caramel/25" : ""}`} disabled={busy || giftable(order, l) < 1} onClick={() => setGifting(l.id)} aria-label={`${l.name} ikram et`} title="İkram et"><Gift size={18} /></button>
            </div>
          ))}
          {cart.length > 0 && <div className="space-y-3 rounded-xl border-2 border-dashed border-caramel p-3">
            {table && <div className="text-sm font-semibold">Kaydedilmedi</div>}
            {cart.map((l) => (
              <div key={l.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  <button className={step} disabled={locked || busy} onClick={() => setQtyInCart(l, l.qty - 1)} aria-label={`${l.product.name} azalt`}><Minus size={18} /></button>
                  <button className={step} disabled={locked || busy} onClick={() => setQtyInCart(l, l.qty + 1)} aria-label={`${l.product.name} artır`}><Plus size={18} /></button>
                  <span className="min-w-0 flex-1"><b>{l.qty}×</b> {l.product.name}</span><span>{tl(l.product.price * l.qty)}</span>
                </div>
                <input className="field !min-h-0 !py-2 lg:text-sm" maxLength={120} disabled={locked || busy} placeholder="Not (şekersiz, az buzlu…)" value={l.note} onChange={(e) => patch(l.id, { note: e.target.value })} />
              </div>
            ))}
          </div>}
          {!order && !cart.length && <p className="opacity-70">Eklemek için ürüne dokunun.</p>}
        </div>

        <div className="space-y-1 border-t border-espresso/15 pt-3 dark:border-cream/15">
          {order && order.reward > 0 && <Row label="Muse Kart ikramı" value={`−${tl(order.reward)}`} />}
          {cartReward > 0 && <Row label="Muse Kart ikramı" value={`−${tl(cartReward)}`} />}
          {order && order.gift > 0 && <Row label="Ürün ikramı" value={`−${tl(order.gift)}`} />}
          {order && order.discount > 0 && <Row label={`İndirim${order.discountKind === "pct" ? ` (%${order.discountValue})` : ""}${order.discountReason ? ` · ${order.discountReason}` : ""}`} value={`−${tl(order.discount)}`} />}
          {order && order.paid > 0 && <Row label="Ödenen" value={tl(order.paid)} />}
          {order && cart.length > 0 && <Row label="Kaydedilmeyen" value={tl(cartTotal)} />}
          <Due label={order ? "Kalan" : "Toplam"} value={order ? order.due : cartTotal} />
        </div>

        {locked && <div className="space-y-2"><p>Bağlantı koptu, işlemin kaydedilip kaydedilmediği bilinmiyor. Yeniden göndermek güvenlidir, iki kez yazılmaz.</p>
          <button className="btn-primary w-full" disabled={busy} onClick={() => (table ? save() : quick(quickMethod.current!))}>Yeniden gönder</button></div>}
        {!locked && cart.length > 0 && (table
          ? <button className="btn-primary w-full text-lg" disabled={busy} onClick={save}>Siparişi kaydet</button>
          : cartTotal === 0 ? <button className="btn-primary w-full" disabled={busy} onClick={() => quick("other")}>Ücretsiz tamamla</button>
          : <div className="grid grid-cols-3 gap-2">{(Object.keys(METHODS) as PayMethod[]).map((m) => <button key={m} className={m === "other" ? "btn-ghost !px-2" : "btn-primary !px-2"} disabled={busy} onClick={() => quick(m)}>{METHODS[m]}</button>)}</div>)}
        {order && !cart.length && <>
          {order.total > 0 ? <button className="btn-primary w-full text-lg" disabled={busy} onClick={() => setModal("pay")}>Ödeme al</button>
            : <button className="btn-primary w-full" disabled={busy} onClick={async () => { if (await run(() => api.pos("discount", { orderId: order.id, kind: "pct", value: 100 }))) onBack(); }}>Ücretsiz kapat</button>}
          <div className={`grid gap-2 ${PHONE ? "grid-cols-2" : "grid-cols-3"}`}>
            <button className="btn-ghost !px-2 text-sm" onClick={() => setModal("move")}><ArrowRightLeft size={18} /> Taşı</button>
            <button className="btn-ghost !px-2 text-sm" onClick={() => setModal("discount")}><Percent size={18} /> İndirim</button>
            {!PHONE && <button className="btn-ghost !px-2 text-sm" onClick={() => window.print()}><Printer size={18} /> Yazdır</button>}
          </div>
        </>}
      </aside>

      {!hidden && bar && createPortal(<div className="flex gap-2 border-t border-espresso/15 px-4 py-2 dark:border-cream/15 lg:hidden">
        {side === "bill" ? <button className="btn-ghost flex-1" onClick={() => setSide("products")}><Plus size={20} /> Ürün ekle</button> : <>
          <button className={`min-w-0 flex-1 !px-3 ${table && cart.length ? "btn-ghost" : "btn-primary"}`} onClick={() => setSide("bill")} aria-label={`Adisyonu aç: ${table?.name ?? "Hızlı satış"}`}><ReceiptText size={20} className="shrink-0" /> <span className="truncate">{table?.name ?? "Hızlı satış"}</span> {tl((order?.due ?? 0) + cartTotal)}</button>
          {table && cart.length > 0 && !locked && <button className="btn-primary shrink-0 !px-4" disabled={busy} onClick={save}>Kaydet ({cart.reduce((n, l) => n + l.qty, 0)})</button>}
        </>}
      </div>, bar)}
      {order && createPortal(<Receipt order={order} />, document.body)}
      {order && modal === "pay" && <PayModal order={order} busy={busy} err={err} onClose={() => setModal(null)} onPay={async (id, method, amount, items) => {
        const o = await run(() => api.pos("pay", { orderId: order.id, id, method, amount, items }));
        if (o && o.status !== "open") onBack();
        return !!o;
      }} />}
      {order && modal === "discount" && <DiscountModal order={order} busy={busy} err={err} onClose={() => setModal(null)} onSave={async (kind, value, reason) => {
        const o = await run(() => api.pos("discount", { orderId: order.id, kind, value, reason }));
        if (o) { setModal(null); if (o.status !== "open") onBack(); }
      }} />}
      {removing && <RemoveModal {...removing} busy={busy} onClose={() => setRemoving(null)} onSave={remove} />}
      {order && giftLine && <GiftModal key={`${giftLine.id}${giftLine.free}${giftLine.qty}`} line={giftLine} max={giftable(order, giftLine)} busy={busy} onClose={() => setGifting("")} onSave={gift} />}
      {order && modal === "move" && <Modal title={`${order.tableName} nereye taşınsın?`} onClose={() => setModal(null)}>
        <p className="mb-4">Dolu bir masa seçerseniz iki adisyon birleşir.</p>
        {err && <p className="mb-4 text-red-600">{err}</p>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
          {state.tables.filter((t) => t.id !== order.tableId).map((t) => {
            const target = state.open.find((o) => o.tableId === t.id);
            return <button key={t.id} disabled={busy} className={target ? "btn-primary" : "btn-ghost"} onClick={async () => {
              if (target && !(await ask(`${order.tableName} (${tl(order.due)}) ile ${t.name} (${tl(target.due)}) birleştirilsin mi?\n\nBu işlem geri alınamaz.`, "Birleştir"))) return;
              if (await run(() => api.pos("move", { orderId: order.id, tableId: t.id }))) onGo(t);
            }}>{t.name}{target ? " · dolu" : ""}</button>;
          })}
        </div>
      </Modal>}
    </div>
  );
}

/** Muse Kart'la ücretsiz olan kahve ayrıca ikram edilemez */
const giftable = (order: PosOrder, line: PosLine) => line.qty - (order.rewardLineId === line.id ? 1 : 0);

/** Uzun tutar ortadan bölünmesin: harf sayısına göre yazı küçülür */
const fit = (text: string, ...sizes: [max: number, size: string][]) => sizes.find(([max]) => text.length <= max)![1];
/** Adisyonun en büyük yazısı; sığmazsa bütün olarak alt satıra geçer */
const Due = ({ label, value }: { label: string; value: number }) => <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold"><span>{label}</span><span className={`ml-auto whitespace-nowrap leading-tight tabular-nums ${fit(tl(value), [10, "text-5xl"], [99, "text-4xl"])}`}>{tl(value)}</span></div>;
const Row = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between"><span className="opacity-70">{label}</span><span>{value}</span></div>;

const PICK = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-espresso/20 disabled:opacity-40 dark:border-cream/25";
const plainTl = (kurus: number) => (kurus / 100).toFixed(kurus % 100 ? 2 : 0).replace(".", ",");
function PayModal({ order, busy, err, onClose, onPay }: { order: PosOrder; busy: boolean; err: string; onClose: () => void; onPay: (id: string, m: PayMethod, amount: number, items?: Picked) => Promise<boolean> }) {
  const [amount, setAmount] = useState("");
  const [given, setGiven] = useState("");
  const [split, setSplit] = useState(2);
  const [choosing, setChoosing] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({}); // satır → seçilen adet
  const id = useRef(crypto.randomUUID()); // başarılı olana dek aynı kalır: yinelenen ödeme iki kez yazılmaz
  const lines = order.lines.filter((l) => l.left > 0);
  const picked: Picked = lines.map((l) => ({ lineId: l.id, qty: Math.min(counts[l.id] ?? 0, l.left) })).filter((i) => i.qty > 0);
  const pick = (l: PosLine, qty: number) => { setAmount(""); setCounts({ ...counts, [l.id]: Math.max(0, Math.min(qty, l.left)) }); };
  const type = (text: string) => { setCounts({}); setAmount(text); };
  const value = picked.length ? shareOf(order, picked) : amount.trim() ? parseTl(amount) : order.due;
  const cash = parseTl(given);
  const valid = value !== null && value > 0 && value <= order.due;
  const pay = async (m: PayMethod) => { if (valid && (await onPay(id.current, m, value!, picked.length ? picked : undefined))) { id.current = crypto.randomUUID(); type(""); setGiven(""); } };
  return <Modal title={`${order.tableName} · Ödeme`} onClose={onClose}><div className="space-y-4">
    <Due label="Kalan" value={order.due} />
    {order.payments.map((p) => <Row key={p.id} label={`${METHODS[p.method]} · ${clock(p.ts)}`} value={tl(p.amount)} />)}
    {lines.length > 0 && <button className="btn-ghost w-full" aria-expanded={choosing} onClick={() => { setChoosing(!choosing); setCounts({}); }}><ListChecks size={20} /> {choosing ? "Ürün seçmeyi bırak" : "Ürün seçerek öde"}</button>}
    {choosing && <div className="max-h-[40vh] divide-y divide-espresso/10 overflow-auto rounded-xl border border-espresso/20 px-3 dark:divide-cream/10 dark:border-cream/25">{lines.map((l) => { const n = Math.min(counts[l.id] ?? 0, l.left); return (
      <div key={l.id} className="flex items-center gap-2 py-2">
        <button className="min-h-[44px] min-w-0 flex-1 text-left" onClick={() => pick(l, n + 1)}><b>{l.name}</b><span className="block text-sm opacity-70">{l.left} adet · tanesi {tl(l.price)}{l.note && ` · ${l.note}`}</span></button>
        <button className={PICK} disabled={!n} onClick={() => pick(l, n - 1)} aria-label={`${l.name} azalt`}><Minus size={18} /></button>
        <span className="w-6 text-center text-xl font-semibold tabular-nums" aria-live="polite">{n}</span>
        <button className={PICK} disabled={n >= l.left} onClick={() => pick(l, n + 1)} aria-label={`${l.name} seç`}><Plus size={18} /></button>
      </div>); })}</div>}
    {picked.length > 0 && <p className="text-xl font-semibold">Seçilen {picked.reduce((n, i) => n + i.qty, 0)} ürün: {tl(value!)}{order.discount > 0 && <span className="block text-sm font-normal opacity-70">Adisyondaki indirim paylaştırıldı.</span>}</p>}
    <div className="grid grid-cols-2 gap-3">
      <Field label="Alınacak tutar (boşsa tamamı)"><input className="field" inputMode="decimal" value={picked.length ? plainTl(value!) : amount} placeholder={plainTl(order.due)} onChange={(e) => type(e.target.value)} /></Field>
      <Field label="Müşterinin verdiği nakit"><input className="field" inputMode="decimal" value={given} onChange={(e) => setGiven(e.target.value)} /></Field>
    </div>
    <div className="flex flex-wrap items-center gap-2"><span>Kişiye böl:</span>
      <input className="field !w-20" type="number" min={2} max={50} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="Kişi sayısı" />
      <button className="btn-ghost" disabled={!(split >= 2)} onClick={() => type((Math.ceil(order.due / split) / 100).toFixed(2).replace(".", ","))}>Bir kişinin payını yaz</button></div>
    {valid && cash !== null && cash >= value! && <p className="text-xl font-semibold">Para üstü: {tl(cash - value!)}</p>}
    {valid && cash !== null && cash < value! && <p className="font-semibold text-red-600">Verilen nakit {tl(value! - cash)} eksik.</p>}
    {!valid && <p className="text-red-600">Tutar 0'dan büyük olmalı ve kalanı geçmemeli.</p>}
    {err && <p role="alert" className="text-red-600">{err}</p>}
    <div className="grid gap-3 md:grid-cols-3">{(Object.keys(METHODS) as PayMethod[]).map((m) => <button key={m} className={m === "other" ? "btn-ghost" : "btn-primary"} disabled={busy || !valid} onClick={() => pay(m)}>{METHODS[m]}{valid && ` ${tl(value!)}`}</button>)}</div>
    <p className="text-sm opacity-70">Kart çekimi POS cihazından yapılır; burada yalnızca kaydı tutulur.</p>
  </div></Modal>;
}

/** Hazır nedenler tek dokunuşla seçilir; "Diğer" kısa bir yazı ister. typed: elle yazılıyor */
function Reasons({ list, start = "", disabled, onChange }: { list: string[]; start?: string; disabled?: boolean; onChange: (reason: string, typed: boolean) => void }) {
  const [reason, setReason] = useState(start);
  const [typed, setTyped] = useState(!!start && !list.includes(start));
  const pick = (r: string, t: boolean) => { if (disabled) return; setReason(r); setTyped(t); onChange(r.trim(), t); };
  return <fieldset disabled={disabled}><legend className="label">Neden?</legend>
    <div className="flex flex-wrap gap-2">{list.map((r) => <Chip key={r} on={!typed && reason === r} onClick={() => pick(r, false)}>{r}</Chip>)}<Chip on={typed} onClick={() => pick("", true)}>Diğer</Chip></div>
    {typed && <input className="field mt-3" autoFocus maxLength={60} placeholder="Kısaca yazın" aria-label="Neden" value={reason} onChange={(e) => pick(e.target.value, true)} />}
  </fieldset>;
}

/** Kaydedilmiş ürün silinirken: hazır nedene dokunmak onaylamaktır. */
function RemoveModal({ name, from, qty, busy, onClose, onSave }: { name: string; from: number; qty: number; busy: boolean; onClose: () => void; onSave: (reason: string) => void }) {
  const [own, setOwn] = useState<string | null>(null);
  const yes = qty ? "Azalt" : "Sil";
  return <Modal title={qty ? `${name}: ${from} yerine ${qty} adet` : `${name} silinsin mi?`} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (own) onSave(own); }}>
    <p>Nedeni seçince ürün {qty ? "azaltılır" : "silinir"}.</p>
    <Reasons list={REMOVE_REASONS} disabled={busy} onChange={(reason, typed) => { if (typed) setOwn(reason); else onSave(reason); }} />
    <div className="flex flex-wrap gap-3">{own !== null && <button className="btn-primary" disabled={busy || !own}>{yes}</button>}<button type="button" className="btn-ghost" onClick={onClose}>Vazgeç</button></div>
  </form></Modal>;
}

/** Adisyondaki tek ürünün ikramı; adet seçilebilir, hazır nedene dokunmak onaylamaktır. */
function GiftModal({ line, max, busy, onClose, onSave }: { line: PosLine; max: number; busy: boolean; onClose: () => void; onSave: (free: number, reason?: string) => void }) {
  const [n, setN] = useState(line.free || 1);
  const [own, setOwn] = useState<string | null>(null);
  return <Modal title={`${line.name} · İkram`} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (own) onSave(n, own); }}>
    {max > 1 && <div className="flex items-center gap-3"><span className="mr-auto">{line.qty} adetten kaçı ikram?</span>
      <button type="button" className={PICK} disabled={n <= 1} onClick={() => setN(n - 1)} aria-label="Azalt"><Minus size={18} /></button>
      <b className="w-8 text-center text-2xl tabular-nums" aria-live="polite">{n}</b>
      <button type="button" className={PICK} disabled={n >= max} onClick={() => setN(n + 1)} aria-label="Artır"><Plus size={18} /></button></div>}
    <p>Nedeni seçince {tl(n * line.price)} adisyondan düşer.</p>
    <Reasons list={DISCOUNT_REASONS} start={line.freeReason} disabled={busy} onChange={(reason, typed) => { if (typed) setOwn(reason); else onSave(n, reason); }} />
    <div className="flex flex-wrap gap-3">{own !== null && <button className="btn-primary" disabled={busy || !own}>İkram et</button>}
      {line.free > 0 && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onSave(0)}>İkramı geri al</button>}
      <button type="button" className="btn-ghost" onClick={onClose}>Vazgeç</button></div>
  </form></Modal>;
}

const QUICK_PCT = [10, 15, 20, 50, 100];
function DiscountModal({ order, busy, err, onClose, onSave }: { order: PosOrder; busy: boolean; err: string; onClose: () => void; onSave: (kind: "pct" | "tl", value: number, reason?: string) => void }) {
  const [kind, setKind] = useState(order.discountKind);
  const [text, setText] = useState(order.discountValue ? String(order.discountKind === "tl" ? order.discountValue / 100 : order.discountValue).replace(".", ",") : "");
  const value = !text.trim() ? 0 : kind === "tl" ? parseTl(text) : /^\d{1,3}$/.test(text.trim()) && Number(text) <= 100 ? Number(text) : null;
  const [reason, setReason] = useState(order.discountReason ?? "");
  const ready = value !== null && (!value || !!reason);
  return <Modal title="İndirim" onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(kind, value!, value ? reason : undefined); }}>
    <div className="flex flex-wrap gap-2">{QUICK_PCT.map((n) => <Chip key={n} on={kind === "pct" && value === n} onClick={() => { setKind("pct"); setText(String(n)); }}>{n === 100 ? "İkram (%100)" : `%${n}`}</Chip>)}</div>
    <div className="flex gap-3"><select className="field" value={kind} onChange={(e) => setKind(e.target.value as "pct" | "tl")} aria-label="İndirim türü"><option value="pct">Yüzde (%)</option><option value="tl">Lira (₺)</option></select>
      <input className="field" inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="İndirim" /></div>
    {value === null && <p className="text-red-600">Geçerli bir sayı yazın.</p>}
    {!!value && <Reasons list={DISCOUNT_REASONS} start={reason} onChange={setReason} />}
    {err && <p role="alert" className="text-red-600">{err}</p>}
    <p className="text-sm opacity-70">%100 indirim adisyonu ikram olarak ödemesiz kapatır.</p>
    <button className="btn-primary" disabled={busy || !ready}>{value && !reason ? "Önce nedeni seçin" : "Uygula"}</button>
  </form></Modal>;
}

/** Yalnızca kâğıtta görünür (index.css > .print-receipt). */
function Receipt({ order }: { order: PosOrder }) {
  return <section className="print-receipt" aria-hidden="true">
    <img src="./logo-print.webp" alt="Coffee The Muse" />
    <p><span>{order.tableName}</span><span>{new Date().toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}</span></p>
    <hr />
    {order.lines.map((l) => <p key={l.id}><span>{l.qty}× {l.name}{l.note && ` (${l.note})`}</span><span>{tl(l.price * l.qty)}</span></p>)}
    <hr />
    {order.reward > 0 && <p><span>Muse Kart ikramı</span><span>−{tl(order.reward)}</span></p>}
    {order.lines.filter((l) => l.free > 0).map((l) => <p key={`ikram-${l.id}`}><span>İkram ({l.free}× {l.name})</span><span>−{tl(l.free * l.price)}</span></p>)}
    {order.discount > 0 && <p><span>İndirim</span><span>−{tl(order.discount)}</span></p>}
    <p><b>Toplam</b><b>{tl(order.total)}</b></p>
    {order.paid > 0 && <><p><span>Ödenen</span><span>{tl(order.paid)}</span></p><p><b>Kalan</b><b>{tl(order.due)}</b></p></>}
    {order.stamps > 0 && <p><span>Muse Kart</span><span>+{order.stamps} damga</span></p>}
    <small>Bilgi fişidir, mali değeri yoktur.</small>
  </section>;
}
