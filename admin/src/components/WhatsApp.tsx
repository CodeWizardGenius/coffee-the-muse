import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, MessageCircle, RefreshCw, Send, Trash2, UserPlus, XCircle } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { ask } from "../lib/dialog";
import { clock, fmtDay } from "../lib/pos";
import { failReason, phoneText } from "../lib/whatsapp";
import { Field, Loading, Notice, Pill, Toggle } from "./ui";
import type { NotifyRow, NotifyState, Recipient } from "../api/types";

const KINDS: Record<NotifyRow["kind"], string> = { reviews: "Google yorumu", devices: "Cihaz raporu", test: "Deneme" };
const SHORT = 8;

/** WhatsApp bildirimi: kime gittiği, son gönderimler ve gitmediyse nedeni. */
export function WhatsApp() {
  const [state, setState] = useState<NotifyState | null>(null);
  const [phone, setPhone] = useState(""); const [name, setName] = useState("");
  const [busy, setBusy] = useState(false); const [all, setAll] = useState(false);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => api.notify().then(setState);
  useEffect(() => { load().catch((e) => setErr(errorText(e))); }, []);

  const run = async (fn: () => Promise<string | void>) => {
    if (busy) return;
    setBusy(true); setErr(""); setMsg("");
    try { setMsg((await fn()) || ""); }
    catch (e) { setErr(e instanceof ApiError && e.code === "whatsapp_failed" ? `Mesaj gitmedi. ${failReason(e.info.reason)}` : errorText(e)); }
    await load().catch(() => {}); // gitmeyen mesaj da geçmişte görünür
    setBusy(false);
  };
  const change = (action: "add" | "set" | "remove", person: { phone: string } & Partial<Recipient>, done?: string) => run(async () => { await api.notifyRecipient(action, person); return done; });
  const add = (e: FormEvent) => { e.preventDefault(); run(async () => {
    await api.notifyRecipient("add", { phone, name }); setPhone(""); setName("");
    return "Numara eklendi. Mesaj alabilmesi için Meta'da da kodla doğrulanmalı."; }); };
  const remove = async (r: Recipient) => { if (await ask(`${r.name || phoneText(r.phone)} artık WhatsApp bildirimi almasın mı?`, "Çıkar")) change("remove", { phone: r.phone }); };
  const test = async (r: Recipient) => {
    if (await ask(`${phoneText(r.phone)} numarasına deneme mesajı gönderilsin mi?`, "Gönder")) run(async () => { await api.notifyTest(r.phone); return "Meta mesajı kabul etti. Telefona geldiğini kontrol edin."; });
  };

  const broken = state?.sender && state.sender.code !== 0;
  const items = all ? state?.items : state?.items.slice(0, SHORT);
  return <section className="card space-y-4">
    <div className="flex flex-wrap items-center gap-3"><h2 className="flex items-center gap-2 text-xl"><MessageCircle size={20} /> WhatsApp bildirimi</h2>
      {state && <Pill tone={!state.configured ? "plain" : broken ? "bad" : "ok"}>{!state.configured ? "Kurulu değil" : broken ? "Bağlantı sorunu" : "Kurulu"}</Pill>}
      {state && <button className="btn-ghost ml-auto !px-3" disabled={busy} onClick={() => run(async () => {})} aria-label="WhatsApp bilgilerini yenile" title="Yenile"><RefreshCw size={18} /></button>}</div>
    {!state && !err && <Loading />}
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
    {state && !state.configured && <p>Kurulum adımları projenin README dosyasında.</p>}
    {broken && <Notice error>{failReason(state.sender!.code)}</Notice>}
    {state?.configured && !state.template && <p className="rounded-xl bg-amber-200 px-4 py-3 text-amber-950">Mesaj metni henüz Meta'nın onayında. O zamana kadar bir telefona mesaj ulaşması için o telefondan son 24 saatte {state.sender?.number ? <b className="whitespace-nowrap">{state.sender.number}</b> : "gönderen"} numarasına bir şey yazılmış olmalı.</p>}

    {state && <div className="grid items-start gap-6 xl:grid-cols-2">
      <div className="space-y-3"><h3 className="text-lg font-semibold">Kime gidiyor?</h3>
        {!state.recipients.length && <p className="opacity-80">Numara yok, kimseye bildirim gitmez.</p>}
        {state.recipients.map((r) => <div key={r.phone} className="rounded-xl border border-espresso/10 px-4 py-3 dark:border-cream/15">
          <div className="flex flex-wrap items-center gap-2"><div className="mr-auto min-w-0"><b className="whitespace-nowrap text-lg tabular-nums">{phoneText(r.phone)}</b>{r.name && <div className="text-sm opacity-70">{r.name}</div>}</div>
            {state.configured && <button className="btn-ghost !px-4" disabled={busy} onClick={() => test(r)}><Send size={18} /> Deneme gönder</button>}
            <button className="btn-ghost !px-3" disabled={busy} onClick={() => remove(r)} aria-label={`${phoneText(r.phone)} numarasını çıkar`} title="Çıkar"><Trash2 size={18} /></button></div>
          <div className="flex flex-wrap gap-x-6"><Toggle label="Google yorumları" checked={r.reviews} disabled={busy} onChange={(reviews) => change("set", { phone: r.phone, reviews })} /><Toggle label="Cihaz raporu" checked={r.devices} disabled={busy} onChange={(devices) => change("set", { phone: r.phone, devices })} /></div>
        </div>)}
        {state.recipients.length < 5 && <form className="flex flex-wrap items-end gap-3" onSubmit={add}>
          <div className="min-w-[11rem] flex-1"><Field label="Yeni numara"><input className="field" type="tel" required placeholder="05…" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field></div>
          <div className="min-w-[9rem] flex-1"><Field label="Kimin? (isteğe bağlı)"><input className="field" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
          <button className="btn-ghost" disabled={busy || !phone.trim()}><UserPlus size={18} /> Ekle</button></form>}
        <p className="text-sm opacity-70">Google yorumları ve bilgisayarlar 15 dakikada bir kontrol edilir. Cihaz özeti her gün 10.00'dan sonra bir kez, acil sorun ise hemen yazılır.</p></div>

      <div className="space-y-2"><h3 className="text-lg font-semibold">Gönderim geçmişi</h3>
        {!state.items.length && <p className="opacity-80">Henüz mesaj gönderilmedi.</p>}
        <ul>{items!.map((i) => <li key={i.id} className="flex gap-3 border-b border-espresso/10 py-2.5 last:border-0 dark:border-cream/10">
          {i.ok ? <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-green-700 dark:text-green-400" aria-hidden="true" /> : <XCircle size={20} className="mt-0.5 shrink-0 text-red-700 dark:text-red-400" aria-hidden="true" />}
          <div className="min-w-0 flex-1"><b>{i.title}</b><div className="text-sm opacity-70">{[KINDS[i.kind], i.name || phoneText(i.phone), i.tries > 1 && `${i.tries} deneme`].filter(Boolean).join(" · ")}</div>
            {i.ok ? <div className="text-sm">Gönderildi{!i.template && "; telefon son 24 saatte yazmadıysa ulaşmaz"}</div> : <div className="text-sm font-semibold text-red-700 dark:text-red-300">Gitmedi: {failReason(i.code)}</div>}</div>
          <span className="shrink-0 text-right text-sm tabular-nums opacity-70">{fmtDay(i.ts)}<br />{clock(i.ts)}</span></li>)}</ul>
        {state.items.length > SHORT && <button className="btn-ghost" onClick={() => setAll(!all)}>{all ? "Daha az göster" : `Hepsini göster (${state.items.length})`}</button>}
        {!!state.items.length && <p className="text-sm opacity-70">"Gönderildi", Meta'nın mesajı kabul ettiğini gösterir; telefona ulaştığını buradan göremeyiz.</p>}</div>
    </div>}
  </section>;
}
