import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Percent, Plus, Trash2, Pencil, Printer } from "lucide-react";
import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Field, Toggle, Modal } from "../components/ui";
import { confirmDelete, tell } from "../lib/dialog";
import { ImageField } from "../components/ImageField";
import { api } from "../api/client";
import type { Category, MenuDoc, MenuItem } from "../api/types";

const ALLERGENS: Record<string, string> = { sut: "Süt", gluten: "Gluten", yumurta: "Yumurta", kuruyemis: "Kuruyemiş" };
const SIZES = { Small: "Küçük", Medium: "Orta", Large: "Büyük" } as const;
const TAGS = ["Sıcak", "Soğuk", "Vegan", "Yeni", "Popüler"];
const slug = (s: string) => s.toLocaleLowerCase("tr").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Aynı adla eklenen ikinci kayıt eskisinin üzerine yazmasın: latte, latte-2, latte-3… */
const freeId = (name: string, taken: { id: string }[]) => {
  const base = slug(name) || String(Date.now());
  let id = base;
  for (let n = 2; taken.some((x) => x.id === id); n++) id = `${base}-${n}`;
  return id;
};
const priceText = (i: MenuItem) => {
  const sizes = (Object.keys(SIZES) as (keyof typeof SIZES)[]).flatMap((s) => { const z = i.sizes?.find((x) => x.name === s); return z?.price ? [`${SIZES[s]} ${z.price} ₺`] : []; });
  return sizes.join(" · ") || (i.price ? `${i.price} ₺` : "");
};
const EMPTY: MenuDoc = { categories: [], items: [] };

export function MenuPage() {
  const c = useContent<MenuDoc>("menu", EMPTY, "menu");
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get("ara") || "");
  const [cat, setCat] = useState("");
  const [view, setView] = useState<"list" | "card">("list");
  const [edit, setEdit] = useState<MenuItem | null>(params.get("yeni") ? blank("") : null);
  const [catEdit, setCatEdit] = useState<Category | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [bulk, setBulk] = useState(false);
  const { data } = c;

  const shown = useMemo(() => data.items.filter((i) =>
    (!cat || i.category === cat) && (!q || `${i.name} ${i.description || ""}`.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")))), [data.items, cat, q]);

  const patchItem = (id: string, p: Partial<MenuItem>) => c.update({ ...data, items: data.items.map((i) => (i.id === id ? { ...i, ...p } : i)) });
  const featuredCount = data.items.filter((i) => i.featured).length;

  const saveItem = (item: MenuItem) => {
    const exists = data.items.some((i) => i.id === item.id);
    if (item.featured && !data.items.find((i) => i.id === item.id)?.featured && featuredCount >= 6) { tell("Ana sayfada en fazla 6 ürün öne çıkarılabilir."); return; }
    c.update({ ...data, items: exists ? data.items.map((i) => (i.id === item.id ? item : i)) : [...data.items, item] });
    setEdit(null);
  };
  const delItem = async (i: MenuItem) => {
    if (!(await confirmDelete(i.name))) return;
    await api.trashAdd("menu", i.name, i).catch(() => {});
    c.update({ ...data, items: data.items.filter((x) => x.id !== i.id) });
  };
  const moveCat = (idx: number, d: number) => {
    const cs = [...data.categories].sort((a, b) => a.order - b.order); const j = idx + d;
    if (j < 0 || j >= cs.length) return;
    [cs[idx], cs[j]] = [cs[j], cs[idx]];
    c.update({ ...data, categories: cs.map((x, n) => ({ ...x, order: n + 1 })) });
  };

  function blank(category: string): MenuItem {
    return { id: "", category, name: "", price: null, allergens: [], available: true, tags: [], sizes: [] };
  }

  const cats = [...data.categories].sort((a, b) => a.order - b.order);

  return (
    <div>
      {createPortal(<section className="print-menu" aria-hidden="true">
        <h1>The Muse · Menü</h1>
        {cats.map((x) => { const rows = data.items.filter((i) => i.category === x.id && i.available !== false); return rows.length ? (
          <div key={x.id}><h2>{x.name}</h2>{rows.map((i) => <p key={i.id}><span><b>{i.name}</b>{i.description ? ` — ${i.description}` : ""}</span><span>{priceText(i)}</span></p>)}</div>
        ) : null; })}
      </section>, document.body)}
      <PublishBar {...c} status={c.status} onSave={c.save} onPublish={c.publish} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input className="field max-w-xs" placeholder="Ürün ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field max-w-xs" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Tüm kategoriler</option>{cats.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <button className="btn-ghost" onClick={() => setView(view === "list" ? "card" : "list")}>{view === "list" ? "Kart görünümü" : "Liste görünümü"}</button>
        <button className="btn-ghost" onClick={() => setBulk(true)} disabled={!sel.length}><Percent size={18} /> Toplu fiyat ({sel.length})</button>
        <button className="btn-ghost" onClick={() => window.print()}><Printer size={18} /> Menüyü yazdır / PDF</button>
        <button className="btn-primary ml-auto" onClick={() => setEdit(blank(cat || cats[0]?.id || ""))}><Plus /> Yeni ürün</button>
      </div>

      <details className="card mb-4"><summary className="cursor-pointer text-lg font-semibold">Kategoriler ({cats.length})</summary>
        <div className="mt-3 space-y-2">
          {cats.map((x, n) => (
            <div key={x.id} className="flex items-center gap-2">
              <button className="btn-ghost !px-3" onClick={() => moveCat(n, -1)} aria-label="Yukarı"><ArrowUp size={18} /></button>
              <button className="btn-ghost !px-3" onClick={() => moveCat(n, 1)} aria-label="Aşağı"><ArrowDown size={18} /></button>
              <span className="min-w-0 flex-1">{x.name}</span>
              <button className="btn-ghost !px-3" onClick={() => setCatEdit(x)}><Pencil size={18} /></button>
              <button className="btn-ghost !px-3" onClick={async () => {
                if (data.items.some((i) => i.category === x.id)) { tell("Önce bu kategorideki ürünleri taşıyın veya silin."); return; }
                if (!(await confirmDelete(x.name))) return;
                await api.trashAdd("menu-category", x.name, x).catch(() => {});
                c.update({ ...data, categories: data.categories.filter((y) => y.id !== x.id) });
              }}><Trash2 size={18} /></button>
            </div>
          ))}
          <button className="btn-ghost" onClick={() => setCatEdit({ id: "", name: "", order: cats.length + 1 })}><Plus size={18} /> Kategori ekle</button>
        </div>
      </details>

      <div className={view === "card" ? "grid gap-4 md:grid-cols-3" : "space-y-2"}>
        {shown.map((i) => (
          <div key={i.id} className="card flex items-center gap-3">
            <input type="checkbox" className="h-6 w-6 accent-[#C08552]" checked={sel.includes(i.id)} onChange={(e) => setSel(e.target.checked ? [...sel, i.id] : sel.filter((s) => s !== i.id))} aria-label="Seç" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{i.name} {!i.available && <span className="ml-2 rounded bg-red-600/20 px-2 text-sm">Tükendi</span>} {i.featured && <span className="ml-2 text-caramel">★</span>}</div>
              <div className="truncate text-sm opacity-70">{priceText(i) || "Fiyat yok"} · {data.categories.find((x) => x.id === i.category)?.name}</div>
            </div>
            <Toggle checked={i.available} onChange={(v) => patchItem(i.id, { available: v })} label="Stokta" />
            <button className="btn-ghost !px-3" onClick={() => setEdit(i)} aria-label="Düzenle"><Pencil size={18} /></button>
            <button className="btn-ghost !px-3" onClick={() => delItem(i)} aria-label="Sil"><Trash2 size={18} /></button>
          </div>
        ))}
        {!shown.length && <p className="opacity-60">Ürün bulunamadı.</p>}
      </div>

      {edit && <ItemModal item={edit} cats={cats} onClose={() => setEdit(null)} onSave={(i) => saveItem(i.id ? i : { ...i, id: freeId(i.name, data.items) })} />}
      {catEdit && <CatModal cat={catEdit} onClose={() => setCatEdit(null)} onSave={(x) => {
        const nx = x.id ? x : { ...x, id: freeId(x.name, data.categories) };
        c.update({ ...data, categories: data.categories.some((y) => y.id === nx.id) ? data.categories.map((y) => (y.id === nx.id ? nx : y)) : [...data.categories, nx] });
        setCatEdit(null);
      }} />}
      {bulk && <BulkModal items={data.items.filter((i) => sel.includes(i.id))} onClose={() => setBulk(false)} onApply={(m) => { c.update({ ...data, items: data.items.map((i) => (m[i.id] !== undefined ? { ...i, price: m[i.id] } : i)) }); setBulk(false); setSel([]); }} />}
    </div>
  );
}

function CatModal({ cat, onClose, onSave }: { cat: Category; onClose: () => void; onSave: (c: Category) => void }) {
  const [v, setV] = useState(cat);
  return <Modal title="Kategori" onClose={onClose}><div className="space-y-4">
    <Field label="Ad"><input className="field" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
    <Field label="Açıklama"><textarea className="field" value={v.description || ""} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
    <button className="btn-primary" disabled={!v.name.trim()} onClick={() => onSave(v)}>Tamam</button></div></Modal>;
}

function ItemModal({ item, cats, onClose, onSave }: { item: MenuItem; cats: Category[]; onClose: () => void; onSave: (i: MenuItem) => void }) {
  const [v, setV] = useState<MenuItem>(item);
  const set = (p: Partial<MenuItem>) => setV({ ...v, ...p });
  const toggle = (arr: string[] | undefined, x: string) => ((arr || []).includes(x) ? (arr || []).filter((y) => y !== x) : [...(arr || []), x]);
  const sizes = Object.keys(SIZES) as (keyof typeof SIZES)[];
  return <Modal title={item.id ? "Ürünü düzenle" : "Yeni ürün"} onClose={onClose}><div className="space-y-4">
    <Field label="Ürün adı"><input className="field" value={v.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
    <Field label="Açıklama"><textarea className="field" value={v.description || ""} onChange={(e) => set({ description: e.target.value })} /></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Fiyat (₺)"><input className="field" type="number" min="0" step="0.5" value={v.price ?? ""} onChange={(e) => set({ price: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
      <Field label="Kategori"><select className="field" value={v.category} onChange={(e) => set({ category: e.target.value })}>{cats.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
    </div>
    <div><span className="label">Boyut seçenekleri ve fiyatları</span>
      <div className="grid grid-cols-3 gap-2">{sizes.map((s) => { const cur = v.sizes?.find((z) => z.name === s);
        return <input key={s} className="field" type="number" placeholder={`${SIZES[s]} ₺`} value={cur?.price ?? ""} onChange={(e) => {
          const rest = (v.sizes || []).filter((z) => z.name !== s);
          set({ sizes: e.target.value === "" ? rest : [...rest, { name: s, price: Number(e.target.value) }] });
        }} />; })}</div></div>
    <div><span className="label">Etiketler</span><div className="flex flex-wrap gap-3">{TAGS.map((t) => <Toggle key={t} label={t} checked={(v.tags || []).includes(t)} onChange={() => set({ tags: toggle(v.tags, t) })} />)}</div></div>
    <div><span className="label">Alerjenler</span><div className="flex flex-wrap gap-3">{Object.entries(ALLERGENS).map(([t, label]) => <Toggle key={t} label={label} checked={(v.allergens || []).includes(t)} onChange={() => set({ allergens: toggle(v.allergens, t) })} />)}</div></div>
    <ImageField label="Görsel" value={v.image} onChange={(u) => set({ image: u, imageLarge: u })} />
    <Toggle label="Stokta var (kapalıysa sitede Tükendi görünür)" checked={v.available} onChange={(a) => set({ available: a })} />
    <Toggle label="Ana sayfada öne çıkar (en fazla 6)" checked={!!v.featured} onChange={(f) => set({ featured: f })} />
    <button className="btn-primary" disabled={!v.name.trim() || !v.category} onClick={() => onSave(v)}>Tamam</button>
  </div></Modal>;
}

function BulkModal({ items, onClose, onApply }: { items: MenuItem[]; onClose: () => void; onApply: (m: Record<string, number>) => void }) {
  const [mode, setMode] = useState<"pct" | "tl">("pct");
  const [amount, setAmount] = useState(10);
  const next = (p: number | null) => (p == null ? null : Math.max(0, Math.round((mode === "pct" ? p * (1 + amount / 100) : p + amount) * 2) / 2));
  const map: Record<string, number> = {};
  items.forEach((i) => { const n = next(i.price); if (n != null) map[i.id] = n; });
  return <Modal title="Toplu fiyat güncelle" onClose={onClose}><div className="space-y-4">
    <div className="flex gap-3"><select className="field" value={mode} onChange={(e) => setMode(e.target.value as "pct" | "tl")}><option value="pct">Yüzde (%)</option><option value="tl">Lira (₺)</option></select>
      <input className="field" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
    <p className="text-sm opacity-70">Zam için pozitif, indirim için negatif sayı yazın. Aşağıda önizleme var; uygulamadan sonra yine de Yayınla'ya basmanız gerekir.</p>
    <div className="max-h-64 overflow-auto">{items.map((i) => <div key={i.id} className="flex justify-between border-b py-1"><span>{i.name}</span><span>{i.price ?? "—"} → <b>{next(i.price) ?? "—"}</b></span></div>)}</div>
    <button className="btn-primary" onClick={() => onApply(map)}>Uygula</button></div></Modal>;
}
