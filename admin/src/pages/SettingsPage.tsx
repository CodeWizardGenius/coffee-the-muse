import { useContent } from "../lib/useContent";
import { PublishBar } from "../components/PublishBar";
import { Field, Toggle } from "../components/ui";
import { SEO } from "../lib/siteDefaults";
import { useEffect, useState } from "react";
import { ask } from "../lib/dialog";
import { api, errorText } from "../api/client";
import type { MaintenanceDoc, SeoDoc } from "../api/types";

export function SettingsPage() {
  const seo = useContent<SeoDoc>("seo", SEO);
  const mt = useContent<MaintenanceDoc>("maintenance", { enabled: false });
  const [wa, setWa] = useState<boolean | null>(null);
  const [waMsg, setWaMsg] = useState("");
  useEffect(() => { api.notifyStatus().then((r) => setWa(r.configured)).catch(() => {}); }, []);
  const both = { status: seo.status, dirty: seo.dirty || mt.dirty, loading: false, stale: seo.stale, message: seo.message || mt.message, error: seo.error || mt.error };
  return (
    <div>
      <PublishBar {...both} onSave={() => { seo.save(); mt.save(); }} onPublish={() => { seo.publish(); mt.publish(); }} />
      <h1 className="mb-4 text-3xl">SEO ve site ayarları</h1>
      <div className="card mb-6 space-y-4">
        <Field label="Sayfa başlığı"><input className="field" value={seo.data.title} onChange={(e) => seo.update({ ...seo.data, title: e.target.value })} /></Field>
        <Field label="Meta açıklama"><textarea className="field" value={seo.data.description} onChange={(e) => seo.update({ ...seo.data, description: e.target.value })} /></Field>
        <p className="text-sm opacity-70">WhatsApp ve sosyal medya önizlemesindeki başlık ve görsel sitenin kendi dosyasındadır, buradan değişmez.</p>
      </div>
      <div className="card"><Toggle label={'Bakım modu: site "Kısa bir mola veriyoruz ☕" sayfasını gösterir'} checked={mt.data.enabled} onChange={(v) => mt.update({ enabled: v })} /></div>
      <div className="card mt-6 space-y-3"><h2 className="text-xl">WhatsApp bildirimi</h2>
        <p>Google'da yeni yorum yazılınca telefonunuza WhatsApp mesajı gelir (15 dakikada bir kontrol edilir).</p>
        <p className="font-semibold">{wa === null ? "…" : wa ? "Kurulu ✓" : "Henüz kurulmadı (kurulum README'de)."}</p>
        {wa && <button className="btn-ghost" onClick={async () => { if (!(await ask("Kayıtlı numaralara deneme mesajı gönderilsin mi?", "Gönder"))) return; try { await api.notifyTest(); setWaMsg("Deneme mesajı gönderildi ✓"); } catch (e) { setWaMsg(errorText(e)); } }}>Deneme mesajı gönder</button>}
        {waMsg && <p>{waMsg}</p>}
      </div>
    </div>
  );
}
