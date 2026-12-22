import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Upload, Megaphone, ExternalLink } from "lucide-react";
import { api, fetchSiteJson, SITE_URL } from "../api/client";
import { useAuth } from "../lib/auth";
import { fmtDate } from "../components/ui";
import { actionText, actorText, CONTENT_NAMES, targetText } from "../lib/audit";
import type { AuditRow, MenuDoc, SiteDoc, User } from "../api/types";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Yayındaki içerik; uygulamadan yayın yapılmadıysa sitenin kendi verisi. */
const live = async <T,>(key: string) => (await api.getContent<T>(key)).data.content?.published ?? fetchSiteJson<T>(key);

export function Dashboard() {
  const { user } = useAuth();
  const [menu, setMenu] = useState<MenuDoc | null>(null);
  const [site, setSite] = useState<SiteDoc | null>(null);
  const [log, setLog] = useState<AuditRow[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [recent, setRecent] = useState<{ key: string; updated_at: number; updated_by: string }[]>([]);

  useEffect(() => {
    live<MenuDoc>("menu").then(setMenu).catch(() => {});
    if (user?.role === "admin") {
      live<SiteDoc>("site").then(setSite).catch(() => {});
      api.users().then((r) => setUsers(r.users)).catch(() => {});
      api.audit({}).then((r) => setLog(r.items.slice(0, 10))).catch(() => {});
    }
    api.listContent().then((r) => setRecent(r.data.items.sort((a, b) => b.updated_at - a.updated_at).slice(0, 5))).catch(() => {});
  }, [user]);

  const items = menu?.items ?? [];
  const today = site?.hours?.[DAYS[new Date().getDay()]];
  const now = new Date().toTimeString().slice(0, 5);
  const isOpen = today && !today.closed && now >= today.open && (today.close === "24:00" || today.close <= today.open || now < today.close);

  return (
    <div className="space-y-6 pt-6">
      <h1 className="text-3xl">Merhaba {user?.name || ""} ☕</h1>
      <div className="grid gap-4 md:grid-cols-4">
        <div className="card"><div className="text-4xl font-serif">{menu ? items.length : "…"}</div>Toplam ürün</div>
        <div className="card"><div className="text-4xl font-serif">{items.filter((i) => i.available !== false).length} / {items.filter((i) => i.available === false).length}</div>Aktif / pasif</div>
        {site && <div className="card"><div className="text-xl font-serif">{today ? (today.closed ? "Bugün kapalı" : `${today.open} – ${today.close}`) : "—"}</div>Bugünün saatleri</div>}
        {site && <div className="card"><div className={`text-2xl font-serif ${isOpen ? "text-green-600" : "text-red-600"}`}>{isOpen ? "Şu an açık" : "Şu an kapalı"}</div>Durum</div>}
      </div>
      <div className="flex flex-wrap gap-3">
        <Link className="btn-primary" to="/stok">Var / Tükendi</Link>
        <Link className="btn-primary" to="/yorumlar">Google yorumlarına cevap ver</Link>
        <Link className="btn-ghost" to="/menu?yeni=1"><Plus /> Yeni ürün ekle</Link>
        <Link className="btn-ghost" to="/galeri"><Upload /> Fotoğraf yükle</Link>
        <Link className="btn-ghost" to="/duyurular"><Megaphone /> Duyuru yayınla</Link>
        <a className="btn-ghost" href={SITE_URL} target="_blank" rel="noreferrer"><ExternalLink /> Siteyi görüntüle ↗</a>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card"><h2 className="mb-3 text-xl">Son güncellenen içerikler</h2>
          {recent.map((r) => <div key={r.key} className="flex flex-wrap justify-between gap-x-3 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><span>{CONTENT_NAMES[r.key] ?? r.key}</span><span className="min-w-0 text-sm opacity-70">{r.updated_by} · {fmtDate(r.updated_at)}</span></div>)}
          {!recent.length && <p className="opacity-60">Henüz kayıt yok.</p>}
        </div>
        {user?.role === "admin" && <div className="card"><h2 className="mb-3 text-xl">Son değişiklikler</h2>
          {log.map((r) => <div key={r.id} className="border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><div><b>{actorText(r, users)}</b> · {actionText(r)}</div>{targetText(r) && <div className="line-clamp-2 text-sm opacity-70">{targetText(r)}</div>}<div className="text-xs opacity-60">{fmtDate(r.ts)}</div></div>)}
          {!log.length && <p className="opacity-60">Henüz kayıt yok.</p>}
        </div>}
      </div>
    </div>
  );
}
