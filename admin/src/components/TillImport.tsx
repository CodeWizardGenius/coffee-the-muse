import { useMemo, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { Empty, Modal, Pill, Toggle } from "./ui";
import { addFromTill, tillGroups, type TillGroup } from "../lib/menu";
import { tl } from "../lib/pos";
import type { MenuDoc, PosProduct } from "../api/types";

/** Kasadaki ürünleri site menüsüne ekler, adı aynı olanı sitedekine bağlar. Sonuç taslaktır, Yayınla'ya basınca siteye çıkar. */
export function TillImport({ menu, products, onClose, onApply }: { menu: MenuDoc; products: PosProduct[]; onClose: () => void; onApply: (m: MenuDoc, count: number) => void }) {
  const [groups, setGroups] = useState<TillGroup[]>(() => tillGroups(menu, products));
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const [open, setOpen] = useState<string[]>(() => (total <= 20 ? groups.map((g) => g.name) : []));
  const [hide, setHide] = useState(false);
  const cats = useMemo(() => [...menu.categories].sort((a, b) => a.order - b.order), [menu.categories]);
  const patch = (name: string, fn: (g: TillGroup) => TillGroup) => setGroups((all) => all.map((g) => (g.name === name ? fn(g) : g)));
  const picked = groups.flatMap((g) => g.rows.filter((r) => r.on));
  const matched = picked.filter((r) => r.item).length;
  // İlk bağlamada sorulur: sonra eklenen, kasada olmayan ürün bilerek eklenmiştir
  const rest = menu.items.some((i) => i.posId) ? [] : menu.items.filter((i) => !i.hidden && !picked.some((r) => r.item?.id === i.id));

  if (!total) return <Modal title="Kasadan ekle" onClose={onClose}><Empty icon={CheckCircle2} title="Hepsi sitede" text="Kasadaki bütün ürünler site menüsüne bağlı." /></Modal>;
  return (
    <Modal title="Kasadan ekle" onClose={onClose} footer={<>
      <p className="mr-auto text-sm opacity-70">Siteye çıkması için ardından <b>Yayınla</b>'ya basın.</p>
      <button className="btn-primary" disabled={!picked.length} onClick={() => onApply(addFromTill(menu, groups, products, hide ? rest.map((i) => i.id) : []), picked.length)}>{picked.length} ürünü al</button></>}>
      <div className="space-y-4">
        <p>Alınan ürünün fiyatı ve tükendi bilgisi kasadan gelir, kasada değişince sitede de değişir. Açıklama, fotoğraf ve alerjen burada girilir.{matched > 0 && <> Sitede zaten olan {matched} ürün kasadaki eşine bağlanır.</>}</p>
        <div className="overflow-hidden rounded-2xl border border-espresso/15 dark:border-cream/15">
          {groups.map((g) => {
            const on = g.rows.filter((r) => r.on).length, shown = open.includes(g.name);
            return <section key={g.name} aria-label={g.name} className="border-b border-espresso/10 last:border-0 dark:border-cream/10">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <input type="checkbox" className="h-5 w-5 accent-[#C08552]" checked={on === g.rows.length} ref={(e) => { if (e) e.indeterminate = on > 0 && on < g.rows.length; }} aria-label={`${g.name}: hepsini seç`}
                  onChange={() => patch(g.name, (x) => ({ ...x, rows: x.rows.map((r) => ({ ...r, on: on < g.rows.length })) }))} />
                <button className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-left font-semibold" aria-expanded={shown} onClick={() => setOpen(shown ? open.filter((n) => n !== g.name) : [...open, g.name])}>
                  {shown ? <ChevronDown size={18} className="shrink-0" /> : <ChevronRight size={18} className="shrink-0" />}<span className="truncate">{g.name}</span><span className="shrink-0 text-sm font-normal tabular-nums opacity-70">{on} / {g.rows.length}</span></button>
                <select className="field !min-h-[44px] !w-56 !py-2 max-sm:!w-full" aria-label={`${g.name}: sitedeki kategori`} value={g.target} onChange={(e) => { const target = e.target.value; patch(g.name, (x) => ({ ...x, target })); }}>
                  <option value="">Yeni: {g.name}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              </div>
              {shown && <div className="pb-2">{g.rows.map((r) => (
                <label key={r.product.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 hover:bg-caramel/10">
                  <input type="checkbox" className="h-5 w-5 accent-[#C08552]" checked={r.on} onChange={(e) => { const v = e.target.checked; patch(g.name, (x) => ({ ...x, rows: x.rows.map((y) => (y === r ? { ...y, on: v } : y)) })); }} />
                  <span className="min-w-0 flex-1">{r.product.name} {r.item && <Pill tone="ok">Sitede: {r.item.name}</Pill>}</span><span className="shrink-0 font-semibold tabular-nums">{tl(r.product.price)}</span>
                </label>))}</div>}
            </section>;
          })}
        </div>
        {rest.length > 0 && <div><Toggle label={`Kasada olmayan ${rest.length} ürünü sitede gizle (silinmez)`} checked={hide} onChange={setHide} />
          <p className="text-sm opacity-70">{rest.map((i) => i.name).join(", ")}. {hide ? "Sitede görünmezler." : "Kendi fiyatlarıyla, fiyat yoksa \"Fiyat için sorunuz\" yazısıyla kalırlar."}</p></div>}
      </div>
    </Modal>
  );
}
