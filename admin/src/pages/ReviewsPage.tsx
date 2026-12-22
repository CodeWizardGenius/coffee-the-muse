import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, ExternalLink, Flag, Loader2, MessageSquare, Pencil, Play, RefreshCw, Search, Send, Star, Trash2 } from "lucide-react";
import { ask as askUser } from "../lib/dialog";
import { api, errorText } from "../api/client";
import { Modal, fmtDate } from "../components/ui";
import type { GReview } from "../api/types";

type Data = { rating: number | null; count: number | null; reviews: GReview[] };
type Filter = "waiting" | "replied" | "all";
type Sort = "new" | "old" | "low" | "high";

const MAX_REPLY = 4000;
const DRAFTS_KEY = "muse-review-drafts";
// Google'ın yorum bildirme / kaldırma talebi aracı
const REPORT_URL = "https://support.google.com/business/workflow/9945796";

const TEMPLATES = [
  { label: "Teşekkür", good: true, text: "Güzel yorumunuz için çok teşekkür ederiz! Sizi tekrar aramızda görmekten mutluluk duyarız ☕" },
  { label: "Kısa teşekkür", good: true, text: "Teşekkür ederiz, afiyet olsun! Yine bekleriz." },
  { label: "Özür", good: false, text: "Değerli geri bildiriminiz için teşekkür ederiz. Yaşadığınız olumsuzluk için özür dileriz; sizi tekrar ağırlamak isteriz." },
  { label: "İletişime davet", good: false, text: "Geri bildiriminiz için teşekkür ederiz. Yaşadığınız sorunu dinlemek ve düzeltmek isteriz; bize telefonla veya kafemizde ulaşabilirsiniz." }
];

const VIOLATIONS: Record<string, string> = {
  PERSONAL_INFO: "kişisel bilgi içeriyor", PRIVACY: "kişisel bilgi içeriyor",
  ADVERTISING_AND_SOLICITATION: "reklam içeriyor", OFF_TOPIC: "konu dışı",
  OFFENSIVE: "saldırgan ifade içeriyor", HARASSMENT: "taciz veya tehdit içeriyor", HATE_SPEECH: "nefret söylemi içeriyor",
  OBSCENITY_AND_PROFANITY: "küfür içeriyor", REPETITIVE: "tekrar eden içerik", GIBBERISH_AND_REPETITIVE: "anlamsız veya tekrar eden içerik",
  UNCLEAR: "anlaşılmayan içerik", MODERATION_ERROR: "Google tarafında hata oluştu"
};

const needsReply = (r: GReview) => !r.reply || r.reply.state === "rejected";
const timeOf = (r: GReview) => Date.parse(r.time) || 0;
const fold = (s: string) => s.toLocaleLowerCase("tr");

const rtf = new Intl.RelativeTimeFormat("tr", { numeric: "auto" });
const relative = (iso: string) => {
  const t = Date.parse(iso); if (!t) return "";
  const days = Math.round((t - Date.now()) / 86400000);
  if (days > -7) return rtf.format(days, "day");
  if (days > -30) return rtf.format(Math.round(days / 7), "week");
  if (days > -365) return rtf.format(Math.round(days / 30), "month");
  return rtf.format(Math.round(days / 365), "year");
};

const readDrafts = (): Record<string, string> => {
  try { return JSON.parse(sessionStorage.getItem(DRAFTS_KEY) || "{}"); } catch { return {}; }
};

const Stars = ({ n, size = 16 }: { n: number; size?: number }) => (
  <span className="flex shrink-0 text-caramel" role="img" aria-label={`5 üzerinden ${n} yıldız`}>
    {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={size} fill={i <= n ? "currentColor" : "none"} className={i <= n ? "" : "opacity-40"} />)}
  </span>
);

const Avatar = ({ r, big }: { r: GReview; big?: boolean }) => {
  const [broken, setBroken] = useState(false);
  const size = big ? "h-12 w-12 text-lg" : "h-10 w-10";
  return r.photo && !broken
    ? <img src={r.photo} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${size} shrink-0 rounded-full object-cover`} />
    : <span aria-hidden className={`${size} flex shrink-0 items-center justify-center rounded-full bg-caramel/25 font-semibold`}>{r.author.charAt(0).toLocaleUpperCase("tr")}</span>;
};

const Status = ({ r }: { r: GReview }) => {
  const [text, cls, Icon] = !r.reply ? ["Cevap bekliyor", "bg-amber-200 text-amber-950", Clock] as const
    : r.reply.state === "rejected" ? ["Google reddetti", "bg-red-700 text-white", AlertTriangle] as const
    : r.reply.state === "pending" ? ["Google inceliyor", "bg-sky-200 text-sky-950", Clock] as const
    : ["Cevaplandı", "bg-green-200 text-green-950", CheckCircle2] as const;
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}><Icon size={12} /> {text}</span>;
};

export function ReviewsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [stars, setStars] = useState(0);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [selected, setSelected] = useState("");
  const [narrowDetail, setNarrowDetail] = useState(false); // dar pencerede liste yerine ayrıntı
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>(readDrafts);
  const [ask, setAsk] = useState<{ kind: "send" | "delete"; review: GReview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogErr, setDialogErr] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  const load = async () => {
    setLoading(true); setErr("");
    try { setData(await api.reviews()); } catch (e) { setErr(errorText(e)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  // Yarım kalan cevaplar başka sekmeye geçince kaybolmasın
  useEffect(() => { sessionStorage.setItem(DRAFTS_KEY, JSON.stringify(drafts)); }, [drafts]);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 6000); return () => clearTimeout(t); }, [msg]);

  const all = data?.reviews ?? [];
  const waiting = all.filter(needsReply).length;
  const counts: Record<Filter, number> = { waiting, replied: all.length - waiting, all: all.length };

  const list = useMemo(() => {
    const needle = fold(q.trim());
    const out = all.filter((r) =>
      (filter === "all" || needsReply(r) === (filter === "waiting")) &&
      (!stars || r.rating === stars) &&
      (!needle || fold(`${r.author} ${r.text} ${r.reply?.text ?? ""}`).includes(needle)));
    return out.sort((a, b) =>
      sort === "old" ? timeOf(a) - timeOf(b)
      : sort === "low" ? a.rating - b.rating || timeOf(b) - timeOf(a)
      : sort === "high" ? b.rating - a.rating || timeOf(b) - timeOf(a)
      : timeOf(b) - timeOf(a));
  }, [data, filter, stars, q, sort]);

  const current = list.find((r) => r.id === selected) ?? list[0];
  const currentId = current?.id ?? "";
  useEffect(() => { setEditing(false); }, [currentId]);

  const draft = drafts[currentId] ?? "";
  const setDraft = (id: string, text: string) => setDrafts((d) => {
    const next = { ...d }; if (text) next[id] = text; else delete next[id]; return next;
  });
  const patchReply = (id: string, reply: GReview["reply"]) =>
    setData((d) => d && { ...d, reviews: d.reviews.map((r) => (r.id === id ? { ...r, reply } : r)) });

  const open = (id: string) => { setSelected(id); setNarrowDetail(true); };
  const startEdit = (r: GReview) => {
    if (!drafts[r.id]) setDraft(r.id, r.reply?.text ?? "");
    setEditing(true); setTimeout(() => box.current?.focus());
  };
  const useTemplate = async (r: GReview, text: string) => {
    if (draft.trim() && !TEMPLATES.some((t) => draft.endsWith(t.text)) && !(await askUser("Yazdığınız metnin yerine hazır cevap konsun mu?", "Değiştir"))) return;
    const first = r.author === "Google kullanıcısı" ? "" : r.author.trim().split(/\s+/)[0];
    setDraft(r.id, `Merhaba${first ? ` ${first}` : ""}! ${text}`);
    box.current?.focus();
  };
  const askFor = (kind: "send" | "delete", review: GReview) => { setDialogErr(""); setAsk({ kind, review }); };

  const confirm = async () => {
    if (!ask || busy) return;
    const { kind, review } = ask;
    setBusy(true); setDialogErr("");
    try {
      if (kind === "send") {
        const text = (drafts[review.id] || "").trim();
        const at = list.findIndex((r) => r.id === review.id);
        const next = filter === "waiting" ? list[at + 1] ?? list[at - 1] : review;
        await api.reply(review.id, text);
        patchReply(review.id, { text, time: new Date().toISOString(), state: "pending" });
        setDraft(review.id, ""); setEditing(false);
        setSelected(next?.id ?? "");
        setMsg("Cevabınız Google'a gönderildi. Google kısa bir incelemeden sonra yayınlar.");
      } else {
        const old = review.reply?.text ?? "";
        await api.deleteReply(review.id);
        patchReply(review.id, null);
        setDraft(review.id, old); setEditing(false); setSelected(review.id);
        if (filter === "replied") setFilter("all");
        setMsg("Cevap Google'dan silindi. Metni, isterseniz düzeltip yeniden göndermeniz için kutuda duruyor.");
      }
      setAsk(null);
    } catch (e) { setDialogErr(errorText(e)); } finally { setBusy(false); }
  };

  const clearFilters = () => { setStars(0); setQ(""); setFilter("all"); };
  const composing = !!current && (!current.reply || editing);

  return (
    <div className="space-y-4 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">Google yorumları</h1>
        <button className="btn-ghost ml-auto" onClick={load} disabled={loading}><RefreshCw size={18} className={loading ? "animate-spin" : ""} /> Yenile</button>
      </div>

      {err && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-red-700 px-4 py-3 font-medium text-white"><AlertTriangle size={20} /> {err}</div>}
      <div aria-live="polite">{msg && <div className="flex items-center gap-3 rounded-xl bg-green-200 px-4 py-3 font-medium text-green-950"><CheckCircle2 size={20} className="shrink-0" /> {msg}</div>}</div>

      {!data && loading && <div className="card flex items-center gap-3"><Loader2 className="animate-spin" /> Yorumlar Google'dan alınıyor…</div>}

      {data && <>
        <section className="card flex flex-wrap items-center gap-x-10 gap-y-4 !py-4" aria-label="Özet">
          <div className="flex items-center gap-3">
            <span className="font-serif text-5xl">{data.rating ? data.rating.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "–"}</span>
            <div><Stars n={Math.round(data.rating ?? 0)} size={18} /><div className="mt-1 text-sm opacity-70">{data.count ?? all.length} yorum</div></div>
          </div>
          <div className="min-w-[260px] max-w-md flex-1">
            {[5, 4, 3, 2, 1].map((n) => {
              const c = all.filter((r) => r.rating === n).length;
              return (
                <button key={n} aria-pressed={stars === n} title={`Yalnızca ${n} yıldızlıları göster`}
                  onClick={() => { setStars(stars === n ? 0 : n); if (stars !== n) setFilter("all"); }}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-caramel/15 ${stars === n ? "bg-caramel/25 font-semibold" : ""}`}>
                  <span className="w-3">{n}</span><Star size={12} fill="currentColor" className="text-caramel" />
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-espresso/10 dark:bg-cream/15"><span className="block h-full rounded-full bg-caramel" style={{ width: `${all.length ? (c / all.length) * 100 : 0}%` }} /></span>
                  <span className="w-8 text-right tabular-nums">{c}</span>
                </button>
              );
            })}
          </div>
          <div><div className="font-serif text-3xl">{all.length ? `%${Math.round((counts.replied / all.length) * 100)}` : "–"}</div><div className="text-sm opacity-70">cevaplanma oranı</div></div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-xl bg-espresso/10 p-1 dark:bg-cream/10" role="group" aria-label="Yorum durumu">
            {([["all", "Hepsi"], ["waiting", "Bekleyen"], ["replied", "Cevaplanan"]] as const).map(([key, label]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setNarrowDetail(false); }}
                className={`min-h-[40px] rounded-lg px-4 font-medium ${filter === key ? "bg-caramel text-espresso" : "hover:bg-espresso/5 dark:hover:bg-cream/10"}`}>
                {label} <span className="tabular-nums opacity-80">{counts[key]}</span>
              </button>
            ))}
          </div>
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-3.5 opacity-50" size={20} />
            <input className="field !pl-10" aria-label="Yorumlarda ara" placeholder="İsim veya yorumda ara…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="field !w-auto dark:!bg-espresso" aria-label="Sıralama" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="new">En yeni</option><option value="old">En eski</option><option value="low">En düşük puan</option><option value="high">En yüksek puan</option>
          </select>
          {stars > 0 && <button className="btn-ghost" onClick={() => setStars(0)}>{stars} yıldız ✕</button>}
        </div>

        {!list.length ? (
          <div className="card flex flex-col items-center gap-3 py-12 text-center">
            <MessageSquare size={36} className="text-caramel" />
            {filter === "waiting" && !stars && !q.trim()
              ? <p className="text-lg">Cevap bekleyen yorum yok.</p>
              : <p className="text-lg">Bu seçimlere uyan yorum yok.</p>}
            {filter !== "all" || stars || q ? <button className="btn-ghost" onClick={clearFilters}>Bütün yorumları göster</button> : null}
          </div>
        ) : (
          <div className="grid gap-4 lg:h-[calc(100vh-200px)] lg:min-h-[480px] lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
            <ul className={`card !p-2 lg:block lg:overflow-auto ${narrowDetail ? "hidden" : ""}`} aria-label="Yorumlar">
              {list.map((r) => (
                <li key={r.id}>
                  <button onClick={() => open(r.id)} aria-current={r.id === currentId}
                    className={`flex w-full gap-3 rounded-xl p-3 text-left ${r.id === currentId ? "bg-caramel/25" : "hover:bg-espresso/5 dark:hover:bg-cream/10"}`}>
                    <Avatar r={r} />
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="flex items-baseline gap-2"><b className="truncate">{r.author}</b><span className="ml-auto shrink-0 text-xs opacity-70">{relative(r.time)}</span></span>
                      <span className="flex items-center justify-between gap-2"><Stars n={r.rating} size={13} />
                        {drafts[r.id] ? <span className="text-xs font-semibold">Taslak var</span> : <Status r={r} />}</span>
                      <span className="line-clamp-2 text-sm opacity-80">{r.text || "Yazısız puan"}</span>
                    </span>
                  </button>
                </li>
              ))}
              {data.count !== null && all.length < data.count && <li className="p-3 text-sm opacity-70">Son {all.length} yorum yüklendi (toplam {data.count}).</li>}
            </ul>

            {current && (
              <article className={`card flex-col gap-5 lg:flex lg:overflow-auto ${narrowDetail ? "flex" : "hidden"}`}>
                <button className="btn-ghost self-start lg:hidden" onClick={() => setNarrowDetail(false)}><ArrowLeft size={18} /> Listeye dön</button>
                <header className="flex flex-wrap items-center gap-3">
                  <Avatar r={current} big />
                  <div className="min-w-0 flex-1"><h2 className="truncate text-xl">{current.author}</h2>
                    <div className="flex flex-wrap items-center gap-2 text-sm"><Stars n={current.rating} /><span className="opacity-70">{timeOf(current) ? fmtDate(timeOf(current)) : ""}</span></div></div>
                  <Status r={current} />
                </header>

                {current.text ? <p className="max-w-[70ch] whitespace-pre-line break-words text-lg leading-relaxed">{current.text}</p> : <p className="italic opacity-70">Müşteri yalnızca puan vermiş, yazı eklememiş.</p>}
                {!!current.media?.length && (
                  <div className="flex flex-wrap gap-2">{current.media.map((m, n) => (
                    <a key={n} href={m.video || m.thumb} target="_blank" rel="noreferrer" className="relative" aria-label={m.video ? "Videoyu aç" : "Fotoğrafı aç"}>
                      <img src={m.thumb} alt="" referrerPolicy="no-referrer" className="h-24 w-24 rounded-xl object-cover" />
                      {m.video && <span className="absolute inset-0 m-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white"><Play size={18} /></span>}
                    </a>))}</div>
                )}

                {current.reply && !editing && (
                  <section className="rounded-xl bg-caramel/15 p-4">
                    <div className="mb-1 flex flex-wrap items-baseline gap-2 text-sm"><b>Sizin cevabınız</b><span className="opacity-70">{relative(current.reply.time)}</span></div>
                    <p className="max-w-[70ch] whitespace-pre-line break-words">{current.reply.text}</p>
                    {current.reply.state === "rejected" && <p className="mt-3 font-medium">Google bu cevabı yayınlamadı{VIOLATIONS[current.reply.violation ?? ""] ? `: ${VIOLATIONS[current.reply.violation ?? ""]}` : ""}. Metni düzenleyip yeniden gönderin.</p>}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button className="btn-ghost" onClick={() => startEdit(current)}><Pencil size={18} /> Düzenle</button>
                      <button className="btn-ghost" onClick={() => askFor("delete", current)}><Trash2 size={18} /> Cevabı sil</button>
                    </div>
                  </section>
                )}

                {composing && (
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium opacity-80">Hazır cevap:</span>
                      {[...TEMPLATES].sort((a, b) => Number(b.good === current.rating > 3) - Number(a.good === current.rating > 3)).map((t) => (
                        <button key={t.label} className="min-h-[36px] rounded-full border border-espresso/20 px-3 text-sm hover:bg-caramel/20 dark:border-cream/25" onClick={() => useTemplate(current, t.text)}>{t.label}</button>
                      ))}
                    </div>
                    <textarea ref={box} className="field block" rows={3} maxLength={MAX_REPLY} aria-label="Cevabınız" placeholder="Cevabınızı yazın…" value={draft}
                      onChange={(e) => setDraft(current.id, e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && draft.trim()) { e.preventDefault(); askFor("send", current); } }} />
                    <div className="flex flex-wrap items-center gap-3">
                      <button className="btn-primary" disabled={!draft.trim() || (editing && draft.trim() === current.reply?.text)} onClick={() => askFor("send", current)}><Send size={18} /> {editing ? "Cevabı güncelle" : "Google'a gönder"}</button>
                      {editing && <button className="btn-ghost" onClick={() => { setDraft(current.id, ""); setEditing(false); }}>Vazgeç</button>}
                      <span className="ml-auto text-sm tabular-nums opacity-70">{draft.length > 3000 ? `${draft.length} / ${MAX_REPLY}` : "Ctrl+Enter ile gönder"}</span>
                    </div>
                  </section>
                )}

                <footer className="mt-auto space-y-2 border-t border-espresso/10 pt-4 text-sm dark:border-cream/15">
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {current.url && <a className="inline-flex items-center gap-1.5 underline underline-offset-4" href={current.url} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Google'da aç</a>}
                    <a className="inline-flex items-center gap-1.5 underline underline-offset-4" href={REPORT_URL} target="_blank" rel="noreferrer"><Flag size={16} /> Yorumu Google'a bildir</a>
                  </div>
                  <p className="opacity-70">Müşteri yorumlarını işletmeler silemez. Kurallara aykırı bir yorumu bildirirseniz kaldırma kararını Google verir.</p>
                </footer>
              </article>
            )}
          </div>
        )}
      </>}

      {ask && (
        <Modal title={ask.kind === "delete" ? "Cevap silinsin mi?" : ask.review.reply ? "Cevap güncellensin mi?" : "Cevap gönderilsin mi?"} onClose={() => { if (!busy) setAsk(null); }}>
          <p>{ask.kind === "delete" ? `${ask.review.author} için yazdığınız cevap Google'dan kaldırılacak. Müşterinin yorumu kalır.` : `${ask.review.author} için yazdığınız bu cevabı Google'da herkes görecek:`}</p>
          <blockquote className="my-4 max-h-60 overflow-auto whitespace-pre-line break-words rounded-xl bg-caramel/15 p-4">{ask.kind === "delete" ? ask.review.reply?.text : (drafts[ask.review.id] || "").trim()}</blockquote>
          {dialogErr && <p role="alert" className="mb-4 rounded-xl bg-red-700 px-4 py-3 font-medium text-white">{dialogErr}</p>}
          <div className="flex justify-end gap-3">
            <button className="btn-ghost" disabled={busy} onClick={() => setAsk(null)}>Vazgeç</button>
            <button autoFocus={ask.kind === "send"} className={ask.kind === "delete" ? "btn-danger" : "btn-primary"} disabled={busy} onClick={confirm}>
              {busy && <Loader2 size={18} className="animate-spin" />}{ask.kind === "delete" ? "Cevabı sil" : ask.review.reply ? "Güncelle" : "Gönder"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
