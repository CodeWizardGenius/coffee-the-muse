import type { Category, MenuDoc, MenuItem, PosProduct } from "../api/types";
import { plain } from "./pos";

/** Gizli ürünler ve gizli kategorilerdeki ürünler sitede, Google'da ve Tükendi sayfasında yer almaz. */
export const onSite = (m: MenuDoc): MenuItem[] => {
  const closed = new Set(m.categories.filter((c) => c.hidden).map((c) => c.id));
  return m.items.filter((i) => !i.hidden && !closed.has(i.category));
};

const slug = (s: string) => s.toLocaleLowerCase("tr").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Aynı adla eklenen ikinci kayıt eskisinin üzerine yazmasın: latte, latte-2, latte-3… */
export const freeId = (name: string, taken: { id: string }[]) => {
  const base = slug(name) || String(Date.now());
  let id = base;
  for (let n = 2; taken.some((x) => x.id === id); n++) id = `${base}-${n}`;
  return id;
};

/* ---- Kasaya bağlı ürünler (posId). Sunucudaki karşılığı: worker/src/admin.js > siteMenu ---- */
export type Till = Map<string, PosProduct>;
export const tillOf = (products?: PosProduct[]): Till | null => (products ? new Map(products.map((p) => [p.id, p])) : null);
/** Kasadan silinmiş: sitede görünmez */
export const isGone = (i: MenuItem, till: Till | null) => !!i.posId && !!till && !till.has(i.posId);
/** Ürünün sitede görünen hâli: bağlıysa fiyat ve durum kasadan gelir. */
export const fromTill = (i: MenuItem, till: Till | null): MenuItem => {
  if (!i.posId) return i;
  const p = till?.get(i.posId);
  return { ...i, sizes: [], price: p ? p.price / 100 : null, available: p?.available ?? true };
};
export const withTill = (m: MenuDoc, till: Till | null): MenuDoc => ({ ...m, items: m.items.filter((i) => !isGone(i, till)).map((i) => fromTill(i, till)) });

/** Kasada olup sitede olmayan, "siteye koyma" da denmemiş ürünler */
export const missing = (m: MenuDoc, products: PosProduct[]) => {
  const known = new Set([...m.items.map((i) => i.posId), ...(m.posSkip ?? [])]);
  return products.filter((p) => !known.has(p.id));
};

export interface TillRow { product: PosProduct; /** sitede aynı adla duran, henüz bağlanmamış ürün */ item?: MenuItem; on: boolean }
export interface TillGroup { name: string; /** sitedeki kategori; boşsa yeni açılır */ target: string; rows: TillRow[] }

const nameKey = (s: string) => plain(s).replace(/^iced/, "ice");
/** Ekstra shot, şurup gibi ekler menüde ürün olarak durmasın diye işaretsiz gelir */
const isExtra = (p: PosProduct) => /^ekstra\s|\sshot$/i.test(p.name);

/** Kasadaki bağlanmamış ürünler, kasanın kategori sırasıyla. Adı aynı olanlar sitedeki ürünle eşleşir. */
export function tillGroups(m: MenuDoc, products: PosProduct[]): TillGroup[] {
  const linked = new Set(m.items.map((i) => i.posId)), skip = new Set(m.posSkip ?? []);
  const free = products.filter((p) => !linked.has(p.id));
  const match = new Map<string, MenuItem>();
  const loose = m.items.filter((i) => !i.posId);
  for (const i of loose) { const p = free.find((x) => !match.has(x.id) && nameKey(x.name) === nameKey(i.name)); if (p) match.set(p.id, i); }
  for (const i of loose.filter((x) => ![...match.values()].includes(x) && nameKey(x.name).length > 5)) { // "San Sebastian" → "San Sebastian Cheesecake", yalnızca tek aday varsa
    const near = free.filter((x) => !match.has(x.id) && nameKey(x.name).startsWith(nameKey(i.name)));
    if (near.length === 1) match.set(near[0].id, i);
  }
  return [...new Set(free.map((p) => p.category))].map((name) => ({
    name, target: m.categories.find((c) => plain(c.name) === plain(name))?.id ?? "",
    rows: free.filter((p) => p.category === name).map((product) => ({ product, item: match.get(product.id), on: !skip.has(product.id) && !isExtra(product) }))
  }));
}

const temperatureOf = (category: string): MenuItem["temperature"] => {
  const c = plain(category);
  return /soguk|kokteyl/.test(c) ? "soguk" : /tatli/.test(c) ? "tatli" : /sicak|kahveler/.test(c) ? "sicak" : undefined;
};

/** Seçilenleri menüye ekler ya da sitedeki eşine bağlar; seçilmeyenler bir daha önerilmez. İlk bağlamada menü kasanın sırasını alır. */
export function addFromTill(m: MenuDoc, groups: TillGroup[], products: PosProduct[], hide: string[] = []): MenuDoc {
  const first = !m.items.some((i) => i.posId);
  let categories: Category[] = [...m.categories].sort((a, b) => a.order - b.order);
  let items = m.items.map((i) => (hide.includes(i.id) ? { ...i, hidden: true } : i));
  const used: string[] = [];
  for (const g of groups) {
    const rows = g.rows.filter((r) => r.on);
    if (!rows.length) continue;
    const category = g.target || freeId(g.name, categories);
    if (!g.target) categories.push({ id: category, name: g.name, order: 0 });
    used.push(category);
    for (const { product, item } of rows) {
      if (item) items = items.map((i) => (i.id === item.id ? { ...i, category, posId: product.id, available: true } : i));
      else items.push({ id: freeId(product.name, items), category, name: product.name, price: null, available: true, temperature: temperatureOf(g.name), tags: [], posId: product.id });
    }
  }
  if (first) {
    const at = (id: string) => { const n = used.indexOf(id); return n < 0 ? used.length : n; };
    categories = categories.map((c, n) => ({ c, n })).sort((a, b) => at(a.c.id) - at(b.c.id) || a.n - b.n).map((x) => x.c);
    const rank = new Map(products.map((p, n) => [p.id, n])), place = (i: MenuItem) => rank.get(i.posId ?? "") ?? products.length;
    items = items.map((i, n) => ({ i, n })).sort((a, b) => place(a.i) - place(b.i) || a.n - b.n).map((x) => x.i);
  }
  // "Soğuk Kahveler"in kısa adı "Soğuk"sa, yanına "Soğuk İçecekler" gelince karışır
  categories = categories.map((c) => (c.short && categories.some((o) => o.id !== c.id && plain(o.name).startsWith(plain(c.short!))) ? { ...c, short: undefined } : c));
  const rows = groups.flatMap((g) => g.rows), on = new Set(rows.filter((r) => r.on).map((r) => r.product.id));
  const posSkip = [...new Set([...(m.posSkip ?? []), ...rows.filter((r) => !r.on).map((r) => r.product.id)])].filter((id) => !on.has(id));
  return { ...m, categories: categories.map((c, n) => ({ ...c, order: n + 1 })), items, posSkip };
}
