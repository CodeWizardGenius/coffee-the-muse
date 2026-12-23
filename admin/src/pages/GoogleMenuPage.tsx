import { useEffect, useState } from "react";
import { Pencil, Plus, RefreshCw, Save, Trash2, Undo2, UploadCloud } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { Field, Modal } from "../components/ui";
import { ask } from "../lib/dialog";
import type { GItem, GLabel, GMenu, GPrice, GSection, MenuDoc } from "../api/types";

type Draft = { menus: GMenu[]; saved: GMenu[]; version: string };
type ItemEdit = { m: number; s: number; i: number | null };
type SectionEdit = { m: number; s: number | null };

// Başka ekrana geçilince kaydedilmemiş değişiklikler kaybolmasın (uygulama açık kaldıkça)
let kept: Draft | null = null;

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const nameOf = (x: { labels?: GLabel[] }) => x.labels?.[0]?.displayName || "(adsız)";
const relabel = (labels: GLabel[] | undefined, displayName: string, description: string): GLabel[] => {
  const { description: _old, ...first } = labels?.[0] ?? { displayName: "", languageCode: "tr" };
  return [{ ...first, displayName, ...(description ? { description } : {}) }, ...(labels ?? []).slice(1)];
};
const priceValue = (p?: GPrice) => (p ? Number(p.units || 0) + (p.nanos || 0) / 1e9 : null);
const priceText = (p?: GPrice) => (p ? `${priceValue(p)!.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} ${p.currencyCode === "TRY" ? "₺" : p.currencyCode}` : "Fiyat yok");
const count = (menus: GMenu[]) => menus.reduce((n, m) => n + (m.sections ?? []).reduce((k, s) => k + (s.items?.length ?? 0), 0), 0);

export function GoogleMenuPage() {
  const [site, setSite] = useState<MenuDoc | null>(null);
  const [draft, setDraft] = useState<Draft | null>(kept);
  const [item, setItem] = useState<ItemEdit | null>(null);
  const [section, setSection] = useState<SectionEdit | null>(null);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const dirty = !!draft && JSON.stringify(draft.menus) !== JSON.stringify(draft.saved);

  const load = async () => {
    setBusy(true); setErr("");
    try { const r = await api.googleMenu(); setDraft({ menus: copy(r.menu.menus), saved: r.menu.menus, version: r.version }); }
    catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };
  useEffect(() => {
    api.getContent<MenuDoc>("menu").then((r) => setSite(r.data.content?.published ?? null)).catch(() => {});
    if (!kept) load();
  }, []);
  useEffect(() => {
    kept = dirty ? draft : null;
    (window as any).__museGoogleMenuKept = dirty; // sayfadan çıkılsa da otomatik güncelleme beklesin
    const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty, draft]);

  const change = (fn: (menus: GMenu[]) => void) => {
    if (!draft) return;
    const menus = copy(draft.menus); fn(menus);
    setDraft({ ...draft, menus }); setMsg(""); setErr("");
  };

  const save = async (force = false): Promise<void> => {
    if (!draft) return;
    const left = count(draft.menus), before = count(draft.saved);
    if (!left && !force && !(await ask("Menüde hiç ürün kalmadı. Kaydederseniz Google'daki menünüz tamamen boşalacak. Devam edilsin mi?", "Boşalt"))) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await api.saveGoogleMenu(draft.menus, draft.version, force);
      if (r.unsaved?.length) {
        // Düzenleme ekranda kalsın ki yeniden denenebilsin
        setDraft({ ...draft, saved: r.menu.menus, version: r.version });
        const names = r.unsaved.slice(0, 5).join(", ") + (r.unsaved.length > 5 ? ` ve ${r.unsaved.length - 5} ürün daha` : "");
        setErr(`Google isteği aldı ama şu ürünler Google'da hâlâ farklı: ${names}. Birkaç dakika sonra Yenile'ye basıp kontrol edin.`);
      } else {
        setDraft({ menus: copy(r.menu.menus), saved: r.menu.menus, version: r.version });
        setMsg(`Google'a kaydedildi${r.unsaved ? " ve Google'dan geri okunarak doğrulandı" : ""}: ${r.items} ürün${before !== r.items ? ` (önceden ${before})` : ""} ✓ Haritalar ve Arama'da ne zaman görüneceğine Google karar verir.`);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === "google_menu_changed" && (await ask("Google'daki menü siz bu ekranı açtıktan sonra değişmiş.\n\nYine de kaydederseniz sizin düzenlediğiniz hali geçerli olur, oradaki yeni değişiklik silinir.", "Yine de kaydet"))) return save(true);
      setErr(errorText(e));
    }
    setBusy(false);
  };

  const sync = async () => {
    const n = site?.items.filter((i) => i.available).length ?? 0;
    if (!(await ask(`Google'daki menünün TAMAMI, sitedeki yayınlanmış menüyle (${n} ürün) değiştirilecek. Bu ekranda yaptığınız düzenlemeler de silinir. Devam edilsin mi?`, "Değiştir"))) return;
    setBusy(true); setErr(""); setMsg("");
    try { const r = await api.syncGoogleMenu(); await load(); setMsg(`Google menüsü güncellendi: ${r.items} ürün ✓`); }
    catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };

  const saveItem = (at: ItemEdit, target: string, value: GItem) => {
    change((menus) => {
      const [m, s] = target.split(":").map(Number);
      const to = menus[m].sections![s];
      if (at.i === null) (to.items ??= []).push(value);
      else if (at.m === m && at.s === s) to.items![at.i] = value;
      else { menus[at.m].sections![at.s].items!.splice(at.i, 1); (to.items ??= []).push(value); }
    });
    setItem(null);
  };
  const saveSection = (at: SectionEdit, name: string, description: string) => {
    change((menus) => {
      if (!menus.length) menus.push({ labels: [{ displayName: "Menü", languageCode: "tr" }], sections: [] });
      const list = (menus[at.m].sections ??= []);
      if (at.s === null) list.push({ labels: relabel(undefined, name, description), items: [] });
      else list[at.s].labels = relabel(list[at.s].labels, name, description);
    });
    setSection(null);
  };
  const removeItem = async (m: number, s: number, i: number, name: string) => {
    if (await ask(`"${name}" Google menüsünden silinsin mi?\n\n"Google'a kaydet" deyince Google'dan kalkar. Sitedeki menünüz değişmez.`, "Sil")) change((menus) => { menus[m].sections![s].items!.splice(i, 1); });
  };
  const removeSection = async (m: number, s: number, sec: GSection) => {
    if (await ask(`"${nameOf(sec)}" kategorisi ve içindeki ${sec.items?.length ?? 0} ürün silinsin mi?\n\n"Google'a kaydet" deyince Google'dan kalkar. Sitedeki menünüz değişmez.`, "Sil")) change((menus) => { menus[m].sections!.splice(s, 1); });
  };

  const menus = draft?.menus ?? [];
  const targets = menus.flatMap((m, mi) => (m.sections ?? []).map((s, si) => ({ value: `${mi}:${si}`, label: menus.length > 1 ? `${nameOf(m)} › ${nameOf(s)}` : nameOf(s) })));

  return (
    <div className="space-y-4 pt-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-3xl">Google'daki menü</h1>
        <button className="btn-ghost" disabled={busy} onClick={async () => { if (!dirty || (await ask("Kaydedilmemiş değişiklikler silinip menü Google'dan yeniden okunsun mu?", "Yeniden oku"))) { setMsg(""); load(); } }}><RefreshCw size={18} /> Yenile</button>
      </div>
      <p className="opacity-80">Buradaki düzenlemeler yalnızca Google Haritalar ve Arama'daki menünüzü değiştirir, sitedeki menü aynı kalır.</p>
      {msg && <p role="status" className="font-semibold text-green-700 dark:text-green-300">{msg}</p>}
      {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}

      {draft && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-espresso/10 bg-cream/95 p-3 backdrop-blur dark:border-cream/15 dark:bg-espresso/95">
          <span className="mr-auto pl-1">{dirty ? <b className="text-amber-700 dark:text-amber-300">Google'da olmayan değişiklikler var</b> : `${count(menus)} ürün`}</span>
          {dirty && <button className="btn-ghost" disabled={busy} onClick={async () => { if (await ask("Yaptığınız değişiklikler silinsin mi?", "Sil")) setDraft({ ...draft, menus: copy(draft.saved) }); }}><Undo2 size={18} /> Vazgeç</button>}
          <button className="btn-ghost" disabled={busy} onClick={() => setSection({ m: 0, s: null })}><Plus size={18} /> Kategori</button>
          <button className="btn-ghost" disabled={busy || !targets.length} onClick={() => { const [m, s] = targets[0].value.split(":").map(Number); setItem({ m, s, i: null }); }}><Plus size={18} /> Ürün</button>
          <button className="btn-primary" disabled={busy || !dirty} onClick={() => save()}><Save size={18} /> {busy ? "Bekleyin…" : "Google'a kaydet"}</button>
        </div>
      )}

      {!draft && <div className="card">{busy ? "Google'daki menü okunuyor…" : "Menü okunamadığı için düzenleme kapalı. Yenile'ye basıp tekrar deneyin."}</div>}
      {draft && !targets.length && <div className="card opacity-80">Google'da henüz menü yok. "Kategori" ile başlayın ya da aşağıdan sitedeki menüyü gönderin.</div>}
      {menus.map((m, mi) => (m.sections ?? []).map((s, si) => (
        <section key={`${mi}:${si}`} className="card" aria-label={nameOf(s)}>
          <div className="mb-2 flex items-center gap-2">
            <div className="min-w-0 flex-1"><h2 className="text-xl">{menus.length > 1 ? `${nameOf(m)} › ` : ""}{nameOf(s)}</h2>{s.labels?.[0]?.description && <p className="text-sm opacity-70">{s.labels[0].description}</p>}</div>
            <button className="btn-ghost !px-3" disabled={busy} onClick={() => setItem({ m: mi, s: si, i: null })} aria-label={`${nameOf(s)} kategorisine ürün ekle`}><Plus size={18} /></button>
            <button className="btn-ghost !px-3" disabled={busy} onClick={() => setSection({ m: mi, s: si })} aria-label={`${nameOf(s)} kategorisini düzenle`}><Pencil size={18} /></button>
            <button className="btn-ghost !px-3" disabled={busy} onClick={() => removeSection(mi, si, s)} aria-label={`${nameOf(s)} kategorisini sil`}><Trash2 size={18} /></button>
          </div>
          {(s.items ?? []).map((i, ii) => (
            <div key={ii} className="flex items-center gap-2 border-t border-espresso/10 py-2 dark:border-cream/10">
              <div className="min-w-0 flex-1"><div className="font-semibold">{nameOf(i)}</div>{i.labels?.[0]?.description && <div className="truncate text-sm opacity-70">{i.labels[0].description}</div>}</div>
              <span className={`whitespace-nowrap ${i.attributes?.price ? "" : "text-sm opacity-60"}`}>{priceText(i.attributes?.price)}</span>
              <button className="btn-ghost !px-3" disabled={busy} onClick={() => setItem({ m: mi, s: si, i: ii })} aria-label={`${nameOf(i)} düzenle`}><Pencil size={18} /></button>
              <button className="btn-ghost !px-3" disabled={busy} onClick={() => removeItem(mi, si, ii, nameOf(i))} aria-label={`${nameOf(i)} sil`}><Trash2 size={18} /></button>
            </div>
          ))}
          {!s.items?.length && <p className="text-sm text-amber-700 dark:text-amber-300">Bu kategori boş. Ürün eklemezseniz Google'a gönderilmez.</p>}
        </section>
      )))}

      <div className="card space-y-3">
        <h2 className="text-xl">Sitedeki menüyü olduğu gibi gönder</h2>
        <p className="opacity-80">Google'daki menünün tamamını <b>Menü</b> ekranında yayınladığınız menüyle değiştirir. Tükenmiş ürünler gönderilmez.</p>
        <button className="btn-ghost" disabled={busy || !site} onClick={sync}><UploadCloud /> Sitedeki menüyü Google'a gönder</button>
        {!site && <p className="text-amber-700 dark:text-amber-300">Önce Menü ekranından menüyü Yayınlayın.</p>}
      </div>

      {item && <ItemModal value={item.i === null ? null : menus[item.m].sections![item.s].items![item.i]} target={`${item.m}:${item.s}`} targets={targets} onClose={() => setItem(null)} onSave={(t, v) => saveItem(item, t, v)} />}
      {section && <SectionModal value={section.s === null ? null : menus[section.m].sections![section.s]} onClose={() => setSection(null)} onSave={(n, d) => saveSection(section, n, d)} />}
    </div>
  );
}

const fold = (v: string) => v.trim().toLocaleLowerCase("tr");
const SendHint = () => <p className="text-sm opacity-70">Google'a gitmesi için ardından üstteki <b>Google'a kaydet</b> düğmesine basın.</p>;

function ItemModal({ value, target, targets, onClose, onSave }: { value: GItem | null; target: string; targets: { value: string; label: string }[]; onClose: () => void; onSave: (target: string, v: GItem) => void }) {
  const old = value?.attributes?.price;
  const oldText = old ? String(priceValue(old)).replace(".", ",") : "";
  const [name, setName] = useState(value?.labels?.[0]?.displayName ?? "");
  const [description, setDescription] = useState(value?.labels?.[0]?.description ?? "");
  const [price, setPrice] = useState(oldText);
  const [to, setTo] = useState(target);
  const clean = price.trim().replace(",", ".");
  const priceOk = !clean || /^\d{1,7}(\.\d{1,2})?$/.test(clean);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const attributes = { ...(value?.attributes ?? {}) };
    if (!clean) delete attributes.price;
    else if (price.trim() !== oldText) {
      const [units, cents = ""] = clean.split(".");
      attributes.price = { currencyCode: old?.currencyCode ?? "TRY", units, nanos: Number(cents.padEnd(2, "0")) * 1e7 };
    }
    onSave(to, { ...(value ?? {}), labels: relabel(value?.labels, name.trim(), description.trim()), attributes });
  };
  return (
    <Modal title={value ? "Ürünü düzenle" : "Yeni ürün"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Ürün adı"><input className="field" autoFocus required maxLength={140} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Açıklama"><textarea className="field" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={`Fiyat (${!old || old.currencyCode === "TRY" ? "₺" : old.currencyCode})`}><input className="field" inputMode="decimal" placeholder="Boş bırakılabilir" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Kategori"><select className="field" value={to} onChange={(e) => setTo(e.target.value)}>{targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></Field>
        </div>
        {!priceOk && <p className="font-semibold text-red-600 dark:text-red-400">Fiyatı yalnızca rakamla yazın. Örnek: 120 ya da 120,50</p>}
        {!!description.trim() && fold(description) === fold(name) && <p className="text-amber-700 dark:text-amber-300">Açıklama ürün adıyla aynı. Google bunu Haritalar'da göstermeyebilir; içeriğini ya da özelliğini yazın.</p>}
        <SendHint />
        <button className="btn-primary" disabled={!name.trim() || !priceOk}>Listeye uygula</button>
      </form>
    </Modal>
  );
}

function SectionModal({ value, onClose, onSave }: { value: GSection | null; onClose: () => void; onSave: (name: string, description: string) => void }) {
  const [name, setName] = useState(value?.labels?.[0]?.displayName ?? "");
  const [description, setDescription] = useState(value?.labels?.[0]?.description ?? "");
  return (
    <Modal title={value ? "Kategoriyi düzenle" : "Yeni kategori"} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(name.trim(), description.trim()); }} className="space-y-4">
        <Field label="Kategori adı"><input className="field" autoFocus required maxLength={140} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Açıklama"><input className="field" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <SendHint />
        <button className="btn-primary" disabled={!name.trim()}>Listeye uygula</button>
      </form>
    </Modal>
  );
}
