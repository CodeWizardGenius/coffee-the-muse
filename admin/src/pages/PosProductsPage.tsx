import { useEffect, useRef, useState } from "react";
import { ImagePlus, Images, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { CategoryIcon, ProductPhoto } from "../components/ProductPhoto";
import { Field, Modal, Toggle } from "../components/ui";
import { ask } from "../lib/dialog";
import { toSquare } from "../lib/image";
import { has, parseTl, plain, tl } from "../lib/pos";
import { useAuth } from "../lib/auth";
import type { PosProduct, PosState, PosTable } from "../api/types";

type Filter = "all" | "out" | "nophoto";
const NEW = "\u0000yeni";

/** Kasadaki ürünler, fiyatlar, fotoğraflar ve masalar. Site menüsüne bağlı ürünün fiyatı ve durumu sitede de değişir. */
export function PosProductsPage() {
  const admin = useAuth().user?.role === "admin";
  const [state, setState] = useState<PosState | null>(null);
  const [tab, setTab] = useState<"products" | "tables">("products");
  const [cat, setCat] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [product, setProduct] = useState<PosProduct | "new" | null>(null);
  const [table, setTable] = useState<PosTable | "new" | null>(null);
  const [progress, setProgress] = useState("");
  const files = useRef<HTMLInputElement>(null);

  const load = () => api.pos<PosState>("state").then(setState).catch((e) => setErr(errorText(e)));
  useEffect(() => { load(); }, []);

  const stock = async (p: PosProduct) => {
    setErr(""); setMsg("");
    const set = (available: boolean) => setState((s) => s && { ...s, products: s.products.map((x) => (x.id === p.id ? { ...x, available } : x)) });
    set(!p.available);
    try { await api.pos("stock", { id: p.id, available: !p.available }); }
    catch (e) { set(p.available); setErr(`${p.name}: ${errorText(e)}`); }
  };

  /** Çok sayıda fotoğraf: dosya adı ürün adıyla aynı olanlar eşleşir. */
  const bulk = async (list: File[]) => {
    setErr(""); setMsg("");
    const byName = new Map(state!.products.map((p) => [plain(p.name), p]));
    const pairs = list.flatMap((f) => { const p = byName.get(plain(f.name.replace(/\.[^.]+$/, ""))); return p ? [{ f, p }] : []; });
    const unknown = list.filter((f) => !pairs.some((x) => x.f === f)).map((f) => f.name);
    if (!pairs.length) { setErr("Dosya adları hiçbir ürünle eşleşmedi. Dosyanın adı ürün adıyla aynı olmalı, örneğin \"Latte.jpg\"."); return; }
    const replaced = pairs.filter((x) => x.p.image).length;
    if (!(await ask(`${pairs.length} ürüne fotoğraf eklensin mi?${replaced ? `\n\n${replaced} ürünün şimdiki fotoğrafı değişecek.` : ""}${unknown.length ? `\n\nEşleşmeyen ${unknown.length} dosya atlanacak: ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? "…" : ""}` : ""}`, "Ekle"))) return;
    const failed: string[] = []; let done = 0;
    for (const { f, p } of pairs) {
      setProgress(`${++done} / ${pairs.length}`);
      try { await api.pos("image", { id: p.id, data: await toSquare(f) }); } catch { failed.push(p.name); }
    }
    setProgress(""); await load();
    if (failed.length) setErr(`${failed.length} fotoğraf eklenemedi: ${failed.slice(0, 8).join(", ")}`);
    if (pairs.length > failed.length) setMsg(`${pairs.length - failed.length} fotoğraf eklendi ✓`);
  };
  useEffect(() => { // yükleme sürerken güncelleme ya da sayfa değişimi yarıda kesmesin
    if (!progress) return;
    (window as any).__museDirty = true;
    return () => { (window as any).__museDirty = false; };
  }, [progress]);

  if (!state) return <p className="pt-6 text-base">{err || "Yükleniyor…"}</p>;
  const all = state.products;
  const cats = [...new Set(all.map((p) => p.category))];
  const pass = (p: PosProduct, f: Filter) => f === "all" || (f === "out" ? !p.available : !p.image);
  const match = (p: PosProduct) => pass(p, filter) && has(p.name, q);
  const inCat = cats.includes(cat) ? cat : "";
  const shown = cats.filter((c) => !inCat || c === inCat).map((c) => ({ c, items: all.filter((p) => p.category === c && match(p)) })).filter((x) => x.items.length);
  const chip = (on: boolean) => `flex min-h-[48px] items-center gap-2 rounded-xl px-4 font-semibold transition ${on ? "bg-caramel text-espresso" : "border border-espresso/20 hover:bg-espresso/5 dark:border-cream/25 dark:hover:bg-cream/10"}`;
  const areas = [...new Set(state.tables.map((t) => t.area))];

  return (
    <div className="space-y-6 pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto"><h1 className="text-4xl">Kasa Ürünleri</h1><p className="mt-1 opacity-80">Sipariş ekranındaki ürünler. Site menüsüne bağlı olanların fiyatı ve durumu sitede de hemen değişir.</p></div>
        {admin && tab === "products" && <>
          <button className="btn-ghost" disabled={!!progress} onClick={() => files.current?.click()} title="Dosya adı ürün adıyla aynı olmalı"><Images size={20} /> {progress ? `Yükleniyor ${progress}` : "Toplu fotoğraf"}</button>
          <input ref={files} type="file" accept="image/*" multiple hidden onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ""; if (list.length) bulk(list); }} />
          <button className="btn-primary" onClick={() => setProduct("new")}><Plus size={20} /> Yeni ürün</button></>}
        {admin && tab === "tables" && <button className="btn-primary" onClick={() => setTable("new")}><Plus size={20} /> Yeni masa</button>}
      </div>
      {admin && <div className="flex gap-6 border-b border-espresso/15 dark:border-cream/15">
        {([["products", `Ürünler (${all.length})`], ["tables", `Masalar (${state.tables.length})`]] as const).map(([k, label]) =>
          <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)} className={`-mb-px min-h-[48px] border-b-4 px-1 text-base font-semibold ${tab === k ? "border-caramel" : "border-transparent opacity-70 hover:opacity-100"}`}>{label}</button>)}
      </div>}
      {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}
      {msg && <p role="status" className="font-semibold text-green-700 dark:text-green-300">{msg}</p>}

      {tab === "products" ? <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[14rem] flex-1"><Search className="absolute left-4 top-1/2 -translate-y-1/2 opacity-50" size={20} />
            <input className="field pl-12" placeholder="Ürün ara…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {([["all", "Tümü"], ["out", "Tükenenler"], ["nophoto", "Fotoğrafsızlar"]] as [Filter, string][]).map(([f, label]) =>
            <button key={f} aria-pressed={filter === f} className={chip(filter === f)} onClick={() => setFilter(f)}>{label} <span className="opacity-70">{all.filter((p) => pass(p, f)).length}</span></button>)}
        </div>
        <div className="flex flex-wrap gap-2">
          <button aria-pressed={!inCat} className={chip(!inCat)} onClick={() => setCat("")}>Bütün kategoriler</button>
          {cats.map((c) => <button key={c} aria-pressed={c === inCat} className={chip(c === inCat)} onClick={() => setCat(c)}><CategoryIcon category={c} />{c}</button>)}
        </div>
        {shown.map(({ c, items }) => <section key={c}>
          <h2 className="mb-4 flex items-center gap-2 text-2xl"><CategoryIcon category={c} size={24} />{c} <span className="text-base opacity-60">{items.length} ürün</span></h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-4">
            {items.map((p) => <article key={p.id} className="flex flex-col overflow-hidden rounded-2xl border border-espresso/10 bg-white/70 dark:border-cream/15 dark:bg-white/5">
              <button disabled={!admin} onClick={() => setProduct(p)} aria-label={`${p.name} düzenle`} className="group relative block text-left">
                <ProductPhoto product={p} className={`aspect-[4/3] w-full ${p.available ? "" : "opacity-40 grayscale"}`} />
                {admin && <span className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full bg-espresso/80 text-cream group-hover:bg-caramel group-hover:text-espresso"><Pencil size={16} /></span>}
                <span className="block p-4 pb-2"><span className="line-clamp-2 min-h-[2.75em] font-semibold leading-snug">{p.name}</span><span className="mt-1 block text-base font-bold">{tl(p.price)}</span></span>
              </button>
              <button role="switch" aria-checked={p.available} aria-label={`${p.name} satışta`} onClick={() => stock(p)}
                className={`m-4 mt-auto min-h-[48px] rounded-xl font-semibold text-white ${p.available ? "bg-green-700 hover:bg-green-800" : "bg-red-700 hover:bg-red-800"}`}>{p.available ? "Var" : "Tükendi"}</button>
            </article>)}
          </div>
        </section>)}
        {!shown.length && <div className="card text-center"><p className="mb-4 text-base">{filter === "out" && !q ? "Tükenen ürün yok." : "Ürün bulunamadı."}</p>
          <button className="btn-ghost" onClick={() => { setQ(""); setFilter("all"); setCat(""); }}>Bütün ürünleri göster</button></div>}
      </> : areas.map((a) => <section key={a}><h2 className="mb-4 text-2xl">{a}</h2>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-4">
          {state.tables.filter((t) => t.area === a).map((t) => <button key={t.id} onClick={() => setTable(t)} aria-label={`${t.name} düzenle`} className="card flex items-center justify-between gap-2 text-left font-semibold hover:border-caramel">{t.name}<Pencil size={16} className="shrink-0 opacity-60" /></button>)}
        </div></section>)}

      {product && <ProductModal product={product === "new" ? null : product} category={inCat || cats[0] || ""} cats={cats} onClose={() => setProduct(null)} onDone={(text) => { setProduct(null); setErr(""); setMsg(text); load(); }} />}
      {table && <TableModal table={table === "new" ? null : table} areas={areas} onClose={() => setTable(null)} onDone={(text) => { setTable(null); setErr(""); setMsg(text); load(); }} />}
    </div>
  );
}

/** Var olanlardan seçme ya da yeni ad yazma */
function GroupField({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  const [fresh, setFresh] = useState(!options.length);
  return <><Field label={label}><select className="field" value={fresh ? NEW : value} onChange={(e) => { const isNew = e.target.value === NEW; setFresh(isNew); onChange(isNew ? "" : e.target.value); }}>
    {options.map((x) => <option key={x} value={x}>{x}</option>)}<option value={NEW}>+ Yeni ekle…</option></select></Field>
    {fresh && <Field label={`Yeni ${label.toLocaleLowerCase("tr")} adı`}><input className="field" autoFocus maxLength={40} value={value} onChange={(e) => onChange(e.target.value)} /></Field>}</>;
}

function ProductModal({ product, category, cats, onClose, onDone }: { product: PosProduct | null; category: string; cats: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [id, setId] = useState(product?.id); // yeni ürün kaydedilip fotoğrafı gidemezse yineleme ikinci ürün açmasın
  const [name, setName] = useState(product?.name ?? "");
  const [group, setGroup] = useState(product?.category ?? category);
  const [priceText, setPriceText] = useState(product ? String(product.price / 100).replace(".", ",") : "");
  const [stamp, setStamp] = useState<boolean | undefined>(product?.stamp); // yeni üründe boş: sunucu kategoriye göre karar verir
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined: değişmedi, null: kaldırılacak
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const price = parseTl(priceText);

  const pick = async (file?: File | null) => {
    if (!file) return;
    setErr("");
    try { setPhoto(await toSquare(file)); } catch { setErr("Fotoğraf okunamadı. JPG, PNG ya da WebP bir dosya seçin."); }
  };
  useEffect(() => { // kopyalanan fotoğraf Ctrl+V ile
    const h = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); pick(f); } };
    window.addEventListener("paste", h);
    return () => window.removeEventListener("paste", h);
  }, []);

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await api.pos<{ id: string }>("product", { id, name, category: group, price, stamp });
      setId(r.id);
      if (photo !== undefined) await api.pos("image", { id: r.id, data: photo });
      onDone(`${name.trim()} kaydedildi ✓`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  const remove = async () => {
    if (!(await ask(`"${product!.name}" kasadan silinsin mi?\n\nEski satışlar raporda kalır. Site menüsüne bağlıysa siteden de kalkar.`, "Sil"))) return;
    setBusy(true); setErr("");
    try { await api.pos("product", { id: product!.id, remove: true }); onDone(`${product!.name} silindi`); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  };

  const shownPhoto = "aspect-square w-full rounded-2xl";
  const hasPhoto = photo !== undefined ? !!photo : !!product?.image;
  return <Modal title={product ? "Ürünü düzenle" : "Yeni ürün"} onClose={onClose}>
    <form className="grid gap-6 sm:grid-cols-[14rem_minmax(0,1fr)]" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="space-y-2" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
        <button type="button" onClick={() => input.current?.click()} aria-label="Fotoğraf seç" className={`block w-full rounded-2xl ${over ? "ring-4 ring-caramel" : ""}`}>
          {photo ? <img src={`data:image/webp;base64,${photo}`} alt="" className={shownPhoto} /> : <ProductPhoto product={{ category: group, image: photo === null ? "" : product?.image }} className={shownPhoto} />}
        </button>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className="btn-ghost w-full !px-2" onClick={() => input.current?.click()}><ImagePlus size={18} /> {hasPhoto ? "Fotoğrafı değiştir" : "Fotoğraf ekle"}</button>
        {hasPhoto && <button type="button" className="min-h-[48px] w-full underline opacity-80" onClick={() => setPhoto(null)}>Fotoğrafı kaldır</button>}
        <p className="text-sm opacity-70">Buraya sürükleyebilir ya da Ctrl+V ile yapıştırabilirsiniz.</p>
      </div>
      <div className="space-y-4">
        <Field label="Ürün adı"><input className="field" autoFocus={!product} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Fiyat (₺)"><input className="field" inputMode="decimal" value={priceText} onChange={(e) => setPriceText(e.target.value)} /></Field>
        {priceText.trim() && price === null && <p className="text-red-600 dark:text-red-400">Fiyatı 120 ya da 12,50 gibi yazın.</p>}
        <GroupField label="Kategori" options={cats} value={group} onChange={setGroup} />
        <Toggle label="Muse Kart damgası kazandırır" checked={stamp ?? /^(Soğuk )?Kahveler$/.test(group)} onChange={setStamp} />
        {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}
        <div className="flex flex-wrap gap-2 pt-2">
          <button className="btn-primary flex-1" disabled={busy || !name.trim() || !group.trim() || price === null}>{busy ? "Kaydediliyor…" : "Kaydet"}</button>
          {product && <button type="button" className="btn-ghost" disabled={busy} onClick={remove}><Trash2 size={18} /> Sil</button>}
        </div>
      </div>
    </form>
  </Modal>;
}

function TableModal({ table, areas, onClose, onDone }: { table: PosTable | null; areas: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [name, setName] = useState(table?.name ?? "");
  const [area, setArea] = useState(table?.area ?? areas[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (body: object, text: string) => {
    setBusy(true); setErr("");
    try { await api.pos("table", { id: table?.id, ...body }); onDone(text); } catch (e) { setErr(errorText(e)); setBusy(false); }
  };
  return <Modal title={table ? "Masayı düzenle" : "Yeni masa"} onClose={onClose}>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run({ name, area }, `${name.trim()} kaydedildi ✓`); }}>
      <Field label="Masa adı"><input className="field" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <GroupField label="Bölüm" options={areas} value={area} onChange={setArea} />
      {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}
      <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy || !name.trim() || !area.trim()}>Kaydet</button>
        {table && <button type="button" className="btn-ghost" disabled={busy} onClick={async () => { if (await ask(`"${table.name}" silinsin mi?`, "Sil")) run({ remove: true }, `${table.name} silindi`); }}><Trash2 size={18} /> Sil</button>}</div>
    </form>
  </Modal>;
}
