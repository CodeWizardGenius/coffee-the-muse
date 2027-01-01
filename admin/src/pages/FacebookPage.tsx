import { useEffect, useState } from "react";
import { CheckCircle2, Clock, ExternalLink, Facebook, RefreshCw, Save, Store, Undo2 } from "lucide-react";
import { api, fetchSiteJson } from "../api/client";
import { DAYS, Times } from "./BusinessPage";
import { Empty, Field, Loading, Notice, Pill, Toggle } from "../components/ui";
import { ask } from "../lib/dialog";
import { changedKeys, DAY_KEYS, FIELDS, fromSite, pageError, pageReason, setDay, type FieldKey } from "../lib/facebook";
import type { FacebookPage as Info, FacebookState, SiteDoc } from "../api/types";

const names = (keys: string[]) => keys.map((k) => FIELDS[k as FieldKey][0]).join(", ");

export function FacebookPage() {
  const [state, setState] = useState<FacebookState | null>(null);
  const [draft, setDraft] = useState<Info | null>(null);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const page = state?.page ?? null;
  const changed = page && draft ? changedKeys(page, draft) : [];
  const dirty = changed.length > 0;

  const load = async () => {
    setBusy(true); setErr(""); setMsg("");
    try { const r = await api.facebook(); setState(r); setDraft(r.page); } catch (e) { setErr(pageError(e)); }
    setBusy(false);
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!state || !page || !draft || !dirty || busy) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await api.saveFacebook(Object.fromEntries(changed.map((k) => [k, draft[k]])));
      const failed = Object.keys(r.failed);
      // Gitmeyenler ekranda yazıldığı gibi kalır ki düzeltilip yeniden denenebilsin
      const now = r.page ?? { ...page, ...Object.fromEntries(r.waiting.map((k) => [k, draft[k]])) };
      setState({ ...state, page: now });
      setDraft({ ...now, ...Object.fromEntries([...failed, ...(r.page ? r.waiting : [])].map((k) => [k, draft[k as FieldKey]])) });
      if (r.saved.length) setMsg(`Facebook'a kaydedildi: ${names(r.saved)} ✓`);
      setErr([
        ...failed.map((k) => `${names([k])} kaydedilmedi. ${pageReason(r.failed[k])}`),
        r.waiting.length ? `Facebook isteği aldı ama ${r.page ? "şu bilgiler hâlâ eski görünüyor" : "Sayfa geri okunamadı"}: ${names(r.waiting)}. Birkaç dakika sonra Yenile'ye basıp kontrol edin.` : ""
      ].filter(Boolean).join(" "));
    } catch (e) { setErr(pageError(e)); }
    setBusy(false);
  };

  useEffect(() => {
    (window as any).__museDirty = dirty;
    const leave = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", leave); window.addEventListener("muse-save", save); // Ctrl+S
    return () => { (window as any).__museDirty = false; window.removeEventListener("beforeunload", leave); window.removeEventListener("muse-save", save); };
  });

  const up = (p: Partial<Info>) => { setDraft((d) => d && { ...d, ...p }); setMsg(""); };
  const fill = async () => {
    setErr(""); setMsg("");
    try {
      const doc = (await api.getContent<SiteDoc>("site")).data.content?.published ?? await fetchSiteJson<SiteDoc>("site");
      const next = { ...draft!, ...fromSite(doc) }, keys = changedKeys(draft!, next);
      setDraft(next);
      setMsg(keys.length ? `İşletme sayfasından alındı: ${names(keys)}. Bakıp Facebook'a kaydet'e basın.` : "Telefon, e-posta ve saatler İşletme sayfasıyla zaten aynı.");
    } catch (e) { setErr(pageError(e)); }
  };
  const undo = async () => { if (await ask("Yaptığınız değişiklikler silinsin mi?", "Sil")) { setDraft(page); setErr(""); setMsg(""); } };
  const outside = state?.link && <a className="btn-ghost" href={state.link} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Facebook'ta aç</a>;

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-4 mb-6 border-b border-espresso/10 bg-cream/95 px-4 py-2 md:-mx-6 md:px-6 backdrop-blur dark:border-cream/15 dark:bg-espresso/95">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-4xl">Facebook Sayfası</h1>
          {draft && (dirty ? <Pill tone="wait"><Clock size={14} /> Facebook'a kaydedilmedi</Pill> : <Pill tone="ok"><CheckCircle2 size={14} /> Facebook ile aynı</Pill>)}
          <div className="ml-auto flex flex-wrap gap-2">
            {outside}
            {draft && (dirty ? <button className="btn-ghost" disabled={busy} onClick={undo}><Undo2 size={18} /> Vazgeç</button>
              : <button className="btn-ghost" disabled={busy} onClick={load}><RefreshCw size={18} className={busy ? "animate-spin" : ""} /> Yenile</button>)}
            {draft && <button className="btn-primary" disabled={busy || !dirty} onClick={save}><Save size={18} /> {busy ? "Bekleyin…" : "Facebook'a kaydet"}</button>}
          </div>
        </div>
      </div>
      <div className="space-y-6">
        {msg && <Notice>{msg}</Notice>}
        {err && <Notice error>{err}</Notice>}
        {!state && (busy ? <Loading text="Facebook Sayfası okunuyor…" /> : <button className="btn-primary" onClick={load}><RefreshCw size={18} /> Yeniden dene</button>)}
        {state && !state.configured && <Empty icon={Facebook} title="Facebook bağlantısı henüz kurulmadı" text="Sayfanın bilgilerini buradan değiştirmek için Meta'dan alınacak anahtar sunucuya bir kez girilmeli. O zamana dek Sayfayı Facebook'ta düzenleyebilirsiniz." />}
        {draft && <Form d={draft} up={up} fill={fill} busy={busy} />}
      </div>
    </div>
  );
}

function Form({ d, up, fill, busy }: { d: Info; up: (p: Partial<Info>) => void; fill: () => void; busy: boolean }) {
  const input = (key: "phone" | "email" | "website", type: string) => <Field label={FIELDS[key][0]}><input className="field" type={type} value={d[key]} onChange={(e) => up({ [key]: e.target.value })} /></Field>;
  return <>
    <div className="flex flex-wrap items-center gap-2"><p className="mr-auto opacity-80">Facebook'taki Sayfanızda görünen bilgiler. Site ve Google buradan değişmez.</p>
      <button className="btn-ghost" disabled={busy} onClick={fill}><Store size={18} /> İşletme sayfasından al</button></div>
    <div className="grid items-start gap-6 2xl:grid-cols-2">
      <section className="card space-y-4"><h2 className="text-2xl">Tanıtım ve iletişim</h2>
        <Field label="Kısa tanıtım" hint={<span className={d.about.length > 100 ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>{d.about.length} / 100 harf</span>}><textarea className="field" rows={2} value={d.about} onChange={(e) => up({ about: e.target.value })} /></Field>
        <div className="grid gap-4 md:grid-cols-2">{input("phone", "tel")}{input("email", "email")}</div>
        {input("website", "url")}
        <Field label="Künye" hint="İşletmenin adı, adresi ve iletişim bilgisi. İsteğe bağlıdır, Sayfada herkes görür."><textarea className="field" rows={4} maxLength={2000} value={d.impressum} onChange={(e) => up({ impressum: e.target.value })} /></Field>
      </section>
      <div className="space-y-6">
        <section className="card"><h2 className="mb-2 text-2xl">Çalışma saatleri</h2>
          {DAYS.map(([k, label]) => { const key = DAY_KEYS[k], open = d.hours[`${key}_1_open`], close = d.hours[`${key}_1_close`] ?? "", second = d.hours[`${key}_2_open`]; const on = open !== undefined;
            return <div key={k} className="flex flex-wrap items-center gap-x-4 border-t border-espresso/10 py-1 dark:border-cream/10"><b className="w-24">{label}</b>
              <div className="w-32"><Toggle label={on ? "Açık" : "Kapalı"} checked={on} onChange={(v) => up({ hours: setDay(d.hours, key, v ? { open: "10:00", close: "24:00" } : null) })} /></div>
              {on && <Times label={label} open={open} close={close} onChange={(p) => up({ hours: setDay(d.hours, key, { open, close, ...p }) })} />}
              {second && <span className="opacity-70">ve {second} – {d.hours[`${key}_2_close`]}</span>}</div>; })}
        </section>
        <section className="card"><h2 className="text-2xl">Yalnızca Facebook'ta değişenler</h2>
          <p className="mt-1 opacity-80">Adres, kuruluş tarihi, fiyat aralığı, hizmet bölgesi, logo, kapak ve WhatsApp düğmesi. Değiştirmek için Facebook'ta aç'a basın.</p>
          {d.address && <p className="mt-2"><b>Facebook'taki adres:</b> {d.address}</p>}</section>
      </div>
    </div>
  </>;
}
