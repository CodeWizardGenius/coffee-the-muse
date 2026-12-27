import type { MenuDoc, MenuItem } from "../api/types";

/** Gizli ürünler ve gizli kategorilerdeki ürünler sitede, Google'da ve Tükendi sayfasında yer almaz. */
export const onSite = (m: MenuDoc): MenuItem[] => {
  const closed = new Set(m.categories.filter((c) => c.hidden).map((c) => c.id));
  return m.items.filter((i) => !i.hidden && !closed.has(i.category));
};
