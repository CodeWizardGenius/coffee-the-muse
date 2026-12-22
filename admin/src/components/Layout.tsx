import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { CheckCircle2, MessageSquare, MapPin, BarChart3, Coffee, Home, Image, Megaphone, Store, Search, Users, History, Trash2, Settings, Menu as MenuIcon, LogOut, WifiOff, Moon, Sun, ExternalLink } from "lucide-react";
import { useAuth } from "../lib/auth";
import { NotificationBell } from "./NotificationBell";
import { queueSize, SITE_URL } from "../api/client";

const NAV = [
  { to: "/", label: "Gösterge Paneli", icon: BarChart3, end: true },
  { to: "/stok", label: "Var / Tükendi", icon: CheckCircle2 },
  { to: "/yorumlar", label: "Google Yorumlar", icon: MessageSquare },
  { to: "/menu", label: "Menü (fiyat, ürün)", icon: Coffee },
  { to: "/google-menu", label: "Google'daki Menü", icon: MapPin },
  { to: "/anasayfa", label: "Ana Sayfa", icon: Home },
  { to: "/galeri", label: "Galeri", icon: Image },
  { to: "/duyurular", label: "Duyurular", icon: Megaphone },
  { to: "/isletme", label: "İşletme Bilgileri", icon: Store, admin: true },
  { to: "/ayarlar", label: "SEO ve Ayarlar", icon: Settings, admin: true },
  { to: "/kullanicilar", label: "Kullanıcılar", icon: Users, admin: true },
  { to: "/gecmis", label: "İşlem Geçmişi", icon: History, admin: true },
  { to: "/cop", label: "Çöp Kutusu", icon: Trash2 }
];

export function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(true);
  const [online, setOnline] = useState(navigator.onLine);
  const [dark, setDark] = useState(() => localStorage.getItem("muse-theme") ? localStorage.getItem("muse-theme") === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
  const search = useRef<HTMLInputElement>(null);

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

  const guard = (e: React.MouseEvent) => {
    if ((window as any).__museDirty && !window.confirm("Kaydedilmemiş değişiklikler var. Yine de ayrılmak istiyor musunuz?")) e.preventDefault();
  };

  return (
    <div className="flex min-h-screen">
      <aside className={`${open ? "w-64" : "w-20"} shrink-0 bg-espresso p-3 text-cream transition-all`}>
        <div className={`mb-4 flex items-center gap-3 ${open ? "pl-2" : "flex-col"}`}>
          <img src="./logo-mark.svg" alt="" className="h-11 w-11 shrink-0" />
          {open && <span className="flex-1 whitespace-nowrap font-serif text-xl">The Muse</span>}
          <button className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Menüyü daralt" : "Menüyü genişlet"}><MenuIcon /></button>
        </div>
        <nav className="space-y-1">
          {NAV.filter((n) => !n.admin || user?.role === "admin").map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={guard} title={label}
              className={({ isActive }) => `flex min-h-[48px] items-center gap-3 rounded-xl px-3 ${isActive ? "bg-caramel text-espresso" : "hover:bg-white/10"}`}>
              <Icon size={22} /> {open && <span>{label}</span>}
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
        <header className="flex items-center gap-4 border-b border-espresso/10 px-6 py-3 dark:border-cream/15">
          <div className="relative max-w-md flex-1">
            <Search className="absolute left-3 top-3.5 opacity-50" size={20} />
            <input ref={search} className="field pl-10" placeholder="Ara… (Ctrl+K)" onKeyDown={(e) => { if (e.key === "Enter") nav(`/menu?ara=${encodeURIComponent((e.target as HTMLInputElement).value)}`); }} />
          </div>
          <a className="btn-ghost" href={SITE_URL} target="_blank" rel="noreferrer"><ExternalLink size={18} /> Siteyi görüntüle</a>
          <NotificationBell />
          <button className="btn-ghost !px-3" onClick={() => { localStorage.setItem("muse-theme", dark ? "light" : "dark"); setDark(!dark); }} aria-label="Tema">{dark ? <Sun /> : <Moon />}</button>
          <div className="text-right text-sm"><div className="font-semibold">{user?.name || user?.email}</div><div className="opacity-60">{user?.role === "admin" ? "Yönetici" : "Editör"}</div></div>
          <button className="btn-ghost !px-3" onClick={logout} aria-label="Çıkış"><LogOut /></button>
        </header>
        <main className="flex-1 overflow-auto px-6 pb-10"><Outlet /></main>
      </div>
    </div>
  );
}
