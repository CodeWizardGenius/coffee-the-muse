import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { CheckCircle2, MessageSquare, MapPin, BarChart3, Coffee, Home, Image, Megaphone, Store, Search, Users, History, Trash2, Settings, Menu as MenuIcon, LogOut, WifiOff, Moon, Sun, ExternalLink, Youtube as YoutubeIcon, Armchair, Tags, Receipt, HeartHandshake } from "lucide-react";
import { confirmLeave } from "../lib/dialog";
import { useAuth } from "../lib/auth";
import { NotificationBell } from "./NotificationBell";
import { hasResume, YouTube } from "./YouTube";
import { queueSize, SITE_URL } from "../api/client";

const NAV = [
  { to: "/", label: "Gösterge Paneli", icon: BarChart3, end: true },
  { to: "/masalar", label: "Masalar ve Kasa", icon: Armchair },
  { to: "/kasa-urunleri", label: "Kasa Ürünleri", icon: Tags },
  { to: "/rapor", label: "Satış Raporu", icon: Receipt, admin: true },
  { to: "/musteriler", label: "Müşteri Devamlılığı", icon: HeartHandshake, admin: true },
  { to: "/stok", label: "Var / Tükendi", icon: CheckCircle2 },
  { to: "/yorumlar", label: "Google Yorumlar", icon: MessageSquare },
  { to: "/menu", label: "Menü (fiyat, ürün)", icon: Coffee },
  { to: "/google-menu", label: "Google'daki Menü", icon: MapPin },
  { to: "/anasayfa", label: "Ana Sayfa", icon: Home },
  { to: "/galeri", label: "Galeri", icon: Image },
  { to: "/duyurular", label: "Duyurular", icon: Megaphone },
  { to: "/youtube", label: "YouTube", icon: YoutubeIcon },
  { to: "/isletme", label: "İşletme Bilgileri", icon: Store, admin: true },
  { to: "/ayarlar", label: "SEO ve Ayarlar", icon: Settings, admin: true },
  { to: "/kullanicilar", label: "Kullanıcılar", icon: Users, admin: true },
  { to: "/gecmis", label: "İşlem Geçmişi", icon: History, admin: true },
  { to: "/cop", label: "Çöp Kutusu", icon: Trash2 }
];

// Dar pencerede yan menü kendiliğinden simgelere iner, genişleyince açılır.
const WIDE = "(min-width: 1100px)";

export function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(() => matchMedia(WIDE).matches);
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const onYouTube = pathname === "/youtube";
  const [youTubeOpen, setYouTubeOpen] = useState(hasResume);
  useEffect(() => { if (onYouTube) setYouTubeOpen(true); }, [onYouTube]);
  const [online, setOnline] = useState(navigator.onLine);
  const [dark, setDark] = useState(() => localStorage.getItem("muse-theme") ? localStorage.getItem("muse-theme") === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const wide = matchMedia(WIDE);
    const h = () => setOpen(wide.matches);
    wide.addEventListener("change", h);
    return () => wide.removeEventListener("change", h);
  }, []);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  // Tepsi menüsü "Bakım modunu aç/kapat": Ayarlar ekranına götürür (yetki sunucuda kontrol edilir)
  useEffect(() => (window as any).muse?.onToggleMaintenance?.(() => nav("/ayarlar")), [nav]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); window.dispatchEvent(new Event("muse-save")); }
      if (k === "n") { e.preventDefault(); nav("/menu?yeni=1"); }
      if (k === "k") { e.preventDefault(); search.current?.focus(); }
    };
    window.addEventListener("keydown", keys);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("keydown", keys); };
  }, [nav]);

  const guard = async (e: React.MouseEvent, to: string) => {
    if (!(window as any).__museDirty) return;
    e.preventDefault();
    if (await confirmLeave()) nav(to);
  };

  return (
    <div className="flex h-full">
      <aside className={`${open ? "w-64" : "w-20"} shrink-0 overflow-y-auto overflow-x-hidden bg-espresso p-3 text-cream transition-all dark:border-r dark:border-cream/10`}>
        <div className={`mb-4 flex items-center gap-3 ${open ? "pl-2" : "flex-col"}`}>
          <img src="./logo-mark.svg" alt="" className="h-11 w-11 shrink-0" />
          {open && <span className="flex-1 whitespace-nowrap font-serif text-xl">The Muse</span>}
          <button className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Menüyü daralt" : "Menüyü genişlet"}><MenuIcon /></button>
        </div>
        <nav className="space-y-1">
          {NAV.filter((n) => !n.admin || user?.role === "admin").map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={(e) => guard(e, to)} title={label}
              className={({ isActive }) => `flex min-h-[48px] items-center gap-3 rounded-xl px-3 ${open ? "" : "justify-center"} ${isActive ? "bg-caramel text-espresso" : "hover:bg-white/10"}`}>
              <Icon size={22} className="shrink-0" /> {open && <span>{label}</span>}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {!online && (
          <div className="flex items-center gap-2 bg-amber-500 px-6 py-2 font-medium text-espresso">
            <WifiOff size={18} /> Çevrimdışı – değişiklikler bağlantı gelince kaydedilecek{queueSize() ? ` (${queueSize()} bekliyor)` : ""}
          </div>
        )}
        <header className="app-header shrink-0 border-b border-espresso/10 pl-6 py-3 dark:border-cream/15"><div className="page flex items-center gap-4">
          <div className="relative mr-auto min-w-0 max-w-md flex-1">
            <Search className="absolute left-3 top-3.5 opacity-50" size={20} />
            <input ref={search} className="field pl-10" placeholder="Ara… (Ctrl+K)" onKeyDown={(e) => { if (e.key === "Enter") nav(`/menu?ara=${encodeURIComponent((e.target as HTMLInputElement).value)}`); }} />
          </div>
          <a className="btn-ghost" href={SITE_URL} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Siteyi görüntüle</a>
          <NotificationBell />
          <button className="btn-ghost !px-3" onClick={() => { localStorage.setItem("muse-theme", dark ? "light" : "dark"); setDark(!dark); }} aria-label="Tema">{dark ? <Sun /> : <Moon />}</button>
          <div className="text-right text-sm"><div className="font-semibold">{user?.name || user?.email}</div><div className="opacity-60">{user?.role === "admin" ? "Yönetici" : "Editör"}</div></div>
          <button className="btn-ghost !px-3" onClick={logout} aria-label="Çıkış"><LogOut /></button>
        </div></header>
        <div className="relative min-h-0 flex-1">
          <main ref={main} className="h-full overflow-auto px-6 pb-10"><div className="page"><Outlet /></div></main>
          {youTubeOpen && <YouTube visible={onYouTube} />}
        </div>
      </div>
    </div>
  );
}
