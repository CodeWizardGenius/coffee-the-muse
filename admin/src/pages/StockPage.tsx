import { useEffect, useState } from "react";
import { api, errorText, fetchSiteJson } from "../api/client";
import type { MenuDoc } from "../api/types";

/** Sade ekran: her ürün için tek dokunuşla VAR / TÜKENDİ. Dokunduğunuz anda sitede de değişir. */
export function StockPage() {
  const [menu, setMenu] = useState<MenuDoc | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const rec = (await api.getContent<MenuDoc>("menu")).data.content;
        setMenu(rec?.draft ?? rec?.published ?? (await fetchSiteJson<MenuDoc>("menu")));
      } catch (e) { setErr(errorText(e)); }
    })();
  }, []);

  const toggle = async (id: string) => {
    if (!menu) return;
    const next = { ...menu, items: menu.items.map((i) => (i.id === id ? { ...i, available: !i.available } : i)) };
    setMenu(next); setErr(""); setMsg("");
    try {
      const r: any = await api.publish("menu", next);
      setMsg(r?.queued ? "İnternet yok. Bağlantı gelince kaydedilecek." : "Kaydedildi, sitede güncellendi ✓");
    } catch (e) { setErr(errorText(e)); }
  };

  const cats = [...(menu?.categories ?? [])].sort((a, b) => a.order - b.order);
  return (
    <div className="space-y-6 pt-6">
      <h1 className="text-3xl">Bugün neler var?</h1>
      <p className="text-lg opacity-80">Biten ürüne dokunun, <b>TÜKENDİ</b> olsun. Tekrar gelince bir daha dokunun, <b>VAR</b> olsun.</p>
      <input className="field max-w-sm" placeholder="Ürün ara…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="sticky top-0 z-10 min-h-[28px] font-semibold">
        {msg && <span className="text-green-700 dark:text-green-300">{msg}</span>}{err && <span className="text-red-600">{err}</span>}
      </div>
      {cats.map((c) => {
        const items = menu!.items.filter((i) => i.category === c.id && (!q || i.name.toLowerCase().includes(q.toLowerCase())));
        if (!items.length) return null;
        return (
          <section key={c.id}>
            <h2 className="mb-3 text-2xl">{c.name}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map((i) => (
                <button key={i.id} onClick={() => toggle(i.id)}
                  className={`flex min-h-[72px] items-center justify-between rounded-2xl px-5 py-4 text-left text-xl font-semibold transition ${i.available ? "bg-green-600 text-white" : "bg-red-700 text-white"}`}>
                  <span>{i.name}</span>
                  <span className="rounded-full bg-white/25 px-4 py-1 text-base">{i.available ? "VAR" : "TÜKENDİ"}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {menu && !menu.items.length && <p>Henüz ürün yok. "Menü" ekranından ürün ekleyin.</p>}
    </div>
  );
}
