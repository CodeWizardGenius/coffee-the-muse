import { useEffect, useRef, useState } from "react";
import { api, errorText, fetchSiteJson } from "../api/client";
import type { MenuDoc } from "../api/types";

/** Sade ekran: her ürün için tek dokunuşla VAR / TÜKENDİ. Dokunduğunuz anda sitede de değişir. */
export function StockPage() {
  const [menu, setMenu] = useState<MenuDoc | null>(null); // sitede yayında olan menü
  const live = useRef<MenuDoc | null>(null);
  const draft = useRef<MenuDoc | null>(null); // Menü ekranında yarım kalan taslak: yayınlanmaz, korunur
  const queue = useRef<Promise<unknown>>(Promise.resolve()); // hızlı dokunuşlar sırayla gider
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const rec = (await api.getContent<MenuDoc>("menu")).data.content;
        live.current = rec?.published ?? (await fetchSiteJson<MenuDoc>("menu"));
        draft.current = rec?.draft && rec.status !== "published" ? rec.draft : null;
        setMenu(live.current);
      } catch (e) { setErr(errorText(e)); }
    })();
  }, []);

  const toggle = (id: string) => {
    if (!live.current) return;
    const available = live.current.items.find((i) => i.id === id)?.available === false;
    const apply = (m: MenuDoc): MenuDoc => ({ ...m, items: m.items.map((i) => (i.id === id ? { ...i, available } : i)) });
    live.current = apply(live.current);
    if (draft.current) draft.current = apply(draft.current);
    setMenu(live.current); setErr(""); setMsg("");
    const next = live.current, kept = draft.current;
    queue.current = queue.current.then(() => send(next, kept));
  };
  const send = async (next: MenuDoc, kept: MenuDoc | null) => {
    try {
      const r: any = await api.publish("menu", next);
      if (kept) {
        try { await api.saveDraft("menu", kept); }
        catch { setErr("Stok güncellendi ama Menü ekranındaki taslak geri yazılamadı. Bu ekrandan çıkmadan bir ürüne yeniden dokunun."); return; }
      }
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
        const items = menu!.items.filter((i) => i.category === c.id && (!q || i.name.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr"))));
        if (!items.length) return null;
        return (
          <section key={c.id}>
            <h2 className="mb-3 text-2xl">{c.name}</h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map((i) => (
                <button key={i.id} onClick={() => toggle(i.id)}
                  className={`flex min-h-[72px] items-center justify-between rounded-2xl px-5 py-4 text-left text-xl font-semibold transition ${i.available !== false ? "bg-green-600 text-white" : "bg-red-700 text-white"}`}>
                  <span className="min-w-0">{i.name}</span>
                  <span className="rounded-full bg-white/25 px-4 py-1 text-base">{i.available !== false ? "VAR" : "TÜKENDİ"}</span>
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
