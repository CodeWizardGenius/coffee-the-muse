import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { Field, Modal, Toggle } from "../components/ui";
import { ask } from "../lib/dialog";
import { has, parseTl, tl } from "../lib/pos";
import { useAuth } from "../lib/auth";
import type { PosState } from "../api/types";

type Edit = { kind: "product" | "table"; id?: string; name: string; group: string; price: string };

/** Kasadaki ürünler, fiyatlar ve masalar. Sitedeki menüden bağımsızdır. */
export function PosProductsPage() {
  const admin = useAuth().user?.role === "admin";
  const [state, setState] = useState<PosState | null>(null);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const load = () => api.pos<PosState>("state").then(setState).catch((e) => setErr(errorText(e)));
  useEffect(() => { load(); }, []);
  const run = async (op: string, body: unknown) => {
    setErr("");
    try { await api.pos(op, body); await load(); return true; } catch (e) { setErr(errorText(e)); return false; }
  };
  const remove = async (kind: "product" | "table", id: string, name: string) => {
    if (await ask(`"${name}" silinsin mi?\n\nEski satış kayıtları raporda kalır.`, "Sil")) run(kind, { id, remove: true });
  };

  if (!state) return <p className="pt-6 text-lg">{err || "Yükleniyor…"}</p>;
  const cats = [...new Set(state.products.map((p) => p.category))];
  const areas = [...new Set(state.tables.map((t) => t.area))];
  const price = edit ? parseTl(edit.price) : null;
  return (
    <div className="space-y-6 pt-6">
      <div><h1 className="text-3xl">Kasa Ürünleri</h1><p className="mt-2 opacity-80">Masalar ve hızlı satış ekranındaki ürünler. Sitedeki menüyü değiştirmez.</p></div>
      {err && !edit && <p role="alert" className="font-semibold text-red-600">{err}</p>}
      <div className="flex flex-wrap gap-3">
        <input className="field max-w-sm" placeholder="Ürün ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        {admin && <button className="btn-primary" onClick={() => setEdit({ kind: "product", name: "", group: cats[0] ?? "", price: "" })}><Plus size={20} /> Yeni ürün</button>}
      </div>
      {cats.map((c) => {
        const items = state.products.filter((p) => p.category === c && has(p.name, q));
        return items.length > 0 && <section key={c}><h2 className="mb-2 text-2xl">{c}</h2>
          {items.map((p) => <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-espresso/10 py-1 dark:border-cream/10">
            <span className="min-w-0 flex-1 font-semibold">{p.name}</span><span className="w-24 text-right">{tl(p.price)}</span>
            <Toggle label="Var" checked={p.available} onChange={(available) => run("stock", { id: p.id, available })} />
            {admin && <><button className="btn-ghost !px-3" aria-label={`${p.name} düzenle`} onClick={() => setEdit({ kind: "product", id: p.id, name: p.name, group: p.category, price: String(p.price / 100).replace(".", ",") })}><Pencil size={18} /></button>
              <button className="btn-ghost !px-3" aria-label={`${p.name} sil`} onClick={() => remove("product", p.id, p.name)}><Trash2 size={18} /></button></>}
          </div>)}
        </section>;
      })}
      {admin && <section>
        <div className="mb-2 flex items-center gap-3"><h2 className="text-2xl">Masalar</h2><button className="btn-ghost" onClick={() => setEdit({ kind: "table", name: "", group: areas[0] ?? "Salon", price: "0" })}><Plus size={18} /> Yeni masa</button></div>
        {state.tables.map((t) => <div key={t.id} className="flex items-center gap-3 border-b border-espresso/10 py-1 dark:border-cream/10">
          <span className="flex-1 font-semibold">{t.name}</span><span className="opacity-70">{t.area}</span>
          <button className="btn-ghost !px-3" aria-label={`${t.name} düzenle`} onClick={() => setEdit({ kind: "table", id: t.id, name: t.name, group: t.area, price: "0" })}><Pencil size={18} /></button>
          <button className="btn-ghost !px-3" aria-label={`${t.name} sil`} onClick={() => remove("table", t.id, t.name)}><Trash2 size={18} /></button>
        </div>)}
      </section>}
      {edit && <Modal title={edit.kind === "product" ? (edit.id ? "Ürünü düzenle" : "Yeni ürün") : edit.id ? "Masayı düzenle" : "Yeni masa"} onClose={() => setEdit(null)}>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(edit.kind, edit.kind === "product" ? { id: edit.id, name: edit.name, category: edit.group, price } : { id: edit.id, name: edit.name, area: edit.group })) setEdit(null);
        }}>
          <Field label="Ad"><input className="field" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label={edit.kind === "product" ? "Kategori (yeni ad da yazabilirsiniz)" : "Bölüm (yeni ad da yazabilirsiniz)"}><input className="field" list="pos-groups" value={edit.group} onChange={(e) => setEdit({ ...edit, group: e.target.value })} /></Field>
          <datalist id="pos-groups">{(edit.kind === "product" ? cats : areas).map((x) => <option key={x} value={x} />)}</datalist>
          {edit.kind === "product" && <Field label="Fiyat (₺)"><input className="field" inputMode="decimal" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></Field>}
          {err && <p role="alert" className="text-red-600">{err}</p>}
          <button className="btn-primary" disabled={!edit.name.trim() || !edit.group.trim() || price === null}>Kaydet</button>
        </form>
      </Modal>}
    </div>
  );
}
