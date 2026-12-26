import { useEffect, useState } from "react";
import { Bell, Construction, MessageCircle, Power, Send } from "lucide-react";
import { useContent } from "../lib/useContent";
import { ContentPage } from "../components/PublishBar";
import { Field, Notice, Pill, Toggle } from "../components/ui";
import { SEO } from "../lib/siteDefaults";
import { ask } from "../lib/dialog";
import { useNotifications } from "../lib/notifications";
import { api, errorText, SITE_URL } from "../api/client";
import type { MaintenanceDoc, SeoDoc } from "../api/types";

export function SettingsPage() {
  const seo = useContent<SeoDoc>("seo", SEO);
  const { title, description } = seo.data;
  const count = (n: number, best: number) => <span className={n > best ? "font-semibold text-amber-700 dark:text-amber-300" : ""}>{n} harf{n > best ? `; Google yaklaşık ${best} harften sonrasını göstermez` : ""}</span>;
  return (
    <ContentPage title="Site ve Bildirimler" c={seo}>
      <div className="space-y-5">
        <Maintenance />
        <section className="card"><h2 className="mb-3 text-xl">Google'da nasıl görünür?</h2>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              <Field label="Başlık" hint={count(title.length, 60)}><input className="field" value={title} onChange={(e) => seo.update({ ...seo.data, title: e.target.value })} /></Field>
              <Field label="Kısa tanıtım" hint={count(description.length, 160)}><textarea className="field" rows={4} value={description} onChange={(e) => seo.update({ ...seo.data, description: e.target.value })} /></Field>
            </div>
            <div><span className="label">Örnek görünüm</span><div className="rounded-xl bg-white p-4 text-stone-800"><div className="truncate text-sm text-stone-600">{SITE_URL.replace(/^https?:\/\//, "")}</div><div className="truncate text-lg text-blue-800">{title || "Başlık"}</div><div className="line-clamp-2 text-sm">{description}</div></div>
              <p className="mt-2 text-sm opacity-70">Değişiklik Yayınla'ya basınca siteye çıkar. Google'da görünmesi günler sürebilir. WhatsApp ve sosyal medyadaki önizleme buradan değişmez.</p></div>
          </div></section>
        <div className="grid items-start gap-5 lg:grid-cols-2"><div className="space-y-5"><Autostart /><ThisComputer /></div><WhatsApp /></div>
      </div>
    </ContentPage>
  );
}

/** Bakım modu taslak beklemez: onaylanınca sitede hemen açılır ya da kapanır. */
function Maintenance() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { api.getContent<MaintenanceDoc>("maintenance").then((r) => setOn(r.data.content?.published?.enabled === true)).catch((e) => setErr(errorText(e))); }, []);
  const change = async () => {
    const next = !on;
    if (!(await ask(next ? "Site ziyarete kapatılsın mı?\n\nMüşteriler menü yerine “Kısa bir mola veriyoruz ☕” yazısını görür. Siz yeniden açana dek kapalı kalır." : "Site yeniden ziyarete açılsın mı?", next ? "Siteyi kapat" : "Siteyi aç"))) return;
    setBusy(true); setErr(""); setMsg("");
    try { const r: any = await api.publish("maintenance", { enabled: next }); setOn(next); setMsg(r?.queued ? "İnternet yok. Bağlantı gelince uygulanacak." : next ? "Site bakım modunda." : "Site yeniden açık ✓"); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return <section className={`card space-y-3 ${on ? "!border-red-700 dark:!border-red-500" : ""}`}>
    <div className="flex flex-wrap items-center gap-4"><Construction size={28} className="shrink-0" />
      <div className="mr-auto min-w-0"><div className="flex flex-wrap items-center gap-3"><h2 className="text-xl">Bakım modu</h2>{on !== null && <Pill tone={on ? "bad" : "ok"}>{on ? "Site ziyarete kapalı" : "Site açık"}</Pill>}</div><p className="opacity-80">Açıkken müşteriler site yerine "Kısa bir mola veriyoruz ☕" yazısını görür.</p></div>
      <button className={on ? "btn-primary" : "btn-ghost"} disabled={busy || on === null} onClick={change}>{on ? "Siteyi yeniden aç" : "Siteyi geçici kapat"}</button></div>
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}
  </section>;
}

/** Kayıt bu bilgisayarın Windows'undadır (electron/autostart.cjs). Tarayıcıda ve geliştirme penceresinde görünmez. */
function Autostart() {
  const set = (window as any).muse?.autostart as ((on?: boolean) => Promise<boolean | null>) | undefined;
  const [on, setOn] = useState<boolean | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { set?.().then(setOn).catch(() => {}); }, []);
  if (!set || on === null) return null;
  const change = async (next: boolean) => {
    setErr("");
    try { const now = await set(next); setOn(now); if (now !== next) throw new Error(); }
    catch { setErr("Windows bu ayarı değiştirmeye izin vermedi."); }
  };
  return <section className="card"><h2 className="flex items-center gap-2 text-xl"><Power size={20} /> Otomatik başlatma</h2><p className="mt-1 opacity-80">Windows açılınca uygulama kendiliğinden gelir. Yalnızca bu bilgisayar için geçerlidir.</p>
    <Toggle label="Bilgisayar açılınca başlat" checked={on} onChange={change} />
    {err && <Notice error>{err}</Notice>}</section>;
}

function ThisComputer() {
  const { sound, setSound, desktop, setDesktop, test } = useNotifications();
  return <section className="card"><h2 className="flex items-center gap-2 text-xl"><Bell size={20} /> Bu bilgisayardaki bildirimler</h2><p className="mt-1 opacity-80">Masa çağrısı ya da yeni Google yorumu gelince.</p>
    <Toggle label="Ses çal" checked={sound} onChange={setSound} /><Toggle label="Windows bildirimi göster" checked={desktop} onChange={setDesktop} />
    <button className="btn-ghost mt-2" onClick={test}><Bell size={18} /> Dene</button></section>;
}

function WhatsApp() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { api.notifyStatus().then((r) => setOn(r.configured)).catch((e) => setErr(errorText(e))); }, []);
  const send = async () => {
    if (!(await ask("Kayıtlı numaralara deneme mesajı gönderilsin mi?", "Gönder"))) return;
    setBusy(true); setErr(""); setMsg("");
    try { await api.notifyTest(); setMsg("Deneme mesajı gönderildi ✓"); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return <section className="card space-y-3"><div className="flex flex-wrap items-center gap-3"><h2 className="flex items-center gap-2 text-xl"><MessageCircle size={20} /> WhatsApp bildirimi</h2>{on !== null && <Pill tone={on ? "ok" : "plain"}>{on ? "Kurulu" : "Kurulu değil"}</Pill>}</div>
    <p className="opacity-80">Google'da yeni yorum yazılınca telefonunuza mesaj gelir. 15 dakikada bir kontrol edilir.</p>
    {on === false && <p>Kurulum adımları projenin README dosyasında.</p>}
    {on && <button className="btn-ghost" disabled={busy} onClick={send}><Send size={18} /> {busy ? "Gönderiliyor…" : "Deneme mesajı gönder"}</button>}
    {err ? <Notice error>{err}</Notice> : msg && <Notice>{msg}</Notice>}</section>;
}
