/* Müşterilerin WhatsApp mesajları: solda sohbetler, sağda yazışma. Veri ve gönderim src/lib/inbox.ts içindedir. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Ban, Check, CheckCheck, Clock, Download, FileText, Loader2, MapPin, MessageCircle, Play, Reply, Send, Smartphone, Trash2, X } from "lucide-react";
import { api, errorText } from "../api/client";
import type { InboxChat, InboxMessage } from "../api/types";
import { Empty, Initial, Loading, Modal, Notice, PageHead, SearchBox, fmtDate } from "../components/ui";
import { dayTitle } from "../lib/audit";
import { useAuth } from "../lib/auth";
import { ask } from "../lib/dialog";
import { chatName, forgetChat, isStuck, markRead, older, openChat, send, sendProblem, unreadOf, useInbox } from "../lib/inbox";
import { messageLabel, phoneText } from "../lib/whatsapp";

const MAX_TEXT = 4096, SOON_MS = 3 * 3600000;
/** Uygulamadan indirilebilen belgeler; program ve sıkıştırılmış dosyalar kafenin bilgisayarına inmez. */
const SAFE_FILE = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|jpe?g|png|webp|heic|mp3|m4a|ogg|mp4)$/i;

const drafts = new Map<number, string>(); // sayfa değişince yazılan kaybolmasın
export const clock = (ts: number) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
export const dayKey = (ts: number) => new Date(ts).toDateString();
export const shortTime = (ts: number) => {
  if (dayKey(ts) === dayKey(Date.now())) return clock(ts);
  if (dayKey(ts) === dayKey(Date.now() - 86400000)) return "Dün";
  return new Date(ts).toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
};
export const leftText = (ms: number) => { const m = Math.max(1, Math.floor(ms / 60000)); return m < 60 ? `${m} dakika` : `${Math.floor(m / 60)} saat${m % 60 ? ` ${m % 60} dakika` : ""}`; };

export function MessagesPage() {
  const { state, thread, err, refresh } = useInbox();
  const [q, setQ] = useState("");
  const [params, setParams] = useSearchParams();
  const asked = Number(params.get("sohbet")) || 0; // bildirimden gelindi
  const chats = state?.chats ?? [];
  const unread = unreadOf(state);

  useEffect(() => { if (asked && state) { openChat(asked); setParams({}, { replace: true }); } }, [asked, !!state]);
  useEffect(() => () => openChat(null), []);

  const list = useMemo(() => {
    const fold = (s: string) => s.toLocaleLowerCase("tr"), needle = fold(q.trim()), digits = q.replace(/\D/g, "").replace(/^0+/, "");
    return needle ? chats.filter((c) => fold(`${chatName(c)} ${c.text}`).includes(needle) || (digits.length > 2 && c.phone.includes(digits))) : chats;
  }, [state, q]);
  const current = chats.find((c) => c.id === thread?.id);

  if (!state) return <div className="space-y-4 pt-6"><PageHead title="WhatsApp Mesajları" />{err ? <Notice error>{err}</Notice> : <Loading text="Mesajlar alınıyor…" />}</div>;
  if (!state.configured && !chats.length) return (
    <div className="space-y-4 pt-6"><PageHead title="WhatsApp Mesajları" />
      <Empty icon={MessageCircle} title="Kafenin WhatsApp hattı henüz bağlanmadı" text="Hat bağlanınca müşterilerin yazdıkları burada görünür, yanıtı da buradan yazarsınız." /></div>
  );
  return (
    <div className="space-y-4 pt-6">
      <PageHead title="WhatsApp Mesajları" sub={unread ? `${unread} okunmamış mesaj var.` : "Okunmamış mesaj yok."} />
      {err && <Notice error>{err} <button className="underline underline-offset-4" onClick={refresh}>Yeniden dene</button></Notice>}
      {state.lostAt > 0 && <Notice error>WhatsApp hattının bağlantısı {fmtDate(state.lostAt)} tarihinde koptu; yeni mesajlar buraya gelmiyor. Telefondaki WhatsApp Business'ı açıp bağlı cihazlara bakın.</Notice>}
      {!chats.length ? <Empty icon={MessageCircle} title="Henüz mesaj yok" text="Bir müşteri kafenin WhatsApp hattına yazınca burada görünür." /> : (
        <div className="grid h-[calc(100vh-40px-max(48px,3rem)-10.5rem)] min-h-[26rem] gap-4 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
          <section className={`card min-h-0 flex-col gap-2 !p-2 lg:flex ${current ? "hidden" : "flex"}`} aria-label="Sohbetler">
            <div className="flex shrink-0 p-1"><SearchBox value={q} onChange={setQ} placeholder="İsim veya numara ara…" /></div>
            <ul className="min-h-0 flex-1 overflow-auto">
              {list.map((c) => <li key={c.id}><ChatRow c={c} on={c.id === current?.id} /></li>)}
              {!list.length && <li className="p-4 text-center opacity-80">Uyan sohbet yok.</li>}
            </ul>
          </section>
          {current ? <Chat key={current.id} chat={current} windowMs={state.windowMs} ready={state.configured} keepDays={state.keepDays} />
            : <div className="card hidden flex-col items-center justify-center gap-2 text-center lg:flex"><MessageCircle size={40} strokeWidth={1.5} className="text-caramel" aria-hidden="true" /><p className="text-lg opacity-80">Yazışmayı görmek için bir sohbet seçin.</p></div>}
        </div>
      )}
    </div>
  );
}

function ChatRow({ c, on }: { c: InboxChat; on: boolean }) {
  return (
    <button onClick={() => openChat(c.id)} aria-current={on} aria-label={`${chatName(c)}${c.unread ? `, ${c.unread} okunmamış` : ""}`}
      className={`flex w-full gap-3 rounded-xl p-3 text-left ${on ? "bg-caramel/25" : "hover:bg-espresso/5 dark:hover:bg-cream/10"}`}>
      <Initial name={c.name || "?"} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2"><span className={`truncate ${c.unread ? "font-bold" : "font-semibold"}`}>{chatName(c)}</span><span className="ml-auto shrink-0 text-xs opacity-70">{shortTime(c.ts)}</span></span>
        <span className="flex items-center gap-2">{c.failed && <AlertTriangle size={16} className="shrink-0 text-red-700 dark:text-red-300" role="img" aria-label="Son yanıt gönderilemedi" />}<span className={`min-w-0 flex-1 truncate text-sm ${c.unread ? "font-medium" : "opacity-80"}`}>{c.dir === "out" && "Siz: "}{messageLabel(c.type, c.text)}</span>
          {c.unread > 0 && <span className="flex h-6 min-w-[1.5rem] shrink-0 items-center justify-center rounded-full bg-caramel px-1.5 text-xs font-bold text-espresso">{c.unread > 99 ? "99+" : c.unread}</span>}</span>
      </span>
    </button>
  );
}

function Chat({ chat, windowMs, ready, keepDays }: { chat: InboxChat; windowMs: number; ready: boolean; keepDays: number }) {
  const { thread } = useInbox();
  const { user } = useAuth();
  const [text, setText] = useState(drafts.get(chat.id) ?? "");
  const [reply, setReply] = useState<InboxMessage | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now);
  const box = useRef<HTMLTextAreaElement>(null), scroll = useRef<HTMLDivElement>(null), list = useRef<HTMLOListElement>(null);
  const rows = thread?.rows ?? [], last = rows[rows.length - 1];
  const left = chat.lastIn + windowMs - now;

  useEffect(() => { text ? drafts.set(chat.id, text) : drafts.delete(chat.id); }, [text]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { setNow(Date.now()); }, [chat.lastIn]);
  // Okundu: yalnızca pencere gerçekten öndeyken; arkada açık kalan sohbet müşteriye mavi tik göstermesin
  useEffect(() => {
    const seen = () => { if (document.hasFocus() && chat.unread) markRead(chat.id); };
    seen();
    window.addEventListener("focus", seen);
    return () => window.removeEventListener("focus", seen);
  }, [chat.id, chat.unread]);
  useEffect(() => { (window as any).__museChat = chat.id; return () => { (window as any).__museChat = 0; }; }, [chat.id]);

  // Alttayken yeni mesaj görünür kalır; eskiler yüklenince okunan yer kaymaz
  const pinned = useRef(true), before = useRef({ first: "", height: 0 });
  useLayoutEffect(() => {
    const el = scroll.current; if (!el) return;
    const first = rows[0]?.id ?? "";
    if (before.current.first && first !== before.current.first && !pinned.current) el.scrollTop += el.scrollHeight - before.current.height;
    else if (pinned.current || last?.rev === 0) el.scrollTop = el.scrollHeight;
    before.current = { first, height: el.scrollHeight };
  }, [thread?.rows]);
  useEffect(() => { // en alttaki ses ya da dosya açılıp büyüyünce ucu kesik kalmasın
    const grow = new ResizeObserver(() => { if (pinned.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; });
    grow.observe(list.current!);
    return () => grow.disconnect();
  }, []);

  const submit = async () => {
    const body = text.trim();
    if (!body || left <= 0) return;
    const quoted = reply;
    setErr(""); setText(""); setReply(null); pinned.current = true; box.current?.focus();
    const problem = await send(chat.id, body, quoted?.id);
    if (problem) { setErr(problem); setText((t) => t || body); setReply(quoted); setNow(Date.now()); }
  };
  const again = async (m: InboxMessage) => { setErr(""); setErr(await send(chat.id, m.text, m.reply, m.cid)); };
  const remove = async () => {
    if (!(await ask(`${chatName(chat)} ile yazışma uygulamadan silinsin mi?\n\nFotoğraf ve dosyaları da silinir, geri alınamaz. Telefondaki WhatsApp'ta kalır.`, "Sil"))) return;
    try { await forgetChat(chat.id); } catch (e) { setErr(errorText(e)); }
  };

  return (
    <article className="card flex min-h-0 flex-col !p-0" aria-label={`${chatName(chat)} ile yazışma`}>
      <header className="flex shrink-0 items-center gap-3 border-b border-espresso/10 px-4 py-3 dark:border-cream/15">
        <button className="btn-ghost !px-3 lg:hidden" onClick={() => openChat(null)} aria-label="Sohbetlere dön"><ArrowLeft /></button>
        <Initial name={chat.name || "?"} />
        <div className="min-w-0 flex-1"><h2 className="truncate text-xl">{chatName(chat)}</h2>{chat.name && <p className="text-sm opacity-70">{chat.phone ? phoneText(chat.phone) : "Numarasını gizlemiş"}</p>}</div>
        {user?.role === "admin" && <button className="btn-ghost !px-3" onClick={remove} aria-label="Yazışmayı sil" title="Yazışmayı sil"><Trash2 size={20} /></button>}
      </header>

      <div ref={scroll} className="min-h-0 flex-1 overflow-auto px-4 py-3" onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {thread?.more ? <div className="mb-3 text-center"><button className="btn-ghost !min-h-[40px] !py-2 text-sm" disabled={thread.loading} onClick={older}>{thread.loading && <Loader2 size={16} className="animate-spin" />}Daha eski mesajlar</button></div>
          : !thread?.loading && <p className="mb-3 text-center text-sm opacity-70">Mesajlar {keepDays} gün saklanır.</p>}
        {thread?.loading && !rows.length && <p role="status" className="flex items-center justify-center gap-2 py-6"><Loader2 className="animate-spin" /> Yazışma alınıyor…</p>}
        <ol ref={list} className="space-y-1.5" aria-label="Mesajlar">
          {rows.map((m, n) => (
            <li key={m.cid || m.id}>
              {(!n || dayKey(rows[n - 1].ts) !== dayKey(m.ts)) && <p className="my-3 text-center text-sm font-medium opacity-70">{dayTitle(m.ts)}</p>}
              <Bubble m={m} quoted={m.reply ? rows.find((r) => r.id === m.reply) ?? null : undefined} onReply={() => { setReply(m); box.current?.focus(); }} onRetry={() => again(m)} name={chatName(chat)} canReply={left > 0} />
            </li>
          ))}
        </ol>
      </div>

      <footer className="shrink-0 space-y-2 border-t border-espresso/10 p-3 dark:border-cream/15">
        {(err || thread?.err) && <Notice error>{err || thread?.err}</Notice>}
        {!ready ? <p className="px-1">Kafenin WhatsApp hattı bağlı değil; yanıt yazılamaz.</p>
          : left <= 0 ? <p className="flex gap-3 px-1"><Clock size={20} className="mt-0.5 shrink-0" /><span>Müşterinin son mesajının üzerinden 24 saat geçti. WhatsApp bu süreden sonra buradan yazmaya izin vermiyor; telefondaki WhatsApp Business'tan yazabilirsiniz. Müşteri yeniden yazınca yanıt kutusu açılır.</span></p>
          : <>
            {reply && <div className="flex items-center gap-2 rounded-xl border-l-4 border-caramel bg-caramel/15 py-1 pl-3 pr-1"><span className="min-w-0 flex-1 truncate text-sm">{messageLabel(reply.type, reply.text)}</span><button className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-espresso/10 dark:hover:bg-cream/10" onClick={() => setReply(null)} aria-label="Yanıtlamaktan vazgeç"><X size={18} /></button></div>}
            <div className="flex items-end gap-2">
              <textarea ref={box} className="field block max-h-40 resize-none" rows={Math.min(5, text.split("\n").length)} maxLength={MAX_TEXT} aria-label="Yanıtınız" placeholder="Yanıtınızı yazın…" value={text} autoFocus
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
              <button className="btn-primary" disabled={!text.trim()} onClick={submit}><Send size={18} /> Gönder</button>
            </div>
            <p className="px-1 text-sm opacity-70">{left < SOON_MS ? `Yanıt için ${leftText(left)} kaldı; WhatsApp son mesajdan 24 saat sonra yazmaya izin vermiyor.` : "Enter gönderir, Shift+Enter alt satıra geçer."}</p>
          </>}
      </footer>
    </article>
  );
}

const STATUS = {
  pending: [Clock, "Gönderiliyor", ""], sent: [Check, "Gönderildi", ""], delivered: [CheckCheck, "Telefonuna ulaştı", ""],
  read: [CheckCheck, "Okundu", "text-sky-700 dark:text-sky-300"], played: [CheckCheck, "Dinlendi", "text-sky-700 dark:text-sky-300"], failed: [AlertTriangle, "Gönderilemedi", "text-red-700 dark:text-red-300"]
} as const;

function Bubble({ m, quoted, onReply, onRetry, name, canReply }: { m: InboxMessage; /** null: yanıtlanan mesaj ekranda yok */ quoted?: InboxMessage | null; onReply: () => void; onRetry: () => void; name: string; canReply: boolean }) {
  const mine = m.dir === "out", bad = m.status === "failed" || isStuck(m);
  const [Icon, label, tone] = STATUS[(bad ? "failed" : m.status) || "sent"];
  return (
    <div className={`group flex items-center gap-1 ${mine ? "flex-row-reverse" : ""}`}>
      <div className={`relative max-w-[min(80%,38rem)] rounded-2xl px-3.5 py-2 ${mine ? "rounded-br-md bg-caramel/30" : "rounded-bl-md bg-espresso/[0.07] dark:bg-cream/10"} ${m.reaction ? "mb-4" : ""}`}>
        {quoted !== undefined && <div className="mb-1 rounded-lg border-l-4 border-caramel bg-white/50 px-2 py-1 text-sm dark:bg-black/20"><b className="block text-xs">{quoted ? (quoted.dir === "out" ? "Siz" : name) : "Yanıtlanan mesaj"}</b><span className="line-clamp-2">{quoted ? messageLabel(quoted.type, quoted.text) : "Daha eski bir mesaj"}</span></div>}
        <Content m={m} />
        <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-1.5 text-xs opacity-80">
          {mine && (m.source === "phone" ? <span className="inline-flex items-center gap-1"><Smartphone size={12} /> Telefondan</span> : m.author && <span>{m.author}</span>)}
          {m.mark === "edited" && <span>düzenlendi</span>}
          <time dateTime={new Date(m.ts).toISOString()} title={fmtDate(m.ts)}>{clock(m.ts)}</time>
          {mine && <Icon size={15} className={tone} role="img" aria-label={label}><title>{label}</title></Icon>}
        </div>
        {mine && bad && <div className="mt-1 flex flex-wrap items-center justify-end gap-2 text-sm font-medium"><span>{sendProblem(m)}</span>{m.cid && canReply && <button className="underline underline-offset-4" onClick={onRetry}>Yeniden gönder</button>}</div>}
        {m.reaction && <span className={`absolute -bottom-3.5 rounded-full border border-espresso/15 bg-cream px-1.5 text-sm dark:border-cream/20 dark:bg-espresso ${mine ? "right-3" : "left-3"}`} aria-label={`Tepki: ${m.reaction}`}>{m.reaction}</span>}
      </div>
      {canReply && !m.mark && m.id !== m.cid && <button className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg opacity-0 hover:bg-espresso/10 focus-visible:opacity-100 group-hover:opacity-70 dark:hover:bg-cream/10" onClick={onReply} aria-label="Bu mesajı yanıtla" title="Bu mesajı yanıtla"><Reply size={18} /></button>}
    </div>
  );
}

function Content({ m }: { m: InboxMessage }) {
  const text = m.text && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>;
  const muted = (label: string) => <p className="flex items-center gap-2 italic opacity-80"><Ban size={16} className="shrink-0" /> {label}</p>;
  if (m.mark === "revoked") return muted("Mesaj silindi");
  if (m.type === "location") {
    const at = /^-?[\d.]+,-?[\d.]+$/.test(m.name) ? m.name : "";
    return <div className="space-y-1"><p className="flex items-center gap-2 font-medium"><MapPin size={18} className="shrink-0" /> Konum</p>{text}{at && <a className="underline underline-offset-4" href={`https://www.google.com/maps?q=${at}`} target="_blank" rel="noreferrer">Haritada aç</a>}</div>;
  }
  if (m.type === "contacts") return <div><p className="font-medium">Kişi kartı</p>{text}</div>;
  if (m.type === "order") return <div><p className="font-medium">WhatsApp kataloğundan sipariş</p><p className="text-sm">İçeriğine telefondan bakın.</p>{text}</div>;
  if (m.type === "media_placeholder") return muted("Eski dosya; telefondan bakın");
  if (m.type === "unsupported") return muted("Bu mesaj yalnızca telefonda görünür");
  if (m.hasFile) return <div className="space-y-1.5"><File m={m} />{text}</div>;
  return text || muted(messageLabel(m.type, ""));
}

/** Dosya oturumla alınır, tarayıcının belleğinde tutulur ve bileşen kapanınca bırakılır. */
function useFile(id: string) {
  const [url, setUrl] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const made = useRef(""), gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; URL.revokeObjectURL(made.current); made.current = ""; }; }, []);
  const get = async () => {
    if (made.current || busy) return made.current;
    setBusy(true); setErr("");
    try {
      const blob = await api.inboxFile(id);
      if (gone.current) return "";
      made.current = URL.createObjectURL(blob); setUrl(made.current);
    } catch (e) { if (!gone.current) setErr(errorText(e)); } finally { if (!gone.current) setBusy(false); }
    return made.current;
  };
  return { url, busy, err, get };
}

function File({ m }: { m: InboxMessage }) {
  const { url, busy, err, get } = useFile(m.id);
  const [big, setBig] = useState(false), [broken, setBroken] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const picture = m.type === "image" || m.type === "sticker", label = messageLabel(m.type, "");
  // Fotoğraf görünür olunca iner; yeri baştan ayrıldığı için yazışma kaymaz
  useEffect(() => {
    if (!picture) return;
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { eye.disconnect(); get(); } }, { rootMargin: "300px" });
    eye.observe(holder.current!);
    return () => eye.disconnect();
  }, []);
  const button = (icon: ReactNode, name: string, run: () => void) => <button className="btn-ghost max-w-full !min-h-[44px] !px-3 !py-2" disabled={busy} onClick={run}>{busy ? <Loader2 size={18} className="shrink-0 animate-spin" /> : icon}<span className="min-w-0 truncate">{name}</span></button>;
  const save = async () => {
    const href = await get(); if (!href) return;
    const a = document.createElement("a"); a.href = href; a.download = m.name || "belge"; a.click();
  };
  const problem = (err || broken) && <p role="alert" className="text-sm font-medium">{err || "Bu dosya burada açılamıyor; telefondan bakın."}</p>;

  if (picture) return (
    <div ref={holder}>
      {url && !broken ? <button className="block" onClick={() => setBig(true)} aria-label={`${label}, büyüt`}><img src={url} alt={m.text || label} onError={() => setBroken(true)} className={m.type === "sticker" ? "h-32 w-32 object-contain" : "h-56 w-64 max-w-full rounded-xl object-cover"} /></button>
        : <div className={`flex items-center justify-center rounded-xl bg-espresso/10 p-3 text-center dark:bg-cream/10 ${m.type === "sticker" ? "h-32 w-32" : "h-56 w-64 max-w-full"}`}>{problem || <Loader2 className="animate-spin" aria-label="Fotoğraf alınıyor" />}</div>}
      {err && <button className="mt-1 text-sm underline underline-offset-4" onClick={get}>Yeniden dene</button>}
      {big && <Modal title={label} onClose={() => setBig(false)}><img src={url} alt={m.text || label} className="mx-auto max-h-[70vh] rounded-xl object-contain" /></Modal>}
    </div>
  );
  if (m.type === "audio") return <div className="space-y-1">{url && !broken ? <audio src={url} controls autoPlay onError={() => setBroken(true)} className="w-72 max-w-full" /> : !broken && button(<Play size={18} />, "Ses kaydını dinle", get)}{problem}</div>;
  if (m.type === "video") return (
    <div className="space-y-1">{!broken && button(<Play size={18} />, "Videoyu aç", async () => { if (await get()) setBig(true); })}{problem}
      {big && <Modal title={label} onClose={() => setBig(false)}><video src={url} controls autoPlay onError={() => { setBroken(true); setBig(false); }} className="mx-auto max-h-[70vh] rounded-xl" /></Modal>}</div>
  );
  return (
    <div className="space-y-1"><p className="flex items-center gap-2 font-medium"><FileText size={18} className="shrink-0" /> <span className="min-w-0 [overflow-wrap:anywhere]">{m.name || label}</span></p>
      {SAFE_FILE.test(m.name) ? button(<Download size={18} />, "İndir", save) : <p className="text-sm">Bu dosya türü güvenlik için buradan indirilmez; telefondan bakın.</p>}{problem}</div>
  );
}
