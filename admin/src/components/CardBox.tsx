import { useEffect, useState } from "react";
import { CreditCard, Gift, X } from "lucide-react";
import { api, errorText } from "../api/client";
import { fmtDay, tl } from "../lib/pos";
import type { PosCard } from "../api/types";
import { Field, Modal } from "./ui";

export type Coffee = { id: string; name: string; price: number };
export const cardNo = (id: string) => id.slice(0, 8).toUpperCase();

/** Adisyondaki Muse Kart: damgalar, müşterinin geçmişi ve 10. kahve ikramı. */
export function CardBox({ cardId, known, earning, rewardLineId, coffees, disabled, onCard, onReward }: {
  cardId: string; known?: PosCard | null; earning: number; rewardLineId: string; coffees: Coffee[]; disabled: boolean;
  onCard: (card: PosCard | null) => void; onReward: (lineId: string | null) => void;
}) {
  const [card, setCard] = useState<PosCard | null>(known ?? null);
  const [modal, setModal] = useState<"find" | "reward" | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => { // ikram kullanılınca ya da geri alınınca damga sayısı değişir
    if (!cardId) { setCard(null); setErr(""); return; }
    let live = true;
    api.pos<{ card: PosCard }>("card_find", { query: cardId }).then((r) => { if (live) { setCard(r.card); setErr(""); } }).catch((e) => { if (live) setErr(errorText(e)); });
    return () => { live = false; };
  }, [cardId, rewardLineId]);

  const useReward = () => {
    const prices = new Set(coffees.map((c) => `${c.name}|${c.price}`));
    if (prices.size === 1) onReward(coffees[0].id); else setModal("reward");
  };
  const shown = card?.id === cardId ? card : null;

  return <>
    {!cardId ? <button className="btn-ghost w-full" disabled={disabled} onClick={() => setModal("find")}><CreditCard size={18} /> Muse Kart ekle</button>
      : <div className="space-y-2 rounded-xl bg-caramel/15 p-3">
        <div className="flex items-center gap-2"><CreditCard size={18} /><b className="mr-auto">Muse Kart {cardNo(cardId)}</b>
          <button className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-espresso/10 disabled:opacity-40 dark:hover:bg-cream/10" disabled={disabled} onClick={() => onCard(null)} aria-label="Kartı kaldır"><X size={18} /></button></div>
        {shown && <>
          <div className="flex items-center gap-1" role="img" aria-label={`${shown.stamps} / 9 damga`}>{Array.from({ length: 9 }, (_, i) => <span key={i} className={`h-4 flex-1 rounded-full ${i < shown.stamps ? "bg-caramel" : "border border-espresso/30 dark:border-cream/30"}`} />)}<b className="ml-1 whitespace-nowrap text-sm">{shown.balance > 9 ? shown.balance : shown.stamps} / 9</b></div>
          <p className="text-sm">{shown.visits ? `${shown.visits} kez geldi · son geliş ${fmtDay(shown.lastVisit)}` : "Kasada ilk gelişi"}{shown.usual.length > 0 && <><br />Genelde: {shown.usual.join(", ")}</>}</p>
        </>}
        {err && <p className="text-sm text-red-600 dark:text-red-400">{err}</p>}
        {earning > 0 && <p className="text-sm font-semibold">Ödeme alınınca +{earning} damga</p>}
        {rewardLineId ? <button className="btn-ghost w-full" disabled={disabled} onClick={() => onReward(null)}>İkramı geri al</button>
          : shown?.rewardReady && (coffees.length ? <button className="btn-primary w-full" disabled={disabled} onClick={useReward}><Gift size={18} /> Ücretsiz kahveyi kullan</button>
            : <p className="flex items-center gap-2 text-sm font-semibold"><Gift size={16} /> Bir kahvesi ücretsiz. Kahveyi ekleyin.</p>)}
      </div>}
    {modal === "find" && <FindModal onClose={() => setModal(null)} onFound={(c) => { setModal(null); setCard(c); onCard(c); }} />}
    {modal === "reward" && <Modal title="Hangi kahve ücretsiz olsun?" onClose={() => setModal(null)}>
      <div className="grid gap-2">{coffees.map((c) => <button key={c.id} className="btn-ghost justify-between" onClick={() => { setModal(null); onReward(c.id); }}><span>{c.name}</span><b>{tl(c.price)}</b></button>)}</div>
    </Modal>}
  </>;
}

function FindModal({ onClose, onFound }: { onClose: () => void; onFound: (c: PosCard) => void }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const find = async () => {
    setBusy(true); setErr("");
    try { onFound((await api.pos<{ card: PosCard }>("card_find", { query })).card); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return <Modal title="Muse Kart ekle" onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (query.trim() && !busy) find(); }}>
    <Field label="Kart numarası"><input className="field text-xl uppercase tracking-widest" autoFocus autoComplete="off" maxLength={80} value={query} onChange={(e) => setQuery(e.target.value)} /></Field>
    <p>Müşteri telefonunda masa menüsünü açıp <b>Kartım</b>'a dokunur. Kartın üstündeki 8 haneli numarayı yazın ya da QR okuyucunuz varsa kodu okutun.</p>
    {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}
    <button className="btn-primary" disabled={busy || !query.trim()}>{busy ? "Aranıyor…" : "Kartı ekle"}</button>
  </form></Modal>;
}
