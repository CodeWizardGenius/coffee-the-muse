import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Coffee, EyeOff, FolderOpen, Link2, Pencil, Percent, Plus, Printer, SearchX, Star, Store, Trash2, Wheat, X } from "lucide-react";
import { useContent } from "../lib/useContent";
import { ContentPage } from "../components/PublishBar";
import { Chip, Empty, Field, Modal, Notice, Pill, SearchBox, Tabs, Toggle } from "../components/ui";
import { ask, confirmDelete, tell } from "../lib/dialog";
import { toTrash } from "../lib/trash";
import { parseTl, tl } from "../lib/pos";
import { freeId, fromTill, isGone, missing, onSite, tillOf, withTill, type Till } from "../lib/menu";
import { useTill } from "../lib/till";
import { TillImport } from "../components/TillImport";
import { ImageField } from "../components/ImageField";
import { Thumb } from "../components/Thumb";
import type { Category, MenuDoc, MenuItem, PosProduct } from "../api/types";

const ALLERGENS: Record<string, string> = { sut: "Süt", gluten: "Gluten", yumurta: "Yumurta", kuruyemis: "Kuruyemiş" };
const SIZES = { Small: "Küçük", Medium: "Orta", Large: "Büyük" } as const;
const SIZE_KEYS = Object.keys(SIZES) as (keyof typeof SIZES)[];
const TAGS = ["Sıcak", "Soğuk", "Vegan", "Yeni", "Popüler"];
const MAX_FEATURED = 6;
const lira = (n: number) => `${n.toLocaleString("tr-TR")} ₺`;
const hasSizes = (i: MenuItem) => !!i.sizes?.some((z) => z.price);
const priceText = (i: MenuItem) => {
  const sizes = SIZE_KEYS.flatMap((s) => { const z = i.sizes?.find((x) => x.name === s); return z?.price ? [`${SIZES[s]} ${lira(z.price)}`] : []; });
  return sizes.join(" · ") || (i.price ? lira(i.price) : "");
};
const blank = (category: string): MenuItem => ({ id: "", category, name: "", price: null, available: true, tags: [], sizes: [] });
const EMPTY: MenuDoc = { categories: [], items: [] };
type Filter = "all" | "out" | "hidden" | "noprice" | "noallergen" | "loose" | "featured";
const FILTERS: Record<Filter, [string, (i: MenuItem) => boolean]> = {
  all: ["Tümü", () => true], out: ["Tükenenler", (i) => i.available === false], hidden: ["Gizlenenler", (i) => !!i.hidden], noprice: ["Fiyatı olmayanlar", (i) => !priceText(i)],
  noallergen: ["Alerjeni girilmeyenler", (i) => !i.allergens], loose: ["Kasaya bağlı olmayanlar", (i) => !i.posId], featured: ["Öne çıkanlar", (i) => !!i.featured]
};

export function MenuPage() {
  const c = useContent<MenuDoc>("menu", EMPTY, "menu");
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<"items" | "cats">("items");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [edit, setEdit] = useState<MenuItem | null>(null);
  const [catEdit, setCatEdit] = useState<Category | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [bulk, setBulk] = useState<"price" | "allergen" | null>(null);
  const [adding, setAdding] = useState(false);
  const { data } = c;
  const { state: pos, err: posErr } = useTill();
  const till = useMemo(() => tillOf(pos?.products), [pos?.products]);
  /** Ekranda görünen: bağlı ürünün fiyatı ve durumu kasadan. Kaydedilen her zaman `data`dır. */
  const items = useMemo(() => data.items.map((i) => fromTill(i, till)), [data.items, till]);
  const linked = data.items.some((i) => i.posId);
  const absent = pos && !c.loading && !c.failed ? missing(data, pos.products).length : 0;
  const cats = useMemo(() => [...data.categories].sort((a, b) => a.order - b.order), [data.categories]);

  // Arama kutusu ve Ctrl+N buraya ?urun=… ya da ?yeni=1 ile gelir
  useEffect(() => {
    if (c.loading || c.failed || ![...params].length) return;
    const id = params.get("urun"), item = data.items.find((i) => i.id === id);
    if (params.get("yeni")) setEdit(blank(cats[0]?.id ?? "")); else if (item) setEdit(item);
    setTab("items"); setParams({}, { replace: true });
  }, [params, c.loading, c.failed]);

  const lower = (s: string) => s.toLocaleLowerCase("tr");
  const match = (i: MenuItem) => FILTERS[filter][1](i) && lower(`${i.name} ${i.description || ""}`).includes(lower(q.trim()));
  const groups = [...cats, ...(data.items.some((i) => !cats.some((x) => x.id === i.category)) ? [{ id: "\u0000", name: "Kategorisi olmayanlar", order: 999 }] : [])]
    .filter((x) => !cat || x.id === cat)
    .map((x) => ({ x, items: items.filter((i) => (x.id === "\u0000" ? !cats.some((y) => y.id === i.category) : i.category === x.id) && match(i)) })).filter((g) => g.items.length);
  const shownIds = groups.flatMap((g) => g.items.map((i) => i.id));
  const picked = items.filter((i) => sel.includes(i.id));
  const own = picked.filter((i) => !i.posId).map((i) => i.id); // fiyatı ve durumu burada girilenler
  const openItem = (id: string) => setEdit(data.items.find((i) => i.id === id) ?? null);

  const patchMany = (ids: string[], p: Partial<MenuItem>) => c.update((d) => ({ ...d, items: d.items.map((i) => (ids.includes(i.id) ? { ...i, ...p } : i)) }));
  const saveItem = (item: MenuItem) => {
    const old = data.items.find((i) => i.id === item.id);
    if (item.featured && !old?.featured && data.items.filter((i) => i.featured).length >= MAX_FEATURED) { tell(`Ana sayfada en fazla ${MAX_FEATURED} ürün öne çıkarılabilir. Önce birini kapatın.`); return; }
    c.update({ ...data, items: old ? data.items.map((i) => (i.id === item.id ? item : i)) : [...data.items, item] });
    setEdit(null);
  };
  const delItem = async (i: MenuItem) => {
    if (!(await confirmDelete(i.name)) || !(await toTrash("menu", i.name, i))) return;
    // Bağlı ürün siteden silindiyse yeniden önerilmesin
    c.update((d) => ({ ...d, items: d.items.filter((x) => x.id !== i.id), ...(i.posId && { posSkip: [...(d.posSkip ?? []), i.posId] }) })); setSel((s) => s.filter((x) => x !== i.id)); setEdit(null);
  };
  const moveCat = (idx: number, d: number) => {
    const cs = [...cats]; const j = idx + d;
    if (j < 0 || j >= cs.length) return;
    [cs[idx], cs[j]] = [cs[j], cs[idx]];
    c.update({ ...data, categories: cs.map((x, n) => ({ ...x, order: n + 1 })) });
  };
  const delCat = async (x: Category) => {
    const n = data.items.filter((i) => i.category === x.id).length;
    if (n) { tell(`"${x.name}" içinde ${n} ürün var. Önce ürünleri başka kategoriye taşıyın: ürünleri işaretleyip alttaki "Kategoriye taşı"yı kullanın.`); return; }
    if (await ask(`"${x.name}" kategorisi silinsin mi?`, "Sil")) c.update((d) => ({ ...d, categories: d.categories.filter((y) => y.id !== x.id) }));
  };

  return (
    <ContentPage title="Site Menüsü" c={c} sub={linked ? "Kasaya bağlı ürünün fiyatı ve durumu kasadan gelir. Buradaki değişiklikler Yayınla'ya basınca siteye çıkar." : "İnternet sitesindeki menü. Değişiklikler Yayınla'ya basınca siteye çıkar."}>
      {createPortal(<section className="print-menu" aria-hidden="true">
        <header><h1>Menü</h1><img src="./logo.webp" alt="Coffee The Muse" /></header>
        {cats.map((x) => { const rows = onSite(withTill(data, till)).filter((i) => i.category === x.id && i.available !== false); return rows.length ? (
          <div key={x.id}><h2>{x.name}</h2>{rows.map((i) => <p key={i.id}><span><b>{i.name}</b>{i.description ? ` — ${i.description}` : ""}</span><span>{priceText(i)}</span></p>)}</div>
        ) : null; })}
      </section>, document.body)}

      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Tabs value={tab} onChange={setTab} items={[["items", `Ürünler (${data.items.length})`], ["cats", `Kategoriler (${cats.length})`]]} />
          <div className="flex flex-wrap gap-3">
            <button className="btn-ghost" onClick={() => window.print()}><Printer size={18} /> Yazdır / PDF</button>
            {tab === "items" && <button className="btn-ghost" disabled={!pos} onClick={() => setAdding(true)}><Store size={18} /> Kasadan ekle</button>}
            {tab === "items" ? <button className="btn-primary" onClick={() => setEdit(blank(cat || cats[0]?.id || ""))}><Plus size={20} /> Yeni ürün</button>
              : <button className="btn-primary" onClick={() => setCatEdit({ id: "", name: "", order: cats.length + 1 })}><Plus size={20} /> Yeni kategori</button>}
          </div>
        </div>

        {linked && !pos && posErr && <Notice error>Kasa okunamadı, bağlı ürünlerin fiyatı görünmüyor. {posErr}</Notice>}
        {tab === "items" && absent > 0 && <div className="card flex flex-wrap items-center gap-3 !border-caramel">
          <Store size={24} className="shrink-0" /><p className="min-w-0 flex-1"><b>Kasadaki {absent} ürün sitede yok.</b> {linked ? "Eklemek istemediklerinizin işaretini kaldırın, bir daha sorulmaz." : "Alırsanız fiyatlar kasadan gelir, iki yerde ayrı ayrı değiştirmeniz gerekmez."}</p>
          <button className="btn-primary" onClick={() => setAdding(true)}>Ürünlere bak</button></div>}

        {tab === "cats" ? <div className="card !py-2">
          <p className="py-2 opacity-70">Sitedeki sırayla görünür. Oklarla değiştirin.</p>
          {cats.map((x, n) => (
            <div key={x.id} className="flex items-center gap-2 border-t border-espresso/10 py-2 dark:border-cream/10">
              <button className="btn-ghost !px-3" disabled={!n} onClick={() => moveCat(n, -1)} aria-label={`${x.name} yukarı`}><ArrowUp size={18} /></button>
              <button className="btn-ghost !px-3" disabled={n === cats.length - 1} onClick={() => moveCat(n, 1)} aria-label={`${x.name} aşağı`}><ArrowDown size={18} /></button>
              <div className="min-w-0 flex-1 pl-2"><span className="flex flex-wrap items-center gap-2"><b>{x.name}</b>{x.hidden && <Pill tone="wait">Gizli</Pill>}</span><div className="truncate text-sm opacity-70">{data.items.filter((i) => i.category === x.id).length} ürün{x.description && ` · ${x.description}`}</div></div>
              <button className="btn-ghost !px-3" onClick={() => setCatEdit(x)} aria-label={`${x.name} düzenle`}><Pencil size={18} /></button>
              <button className="btn-ghost !px-3" onClick={() => delCat(x)} aria-label={`${x.name} sil`}><Trash2 size={18} /></button>
            </div>
          ))}
          {!cats.length && <Empty icon={FolderOpen} title="Henüz kategori yok" text="Ürün eklemeden önce bir kategori açın." />}
        </div> : <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={q} onChange={setQ} placeholder="Ürün ara…" />
            {(Object.keys(FILTERS) as Filter[]).filter((f) => f !== "loose" || linked).map((f) => <Chip key={f} on={filter === f} onClick={() => setFilter(f)} count={items.filter(FILTERS[f][1]).length}>{FILTERS[f][0]}</Chip>)}
          </div>
          <div className="flex flex-wrap gap-2"><Chip on={!cat} onClick={() => setCat("")}>Bütün kategoriler</Chip>{cats.map((x) => <Chip key={x.id} on={cat === x.id} onClick={() => setCat(x.id)}>{x.name}</Chip>)}</div>

          {groups.map(({ x, items }) => {
            const all = items.every((i) => sel.includes(i.id));
            return <section key={x.id} className="card !py-3">
              <div className="flex items-center gap-3 pb-2">
                <input type="checkbox" className="h-5 w-5 accent-[#C08552]" checked={all} onChange={() => setSel(all ? sel.filter((s) => !items.some((i) => i.id === s)) : [...new Set([...sel, ...items.map((i) => i.id)])])} aria-label={`${x.name}: hepsini seç`} />
                <h2 className="text-xl">{x.name}</h2>{x.hidden && <Pill tone="wait">Kategori gizli</Pill>}<span className="text-sm opacity-60">{items.length} ürün</span>
              </div>
              {items.map((i) => (
                <div key={i.id} className={`flex items-center gap-3 border-t border-espresso/10 py-2 dark:border-cream/10 ${sel.includes(i.id) ? "-mx-2 rounded-lg bg-caramel/15 px-2" : ""}`}>
                  <input type="checkbox" className="h-5 w-5 accent-[#C08552]" checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((s) => s !== i.id))} aria-label={`${i.name} seç`} />
                  <button className="flex min-w-0 flex-1 items-center gap-3 rounded-xl text-left hover:opacity-80" onClick={() => openItem(i.id)} aria-label={`${i.name} düzenle`}>
                    <Thumb src={i.image} icon={Coffee} className="h-12 w-12" />
                    <span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2"><b>{i.name}</b>{i.featured && <Star size={16} fill="currentColor" className="text-caramel" aria-label="Ana sayfada öne çıkıyor" />}{i.hidden && <Pill tone="wait">Gizli</Pill>}{isGone(i, till) ? <Pill tone="bad">Kasada silinmiş, sitede görünmez</Pill> : i.available === false && <Pill tone="bad">Tükendi</Pill>}</span>
                      <span className="block truncate text-sm opacity-70">{i.description || "Açıklama yok"}</span></span>
                  </button>
                  {i.posId ? <span className="flex shrink-0 items-center gap-1.5 px-2 font-semibold tabular-nums" title="Fiyat ve durum kasadan gelir"><Link2 size={16} className="opacity-60" aria-label="Kasaya bağlı" />{priceText(i) || "—"}</span>
                    : hasSizes(i) ? <button className="shrink-0 rounded-lg px-2 py-2 text-right text-sm font-semibold hover:bg-caramel/20" onClick={() => openItem(i.id)} title="Boy fiyatlarını düzenle">{priceText(i)}</button>
                    : <PriceInput name={i.name} value={i.price} onChange={(price) => patchMany([i.id], { price })} />}
                  {!i.posId && <Toggle checked={i.available !== false} onChange={(v) => patchMany([i.id], { available: v })} label={`${i.name} var`} hideLabel />}
                  <button className="btn-ghost !px-3" onClick={() => openItem(i.id)} aria-label={`${i.name} düzenle`}><Pencil size={18} /></button>
                </div>
              ))}
            </section>;
          })}
          {!groups.length && (data.items.length ? <Empty icon={SearchX} title="Ürün bulunamadı"><button className="btn-ghost" onClick={() => { setQ(""); setCat(""); setFilter("all"); }}>Bütün ürünleri göster</button></Empty>
            : <Empty icon={Coffee} title="Menüde henüz ürün yok"><button className="btn-primary" onClick={() => setEdit(blank(cats[0]?.id || ""))}><Plus size={20} /> İlk ürünü ekle</button></Empty>)}

          {picked.length > 0 && <div role="region" aria-label="Seçilen ürünler" className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-espresso p-3 text-cream shadow-2xl dark:border dark:border-cream/25">
            <b className="mr-auto pl-2">{picked.length} ürün seçildi</b>
            {shownIds.some((id) => !sel.includes(id)) && <button className="btn !min-h-[44px] !px-3 !py-2 hover:bg-white/10" onClick={() => setSel([...new Set([...sel, ...shownIds])])}>Görünenlerin hepsi</button>}
            {own.length === picked.length && <>
              <button className="btn-primary !min-h-[44px] !px-4 !py-2" onClick={() => setBulk("price")}><Percent size={18} /> Fiyatları değiştir</button>
              <button className="btn !min-h-[44px] border border-cream/30 !px-3 !py-2 hover:bg-white/10" onClick={() => { patchMany(sel, { available: false }); setSel([]); }}>Tükendi yap</button>
              <button className="btn !min-h-[44px] border border-cream/30 !px-3 !py-2 hover:bg-white/10" onClick={() => { patchMany(sel, { available: true }); setSel([]); }}>Var yap</button></>}
            <button className="btn !min-h-[44px] border border-cream/30 !px-3 !py-2 hover:bg-white/10" onClick={() => setBulk("allergen")}><Wheat size={18} /> Alerjen gir</button>
            {picked.some((i) => !i.hidden) && <button className="btn !min-h-[44px] border border-cream/30 !px-3 !py-2 hover:bg-white/10" onClick={() => { patchMany(sel, { hidden: true }); setSel([]); }}><EyeOff size={18} /> Gizle</button>}
            {picked.some((i) => i.hidden) && <button className="btn !min-h-[44px] border border-cream/30 !px-3 !py-2 hover:bg-white/10" onClick={() => { patchMany(sel, { hidden: undefined }); setSel([]); }}>Göster</button>}
            <select className="min-h-[44px] rounded-xl border border-cream/30 bg-espresso px-3 font-semibold" value="" aria-label="Kategoriye taşı" onChange={(e) => { patchMany(sel, { category: e.target.value }); setSel([]); }}><option value="" disabled>Kategoriye taşı…</option>{cats.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            <button className="btn !min-h-[44px] !px-3 !py-2 hover:bg-white/10" onClick={() => setSel([])} aria-label="Seçimi bırak"><X size={20} /></button>
          </div>}
        </>}
      </div>

      {edit && <ItemModal key={edit.id} item={edit} cats={cats} products={pos?.products ?? []} taken={data.items.flatMap((i) => (i.posId && i.id !== edit.id ? [i.posId] : []))} till={till} onClose={() => setEdit(null)} onDelete={() => delItem(edit)} onSave={(i) => saveItem(i.id ? i : { ...i, id: freeId(i.name, data.items) })} />}
      {catEdit && <CatModal cat={catEdit} onClose={() => setCatEdit(null)} onSave={(x) => {
        const nx = x.id ? x : { ...x, id: freeId(x.name, data.categories) };
        c.update({ ...data, categories: data.categories.some((y) => y.id === nx.id) ? data.categories.map((y) => (y.id === nx.id ? nx : y)) : [...data.categories, nx] });
        setCatEdit(null);
      }} />}
      {adding && pos && <TillImport menu={data} products={pos.products} onClose={() => setAdding(false)} onApply={(next) => { c.update(next); setAdding(false); setFilter("all"); setCat(""); setQ(""); }} />}
      {bulk === "allergen" && <AllergenModal count={picked.length} onClose={() => setBulk(null)} onApply={(allergens) => { patchMany(sel, { allergens }); setBulk(null); setSel([]); }} />}
      {bulk === "price" && <BulkModal items={picked} onClose={() => setBulk(null)} onApply={(next) => { const m = new Map(next.map((i) => [i.id, i])); c.update({ ...data, items: data.items.map((i) => m.get(i.id) ?? i) }); setBulk(null); setSel([]); }} />}
    </ContentPage>
  );
}

const fmtPrice = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));
const readPrice = (s: string) => { const k = parseTl(s); return k === null ? undefined : k / 100; };
/** Fiyat doğrudan listede yazılır. Geçersiz yazı kırmızı kalır ve kaydedilmez. */
function PriceInput({ name, value, onChange, className = "!w-28" }: { name: string; value: number | null; onChange: (v: number | null) => void; className?: string }) {
  const [text, setText] = useState(fmtPrice(value));
  const parsed = text.trim() ? readPrice(text) : null;
  useEffect(() => { if (parsed !== value) setText(fmtPrice(value)); }, [value]);
  return <span className="relative shrink-0"><input className={`field !min-h-[44px] !py-2 !pl-3 !pr-8 text-right font-semibold ${className} ${parsed === undefined ? "!border-red-600 text-red-600" : ""}`} inputMode="decimal" placeholder="Fiyat" aria-label={`${name} fiyatı`} aria-invalid={parsed === undefined} title={parsed === undefined ? "Yalnızca rakam yazın. Örnek: 120 ya da 120,50" : undefined}
    value={text} onFocus={(e) => e.target.select()} onBlur={() => { if (parsed === undefined) setText(fmtPrice(value)); }}
    onChange={(e) => { const t = e.target.value, v = t.trim() ? readPrice(t) : null; setText(t); if (v !== undefined && v !== value) onChange(v); }} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 opacity-60">₺</span></span>;
}

const ApplyHint = () => <p className="mr-auto text-sm opacity-70">Siteye çıkması için ardından <b>Yayınla</b>'ya basın.</p>;

function CatModal({ cat, onClose, onSave }: { cat: Category; onClose: () => void; onSave: (c: Category) => void }) {
  const [v, setV] = useState(cat);
  return <Modal title={cat.id ? "Kategoriyi düzenle" : "Yeni kategori"} onClose={onClose} footer={<><ApplyHint /><button form="cat-form" className="btn-primary" disabled={!v.name.trim()}>Tamam</button></>}>
    <form id="cat-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...v, name: v.name.trim() }); }}>
      <Field label="Ad"><input className="field" autoFocus required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="Açıklama (isteğe bağlı)"><textarea className="field" value={v.description || ""} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <Toggle label={v.hidden ? "Pasif: kategori ve içindeki ürünler sitede görünmez" : "Aktif: sitede görünür"} checked={!v.hidden} onChange={(on) => setV({ ...v, hidden: on ? undefined : true })} /></form></Modal>;
}

/** Hiçbiri seçili değilse bilgi girilmemiş sayılır; alerjeni gerçekten olmayan ürüne "Alerjen yok" denir. */
function Allergens({ value, onChange }: { value?: string[]; onChange: (v?: string[]) => void }) {
  const flip = (t: string) => { const next = value?.includes(t) ? value.filter((x) => x !== t) : [...(value ?? []), t]; onChange(next.length ? next : undefined); };
  return <div><span className="label">İçindeki alerjenler</span>
    <div className="flex flex-wrap gap-2">{Object.entries(ALLERGENS).map(([t, label]) => <PickChip key={t} on={!!value?.includes(t)} onClick={() => flip(t)}>{label}</PickChip>)}
      <PickChip on={value?.length === 0} onClick={() => onChange(value?.length === 0 ? undefined : [])}>Alerjen yok</PickChip></div>
    {!value && <p className="mt-1 text-sm opacity-70">Girilmedi: sitede "Alerjen için sorunuz" yazar, alerjen süzgecinde görünmez.</p>}</div>;
}

function AllergenModal({ count, onClose, onApply }: { count: number; onClose: () => void; onApply: (v?: string[]) => void }) {
  const [v, setV] = useState<string[]>();
  return <Modal title={`${count} ürünün alerjeni`} onClose={onClose} footer={<><ApplyHint /><button className="btn-primary" disabled={!v} onClick={() => onApply(v)}>Uygula</button></>}>
    <p className="mb-4">Seçtikleriniz bu ürünlerin hepsine yazılır, önceden girilenlerin yerine geçer. Emin olmadığınız ürünü boş bırakın.</p><Allergens value={v} onChange={setV} /></Modal>;
}

/** Kasadaki karşılığı seçilince fiyat, boylar ve durum kasadan gelir. */
function TillLink({ item, products, taken, onChange }: { item: MenuItem; products: PosProduct[]; taken: string[]; onChange: (p: Partial<MenuItem>) => void }) {
  const now = products.find((p) => p.id === item.posId), free = products.filter((p) => !taken.includes(p.id));
  return <Field label="Kasadaki karşılığı" hint={item.posId ? (now ? `Kasada ${tl(now.price)}, ${now.available ? "var" : "tükendi"}. Fiyat Kasa Ürünleri'nden, durum Var / Tükendi'den değişir.` : "Bu ürün kasadan silinmiş, sitede görünmez.") : "Seçerseniz fiyat ve tükendi bilgisi kasadan gelir."}>
    <select className="field" value={item.posId ?? ""} onChange={(e) => onChange(e.target.value ? { posId: e.target.value, sizes: [], available: true } : { posId: undefined, price: now ? now.price / 100 : null })}>
      <option value="">Kasaya bağlı değil</option>{item.posId && !now && <option value={item.posId}>Silinmiş ürün</option>}
      {[...new Set(free.map((p) => p.category))].map((g) => <optgroup key={g} label={g}>{free.filter((p) => p.category === g).map((p) => <option key={p.id} value={p.id}>{p.name} · {tl(p.price)}</option>)}</optgroup>)}
    </select></Field>;
}

function ItemModal({ item, cats, products, taken, till, onClose, onSave, onDelete }: { item: MenuItem; cats: Category[]; products: PosProduct[]; taken: string[]; till: Till | null; onClose: () => void; onSave: (i: MenuItem) => void; onDelete: () => void }) {
  const [v, setV] = useState<MenuItem>(item);
  const set = (p: Partial<MenuItem>) => setV((x) => ({ ...x, ...p }));
  const toggle = (arr: string[] | undefined, x: string) => ((arr || []).includes(x) ? (arr || []).filter((y) => y !== x) : [...(arr || []), x]);
  return <Modal title={item.id ? "Ürünü düzenle" : "Yeni ürün"} onClose={onClose} footer={<>
    {item.id && <button className="btn-ghost" onClick={onDelete}><Trash2 size={18} /> Sil</button>}<ApplyHint /><button form="item-form" className="btn-primary" disabled={!v.name.trim() || !v.category}>Tamam</button></>}>
    <form id="item-form" className="space-y-5" onSubmit={(e) => { e.preventDefault(); onSave({ ...v, name: v.name.trim() }); }}>
      <Field label="Ürün adı"><input className="field" value={v.name} required onChange={(e) => set({ name: e.target.value })} autoFocus={!item.id} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kategori"><select className="field" required value={v.category} onChange={(e) => set({ category: e.target.value })}><option value="" disabled>Seçin</option>{cats.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <div><span className="label">Fiyat</span>{v.posId ? <p className="flex min-h-[48px] items-center gap-2 text-lg font-semibold"><Link2 size={18} className="opacity-60" aria-hidden="true" />{priceText(fromTill(v, till)) || "—"}</p>
          : <PriceInput name="Ürün" className="!min-h-[48px] !w-full" value={v.price} onChange={(price) => set({ price })} />}</div>
      </div>
      {(products.length > 0 || v.posId) && <TillLink item={v} products={products} taken={taken} onChange={set} />}
      {!v.posId && <div><span className="label">Boy boy satılıyorsa fiyatları (yoksa boş bırakın)</span>
        <div className="grid grid-cols-3 gap-3">{SIZE_KEYS.map((s) => <div key={s}><span className="mb-1 block text-sm">{SIZES[s]}</span><PriceInput name={SIZES[s]} className="!w-full" value={v.sizes?.find((z) => z.name === s)?.price ?? null}
          onChange={(price) => setV((x) => { const rest = (x.sizes || []).filter((z) => z.name !== s); return { ...x, sizes: price === null ? rest : [...rest, { name: s, price }] }; })} /></div>)}</div></div>}
      <Field label="Açıklama"><textarea className="field" rows={2} value={v.description || ""} onChange={(e) => set({ description: e.target.value })} /></Field>
      <ImageField label="Fotoğraf" clearable value={v.image} onChange={(u) => set({ image: u, imageLarge: u })} />
      <div><span className="label">Etiketler</span><div className="flex flex-wrap gap-2">{TAGS.map((t) => <PickChip key={t} on={(v.tags || []).includes(t)} onClick={() => set({ tags: toggle(v.tags, t) })}>{t}</PickChip>)}</div></div>
      <Allergens value={v.allergens} onChange={(allergens) => set({ allergens })} />
      <div className="grid gap-x-6 sm:grid-cols-2">
        <Toggle label={v.hidden ? "Pasif: sitede hiç görünmez" : "Aktif: sitede görünür"} checked={!v.hidden} onChange={(on) => set({ hidden: on ? undefined : true })} />
        {!v.posId && <Toggle label={v.available !== false ? "Var" : "Tükendi (sitede öyle görünür)"} checked={v.available !== false} onChange={(a) => set({ available: a })} />}
        <Toggle label={`Ana sayfada öne çıkar (en fazla ${MAX_FEATURED})`} checked={!!v.featured} onChange={(f) => set({ featured: f })} />
      </div>
    </form></Modal>;
}
const PickChip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => <button type="button" aria-pressed={on} className={`chip ${on ? "chip-on" : ""}`} onClick={onClick}>{children}</button>;

function BulkModal({ items, onClose, onApply }: { items: MenuItem[]; onClose: () => void; onApply: (next: MenuItem[]) => void }) {
  const [mode, setMode] = useState<"pct" | "tl">("pct");
  const [down, setDown] = useState(false);
  const [text, setText] = useState("10");
  const n = /^\d+([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) * (down ? -1 : 1) : null;
  const calc = (p: number | null) => (p === null || p === undefined || n === null ? p : Math.max(0, Math.round((mode === "pct" ? p * (1 + n / 100) : p + n) * 2) / 2));
  const next = items.map((i) => ({ ...i, price: calc(i.price), sizes: i.sizes?.map((z) => ({ ...z, price: calc(z.price) })) }));
  return <Modal title={`${items.length} ürünün fiyatını değiştir`} onClose={onClose} footer={<><ApplyHint /><button className="btn-primary" disabled={!n || !items.some(priceText)} onClick={() => onApply(next)}>Uygula</button></>}><div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <Chip on={!down} onClick={() => setDown(false)}>Zam</Chip><Chip on={down} onClick={() => setDown(true)}>İndirim</Chip>
      <input className="field !w-28 text-right" inputMode="decimal" autoFocus aria-label="Miktar" value={text} onChange={(e) => setText(e.target.value)} />
      <Chip on={mode === "pct"} onClick={() => setMode("pct")}>% yüzde</Chip><Chip on={mode === "tl"} onClick={() => setMode("tl")}>₺ lira</Chip>
    </div>
    {n === null && <p className="text-red-600 dark:text-red-400">Miktarı rakamla yazın. Örnek: 10</p>}
    <p className="text-sm opacity-70">Boy fiyatları da değişir. Sonuç en yakın 50 kuruşa yuvarlanır.</p>
    <div>{items.map((i, k) => <div key={i.id} className="flex justify-between gap-4 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><span>{i.name}</span>{priceText(i) ? <span className="text-right"><span className="opacity-60">{priceText(i)}</span> → <b>{priceText(next[k])}</b></span> : <span className="opacity-60">Fiyat yok, değişmez</span>}</div>)}</div>
  </div></Modal>;
}
