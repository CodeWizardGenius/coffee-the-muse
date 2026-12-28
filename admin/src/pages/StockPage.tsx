import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Coffee, SearchX } from "lucide-react";
import { api, errorText, fetchSiteJson } from "../api/client";
import { Chip, Empty, Loading, Notice, PageHead, SearchBox } from "../components/ui";
import { Thumb } from "../components/Thumb";
import { has } from "../lib/pos";
import { onSite, tillOf, withTill } from "../lib/menu";
import { useTill } from "../lib/till";
import type { MenuDoc, MenuItem } from "../api/types";

const isOut = (i: { available?: boolean }) => i.available === false;

/** Sade ekran: her ürün için tek dokunuşla VAR / TÜKENDİ. Dokunduğunuz anda sitede de değişir. Kasaya bağlı ürünün durumu kasada tutulur. */
export function StockPage() {
  const [menu, setMenu] = useState<MenuDoc | null>(null); // ekranda görünen
  const live = useRef<MenuDoc | null>(null); // sitede yayında olan
  const draft = useRef<MenuDoc | null>(null); // Site Menüsü'nde yarım kalan taslak: yayınlanmaz, korunur
  const queue = useRef<Promise<unknown>>(Promise.resolve()); // hızlı dokunuşlar sırayla gider
  const pending = useRef(0);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [onlyOut, setOnlyOut] = useState(false);
  const { state: pos, err: posErr, refresh: refreshTill } = useTill();
  const [sent, setSent] = useState<Record<string, boolean>>({}); // kasadan yanıtı beklenen dokunuşlar
  useEffect(() => setSent({}), [pos?.products]);
  const view = useMemo(() => menu && withTill(menu, tillOf(pos?.products.map((p) => (p.id in sent ? { ...p, available: sent[p.id] } : p)))), [menu, pos?.products, sent]);
  const waiting = !pos && !!menu?.items.some((i) => i.posId); // kasa okunmadan durum bilinmez

  /** Sunucudaki son hâli alır; böylece başka bilgisayarda yapılan fiyat değişikliği ezilmez. */
  const refresh = async () => {
    const { data, stale } = await api.getContent<MenuDoc>("menu");
    if (stale && live.current) return; // bağlantı yok: burada yapılan son hâlden devam
    const rec = data.content;
    if (rec || !live.current) {
      live.current = rec?.published ?? (await fetchSiteJson<MenuDoc>("menu"));
      draft.current = rec?.draft && rec.status !== "published" ? rec.draft : null;
    }
  };
  const load = () => refresh().then(() => setMenu(live.current));
  useEffect(() => { load().catch((e) => setErr(errorText(e))); }, []);

  const toggleTill = async ({ posId, name, ...i }: MenuItem) => {
    const available = isOut(i);
    setSent((s) => ({ ...s, [posId!]: available })); setErr(""); setMsg("");
    try { await api.pos("stock", { id: posId, available }); setMsg(`${name}: kasada ve sitede ${available ? "VAR" : "TÜKENDİ"} ✓`); }
    catch (e) { setSent(({ [posId!]: _, ...rest }) => rest); setErr(`${name} değiştirilemedi. ${errorText(e)}`); }
    refreshTill();
  };
  const toggle = (id: string) => {
    if (!menu) return;
    const available = isOut(menu.items.find((i) => i.id === id)!);
    const apply = (m: MenuDoc): MenuDoc => ({ ...m, items: m.items.map((i) => (i.id === id ? { ...i, available } : i)) });
    setMenu(apply(menu)); setErr(""); setMsg("");
    pending.current++;
    queue.current = queue.current.then(() => send(apply, menu.items.find((i) => i.id === id)!.name, available));
  };
  const send = async (apply: (m: MenuDoc) => MenuDoc, name: string, available: boolean) => {
    let failed = false;
    try {
      await refresh();
      const next = apply(live.current!), kept = draft.current && apply(draft.current);
      const r: any = await api.publish("menu", next);
      live.current = next; draft.current = kept;
      if (kept) {
        try { await api.saveDraft("menu", kept); }
        catch { setErr("Sitede değişti ama Site Menüsü'ndeki taslak geri yazılamadı. Bu sayfadan çıkmadan bir ürüne yeniden dokunun."); return; }
      }
      setMsg(r?.queued ? "İnternet yok. Bağlantı gelince kaydedilecek." : `${name}: sitede ${available ? "VAR" : "TÜKENDİ"} ✓`);
    } catch (e) { failed = true; setErr(`${name} değiştirilemedi. ${errorText(e)}`); }
    finally {
      pending.current--;
      // Sıra bitince ekran gerçek durumu gösterir; başarısız dokunuş geri döner
      if (!pending.current) { if (failed) await refresh().catch(() => {}); if (!pending.current) setMenu(live.current); }
    }
  };

  const cats = [...(menu?.categories ?? [])].sort((a, b) => a.order - b.order);
  const listed = view ? onSite(view) : [];
  const out = listed.filter(isOut).length;
  const shown = cats.filter((c) => !cat || q.trim() || c.id === cat).map((c) => ({ c, items: listed.filter((i) => i.category === c.id && (!onlyOut || isOut(i)) && has(i.name, q)) })).filter((x) => x.items.length);
  return (
    <div className="space-y-5 pt-6">
      <PageHead title="Var / Tükendi" sub={<>Biten ürüne dokunun, internet sitesinde anında <b>Tükendi</b> olur. Kasaya bağlı ürün kasada da tükenir.</>} />
      {(!menu ? !err : waiting && !posErr) && <Loading />}
      {!menu && err && <Notice error>{err}</Notice>}
      {waiting && posErr && <Notice error>Kasa okunamadı. {posErr}</Notice>}
      {menu && !waiting && <>
        <div className="sticky top-0 z-10 -mx-2 space-y-3 bg-cream/95 px-2 py-2 backdrop-blur dark:bg-espresso/95">
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={q} onChange={setQ} placeholder="Ürün ara…" />
            <Chip on={!onlyOut} onClick={() => setOnlyOut(false)} count={listed.length}>Tümü</Chip>
            <Chip on={onlyOut} onClick={() => setOnlyOut(true)} count={out}>Tükenenler</Chip>
          </div>
          <div className="flex flex-wrap gap-2"><Chip on={!cat} onClick={() => setCat("")}>Bütün kategoriler</Chip>{cats.filter((c) => listed.some((i) => i.category === c.id)).map((c) => <Chip key={c.id} on={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</Chip>)}</div>
          {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
        </div>
        {shown.map(({ c, items }) => (
          <section key={c.id}>
            <h2 className="mb-3 text-2xl">{c.name}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(19rem,1fr))] gap-3">
              {items.map((i) => (
                <button key={i.id} onClick={() => (i.posId ? toggleTill(i) : toggle(i.id))} aria-pressed={!isOut(i)} aria-label={`${i.name}: ${isOut(i) ? "tükendi" : "var"}`}
                  className={`flex min-h-[80px] items-center gap-3 rounded-2xl border-2 p-2.5 pr-3 text-left transition ${isOut(i) ? "border-red-700 bg-red-700/10 dark:border-red-500" : "border-transparent bg-white/70 hover:border-caramel dark:bg-white/5"}`}>
                  <Thumb src={i.image} icon={Coffee} className={`h-14 w-14 ${isOut(i) ? "opacity-50 grayscale" : ""}`} />
                  <span className="min-w-0 flex-1 text-[1.05rem] font-semibold leading-snug">{i.name}</span>
                  <span className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${isOut(i) ? "bg-red-700 text-white" : "bg-green-200 text-green-950"}`}>{isOut(i) ? "TÜKENDİ" : "VAR"}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!shown.length && (!listed.length ? <Empty icon={Coffee} title="Henüz ürün yok" text={<>Ürünleri <Link className="underline" to="/menu">Site Menüsü</Link> sayfasından ekleyin.</>} />
          : onlyOut && !out ? <Empty icon={CheckCircle2} title="Tükenen ürün yok" text="Bütün ürünler sitede VAR görünüyor." />
          : <Empty icon={SearchX} title="Ürün bulunamadı"><button className="btn-ghost" onClick={() => { setQ(""); setCat(""); setOnlyOut(false); }}>Bütün ürünleri göster</button></Empty>)}
      </>}
    </div>
  );
}
