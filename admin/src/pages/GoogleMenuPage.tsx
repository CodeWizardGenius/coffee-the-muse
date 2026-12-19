import { useEffect, useState } from "react";
import { UploadCloud } from "lucide-react";
import { api, errorText } from "../api/client";
import type { MenuDoc } from "../api/types";

export function GoogleMenuPage() {
  const [site, setSite] = useState<MenuDoc | null>(null);
  const [google, setGoogle] = useState<any>(null);
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getContent<MenuDoc>("menu").then((r) => setSite(r.data.content?.published ?? null)).catch(() => {});
    api.googleMenu().then((r) => setGoogle(r.menu)).catch((e) => setErr(errorText(e)));
  }, []);

  const sync = async () => {
    const n = site?.items.filter((i) => i.available).length ?? 0;
    if (!window.confirm(`Google'daki menünüz, sitedeki yayınlanmış menüyle (${n} ürün) DEĞİŞTİRİLECEK. Devam edilsin mi?`)) return;
    setBusy(true); setErr(""); setMsg("");
    try { const r = await api.syncGoogleMenu(); setMsg(`Google menüsü güncellendi: ${r.items} ürün ✓`); api.googleMenu().then((x) => setGoogle(x.menu)).catch(() => {}); }
    catch (e) { setErr(errorText(e)); }
    setBusy(false);
  };

  const gsections = google?.menus?.[0]?.sections ?? [];
  return (
    <div className="space-y-4 pt-6">
      <h1 className="text-3xl">Google'daki menü</h1>
      <p className="text-lg opacity-80">Ürün ve fiyatlarınızı yalnızca <b>Menü</b> ekranında düzenleyin; buradan tek tuşla Google Haritalar / Arama'daki menünüze gönderin. Tükenmiş ürünler Google'a gönderilmez.</p>
      <button className="btn-primary" disabled={busy || !site} onClick={sync}><UploadCloud /> {busy ? "Gönderiliyor…" : "Menüyü Google'a gönder"}</button>
      {!site && <p className="text-amber-700">Önce Menü ekranından menüyü Yayınlayın.</p>}
      {msg && <p className="font-semibold text-green-700 dark:text-green-300">{msg}</p>}
      {err && <p className="font-semibold text-red-600">{err}</p>}
      <div className="card"><h2 className="mb-2 text-xl">Şu an Google'da görünen</h2>
        {gsections.length ? gsections.map((s: any, n: number) => (
          <div key={n} className="mb-3"><b>{s.labels?.[0]?.displayName}</b>
            {(s.items || []).map((i: any, m: number) => { const p = i.attributes?.price; return <div key={m} className="flex justify-between border-b border-espresso/10 py-1"><span>{i.labels?.[0]?.displayName}</span><span>{p ? `${p.units} ₺` : ""}</span></div>; })}</div>
        )) : <p className="opacity-60">Google'da henüz menü yok ya da okunamadı.</p>}
      </div>
    </div>
  );
}
