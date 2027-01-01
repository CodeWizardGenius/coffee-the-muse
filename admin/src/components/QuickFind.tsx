import { useEffect, useMemo, useRef, useState } from "react";
import { Coffee, Megaphone, Plus, Search, type LucideIcon } from "lucide-react";
import { api } from "../api/client";
import { plain } from "../lib/pos";
import type { MenuDoc } from "../api/types";
import type { Page } from "./nav";

type Hit = { key: string; label: string; sub: string; icon: LucideIcon; to: string; text: string };
const ACTIONS: Hit[] = [
  { key: "a1", label: "Yeni ürün ekle", sub: "Site Menüsü", icon: Plus, to: "/menu?yeni=1", text: "yeni ürün ekle" },
  { key: "a2", label: "Yeni duyuru ekle", sub: "Duyurular", icon: Megaphone, to: "/duyurular?yeni=1", text: "yeni duyuru kampanya ekle" }
];

/** Sayfa, işlem ya da site menüsündeki ürünü bulur. Ctrl+K ile açılır, oklar ve Enter ile seçilir. */
export function QuickFind({ pages, go }: { pages: Page[]; go: (to: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [products, setProducts] = useState<Hit[]>([]);
  const root = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (!document.querySelector('[aria-modal="true"]')) input.current?.focus(); } };
    const click = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key); window.addEventListener("mousedown", click);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("mousedown", click); };
  }, []);

  const start = () => {
    setOpen(true); setAt(0);
    api.getContent<MenuDoc>("menu").then((r) => {
      const m = r.data.content?.draft ?? r.data.content?.published;
      if (m) setProducts(m.items.map((i) => ({ key: i.id, label: i.name, sub: "Sitedeki ürün", icon: Coffee, to: `/menu?urun=${encodeURIComponent(i.id)}`, text: i.name })));
    }).catch(() => {});
  };
  const hits = useMemo(() => {
    const needle = plain(q);
    const all = [...pages.map((p): Hit => ({ key: p.to, label: p.label, sub: "Sayfa", icon: p.icon, to: p.to, text: `${p.label} ${p.words ?? ""}` })), ...ACTIONS, ...products];
    if (!needle) return all.slice(0, pages.length);
    return all.filter((h) => plain(h.text).includes(needle)).sort((a, b) => Number(plain(b.label).startsWith(needle)) - Number(plain(a.label).startsWith(needle))).slice(0, 12);
  }, [q, pages, products]);
  const pick = (h?: Hit) => { if (!h) return; setOpen(false); setQ(""); input.current?.blur(); go(h.to); };

  return (
    <div ref={root} className="relative mr-auto min-w-0 max-w-md flex-1" onBlur={(e) => { if (!root.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 opacity-50" size={20} />
      <input ref={input} className="field !pl-12" role="combobox" aria-expanded={open} aria-controls="quick-find" aria-activedescendant={open && hits[at] ? `qf-${at}` : undefined} aria-label="Sayfa ya da ürün ara" placeholder="Sayfa ya da ürün ara… (Ctrl+K)" value={q}
        onFocus={start} onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { setOpen(false); setQ(""); input.current?.blur(); }
          if (e.key === "Enter") pick(hits[at]);
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
            e.preventDefault(); const n = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; setAt(n);
            document.getElementById(`qf-${n}`)?.scrollIntoView({ block: "nearest" });
          }
        }} />
      {open && (
        <div id="quick-find" role="listbox" className="absolute left-0 right-0 top-full z-40 mt-2 max-h-[min(28rem,70vh)] overflow-auto rounded-2xl border border-espresso/15 bg-cream p-2 shadow-xl dark:border-cream/20 dark:bg-[#2A1E18]">
          {hits.map((h, i) => (
            <button key={h.key} id={`qf-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseEnter={() => setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(h)}
              className={`flex min-h-[48px] w-full items-center gap-4 rounded-xl px-4 text-left ${i === at ? "bg-caramel/25" : ""}`}><h.icon size={20} className="shrink-0" /><span className="min-w-0 flex-1 truncate font-medium">{h.label}</span><span className="text-sm opacity-60">{h.sub}</span></button>
          ))}
          {!hits.length && <p className="p-4 opacity-70">"{q}" bulunamadı.</p>}
        </div>
      )}
    </div>
  );
}
