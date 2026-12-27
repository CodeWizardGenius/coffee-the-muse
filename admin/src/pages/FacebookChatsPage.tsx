/* Facebook Sayfasına gelen mesajlar: solda kişiler, sağda yazışma. Okuma ve gönderme src/lib/facebookChats.ts içindedir. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Clock, ExternalLink, Facebook, FileText, Loader2, MessageCircle, RefreshCw, Send, Trash2, Video } from "lucide-react";
import type { FacebookChat, FacebookFile, FacebookMessage } from "../api/types";
import { Empty, Initial, Loading, Notice, PageHead, SearchBox, fmtDate } from "../components/ui";
import { dayTitle } from "../lib/audit";
import { useAuth } from "../lib/auth";
import { ask } from "../lib/dialog";
import { messageText, personName, readChat, refreshChats, removeChat, sendTo, unreadChats, useFacebookChats } from "../lib/facebookChats";
import { clock, dayKey, leftText, shortTime } from "./MessagesPage";

const MAX_TEXT = 2000, EVERY = 30_000;
const drafts = new Map<string, string>(); // sayfa değişince yazılan kaybolmasın

export function FacebookChatsPage() {
  const { state, err, busy } = useFacebookChats();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get("kisi") ?? "");
  const [q, setQ] = useState("");
  const asked = params.get("kisi"); // bildirimden gelindi
  useEffect(() => { if (asked) { setOpen(asked); setParams({}, { replace: true }); } }, [asked]);
  useEffect(() => {
    refreshChats();
    const t = setInterval(() => { if (document.visibilityState === "visible") refreshChats(); }, EVERY);
    return () => clearInterval(t);
  }, []);

  const chats = state?.chats ?? [], current = chats.find((c) => c.id === open), unread = unreadChats(state);
  const fold = (s: string) => s.toLocaleLowerCase("tr"), needle = fold(q.trim());
  const list = needle ? chats.filter((c) => fold(`${personName(c)} ${c.messages.map((m) => m.text).join(" ")}`).includes(needle)) : chats;
  const again = <button className="btn-ghost" disabled={busy} onClick={() => refreshChats()}><RefreshCw size={18} className={busy ? "animate-spin" : ""} /> Yenile</button>;

  if (!state) return <div className="space-y-4 pt-6"><PageHead title="Facebook Mesajları" />{err ? <><Notice error>{err}</Notice>{again}</> : <Loading text="Mesajlar Facebook'tan alınıyor…" />}</div>;
  if (!state.configured) return <div className="space-y-4 pt-6"><PageHead title="Facebook Mesajları" /><Empty icon={Facebook} title="Facebook bağlantısı henüz kurulmadı" text="Bağlantı kurulunca Sayfanıza yazılanlar burada görünür, yanıtı da buradan yazarsınız." /></div>;
  const inbox = <a className="btn-ghost" href={state.inbox} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Facebook'ta aç</a>;
  return (
    <div className="space-y-4 pt-6">
      <div className="flex flex-wrap items-start gap-3"><div className="mr-auto"><PageHead title="Facebook Mesajları" sub={unread ? `${unread} okunmamış mesaj var.` : "Okunmamış mesaj yok."} /></div>{inbox}{again}</div>
      {err && <Notice error>{err}</Notice>}
      {state.limited && <p className="flex gap-3 rounded-xl bg-caramel/20 px-4 py-3"><Clock size={20} className="mt-0.5 shrink-0" /><span><b>Bu liste eksik olabilir.</b> Meta, uygulamayı onaylamadan müşterilerin mesajlarını buraya vermeyebilir. Hepsini görmek için Facebook'ta aç'a basın.</span></p>}
      {!chats.length ? <Empty icon={MessageCircle} title="Henüz mesaj yok" text="Biri Sayfanıza Facebook'tan yazınca burada görünür." /> : (
        <div className={`grid min-h-[22rem] gap-4 ${state.limited ? "h-[calc(100vh-40px-max(48px,3rem)-15.5rem)]" : "h-[calc(100vh-40px-max(48px,3rem)-10.5rem)]"} lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]`}>
          <section className={`card min-h-0 flex-col gap-2 !p-2 lg:flex ${current ? "hidden" : "flex"}`} aria-label="Kişiler">
            <div className="flex shrink-0 p-1"><SearchBox value={q} onChange={setQ} placeholder="İsim veya mesaj ara…" /></div>
            <ul className="min-h-0 flex-1 overflow-auto">
              {list.map((c) => <li key={c.id}><Row c={c} on={c.id === open} pick={() => setOpen(c.id)} /></li>)}
              {!list.length && <li className="p-4 text-center opacity-80">Uyan yazışma yok.</li>}
              {state.next && <li className="p-2 text-center"><button className="btn-ghost !min-h-[40px] !py-2 text-sm" disabled={busy} onClick={() => refreshChats(true)}>Daha eski yazışmalar</button></li>}
            </ul>
          </section>
          {current ? <Chat key={current.id} chat={current} windowMs={state.windowMs} close={() => setOpen("")} />
            : <div className="card hidden flex-col items-center justify-center gap-2 text-center lg:flex"><MessageCircle size={40} strokeWidth={1.5} className="text-caramel" aria-hidden="true" /><p className="text-lg opacity-80">Yazışmayı görmek için bir kişi seçin.</p></div>}
        </div>
      )}
    </div>
  );
}

function Row({ c, on, pick }: { c: FacebookChat; on: boolean; pick: () => void }) {
  const last = c.messages[c.messages.length - 1];
  return (
    <button onClick={pick} aria-current={on} aria-label={`${personName(c)}${c.unread ? `, ${c.unread} okunmamış` : ""}`} className={`flex w-full gap-3 rounded-xl p-3 text-left ${on ? "bg-caramel/25" : "hover:bg-espresso/5 dark:hover:bg-cream/10"}`}>
      <Initial name={personName(c)} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2"><span className={`truncate ${c.unread ? "font-bold" : "font-semibold"}`}>{personName(c)}</span><span className="ml-auto shrink-0 text-xs opacity-70">{shortTime(c.ts)}</span></span>
        <span className="flex items-center gap-2"><span className={`min-w-0 flex-1 truncate text-sm ${c.unread ? "font-medium" : "opacity-80"}`}>{last.dir === "out" && "Siz: "}{messageText(last)}</span>
          {c.unread > 0 && <span className="flex h-6 min-w-[1.5rem] shrink-0 items-center justify-center rounded-full bg-caramel px-1.5 text-xs font-bold text-espresso">{c.unread}</span>}</span>
      </span>
    </button>
  );
}

function Chat({ chat, windowMs, close }: { chat: FacebookChat; windowMs: number; close: () => void }) {
  const { user } = useAuth();
  const [text, setText] = useState(drafts.get(chat.id) ?? "");
  const [err, setErr] = useState(""), [sending, setSending] = useState(false);
  const [now, setNow] = useState(Date.now);
  const box = useRef<HTMLTextAreaElement>(null), scroll = useRef<HTMLDivElement>(null), pinned = useRef(true);
  const left = chat.lastIn + windowMs - now, rows = chat.messages;

  useEffect(() => { text ? drafts.set(chat.id, text) : drafts.delete(chat.id); }, [text]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { // okundu: yalnızca pencere gerçekten öndeyken
    const seen = () => { if (document.hasFocus()) readChat(chat); };
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [chat.id, chat.unread, chat.ts]);
  useEffect(() => { (window as any).__museChat = chat.id; return () => { (window as any).__museChat = 0; }; }, [chat.id]);
  useLayoutEffect(() => { const el = scroll.current; if (el && pinned.current) el.scrollTop = el.scrollHeight; }, [rows.length, rows[rows.length - 1].id]);

  const submit = async () => {
    const body = text.trim();
    if (!body || left <= 0 || sending) return;
    setErr(""); setSending(true); pinned.current = true;
    const problem = await sendTo(chat, body);
    setSending(false); setErr(problem);
    if (!problem) setText("");
    box.current?.focus();
  };
  const remove = async () => {
    if (!(await ask(`${personName(chat)} ile yazışma uygulamadan silinsin mi?\n\nFacebook'ta kalır; Meta, mesajların buradan silinmesine izin vermiyor. Kişi yeniden yazarsa yalnızca yeni mesajları görünür.`, "Sil"))) return;
    const problem = await removeChat(chat);
    if (problem) setErr(problem); else close();
  };

  return (
    <article className="card flex min-h-0 flex-col !p-0" aria-label={`${personName(chat)} ile yazışma`}>
      <header className="flex shrink-0 items-center gap-3 border-b border-espresso/10 px-4 py-3 dark:border-cream/15">
        <button className="btn-ghost !px-3 lg:hidden" onClick={close} aria-label="Kişilere dön"><ArrowLeft /></button>
        <Initial name={personName(chat)} />
        <h2 className="min-w-0 flex-1 truncate text-xl">{personName(chat)}</h2>
        {user?.role === "admin" && <button className="btn-ghost !px-3" onClick={remove} aria-label="Yazışmayı sil" title="Yazışmayı sil"><Trash2 size={20} /></button>}
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto px-4 py-3" onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {rows.length >= 20 && <p className="mb-3 text-center text-sm opacity-70">Meta yalnızca son 20 mesajı veriyor; daha eskileri Facebook'ta.</p>}
        <ol className="space-y-1.5" aria-label="Mesajlar">
          {rows.map((m, n) => <li key={m.id}>{(!n || dayKey(rows[n - 1].ts) !== dayKey(m.ts)) && <p className="my-3 text-center text-sm font-medium opacity-70">{dayTitle(m.ts)}</p>}<Bubble m={m} /></li>)}
        </ol>
      </div>
      <footer className="shrink-0 space-y-2 border-t border-espresso/10 p-3 dark:border-cream/15">
        {err && <Notice error>{err}</Notice>}
        {left <= 0 ? <p className="flex gap-3 px-1"><Clock size={20} className="mt-0.5 shrink-0" /><span>Kişinin son mesajının üzerinden 24 saat geçti. Meta bu süreden sonra buradan yazmaya izin vermiyor. Kişi yeniden yazınca yanıt kutusu açılır.</span></p> : <>
          <div className="flex items-end gap-2">
            <textarea ref={box} className="field block max-h-40 resize-none" rows={Math.min(5, text.split("\n").length)} maxLength={MAX_TEXT} aria-label="Yanıtınız" placeholder="Yanıtınızı yazın…" value={text} readOnly={sending} autoFocus onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
            <button className="btn-primary" disabled={!text.trim() || sending} onClick={submit}>{sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />} Gönder</button>
          </div>
          <p className="px-1 text-sm opacity-70">{left < 3 * 3600000 ? `Yanıt için ${leftText(left)} kaldı; Meta son mesajdan 24 saat sonra yazmaya izin vermiyor.` : "Enter gönderir, Shift+Enter alt satıra geçer."}</p>
        </>}
      </footer>
    </article>
  );
}

function Bubble({ m }: { m: FacebookMessage }) {
  const mine = m.dir === "out";
  return (
    <div className={`flex ${mine ? "justify-end" : ""}`}>
      <div className={`max-w-[min(80%,38rem)] space-y-1.5 rounded-2xl px-3.5 py-2 ${mine ? "rounded-br-md bg-caramel/30" : "rounded-bl-md bg-espresso/[0.07] dark:bg-cream/10"}`}>
        {m.files.map((f) => <File key={f.id} f={f} />)}
        {(m.text || !m.files.length) && <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${m.text ? "" : "italic opacity-80"}`}>{messageText(m)}</p>}
        <time className="block text-right text-xs opacity-80" dateTime={new Date(m.ts).toISOString()} title={fmtDate(m.ts)}>{clock(m.ts)}</time>
      </div>
    </div>
  );
}

function File({ f }: { f: FacebookFile }) {
  const [src, setSrc] = useState(f.url), [broken, setBroken] = useState(false); // adres her yenilemede değişir; fotoğraf yeniden inmesin
  const Icon = f.type === "video" ? Video : FileText;
  if (!f.url) return <p className="italic opacity-80">Bu dosya yalnızca Facebook'ta açılıyor.</p>;
  if (f.type === "image" && !broken) return <a href={f.url} target="_blank" rel="noreferrer" aria-label="Fotoğrafı büyük aç"><img src={src} alt="Gönderilen fotoğraf" referrerPolicy="no-referrer" className="h-56 w-64 max-w-full rounded-xl object-cover" onError={() => (src === f.url ? setBroken(true) : setSrc(f.url))} /></a>;
  return <a className="btn-ghost max-w-full !min-h-[44px] !px-3 !py-2" href={f.url} target="_blank" rel="noreferrer"><Icon size={18} className="shrink-0" /><span className="min-w-0 truncate">{f.type === "video" ? "Videoyu aç" : f.type === "image" ? "Fotoğrafı aç" : f.name || "Dosyayı aç"}</span></a>;
}
