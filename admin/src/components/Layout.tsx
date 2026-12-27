import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ExternalLink, LogOut, Menu as MenuIcon, Moon, Settings, Sun, Trash2, WifiOff } from "lucide-react";
import { confirmLeave } from "../lib/dialog";
import { useAuth } from "../lib/auth";
import { startDeviceReports } from "../lib/deviceReport";
import { useNotifications } from "../lib/notifications";
import { GROUPS, mayOpen, ROLE_NAMES, SETTINGS, type Page } from "./nav";
import { NotificationBell } from "./NotificationBell";
import { QuickFind } from "./QuickFind";
import { hasResume, YouTube } from "./YouTube";
import { queueSize, SITE_URL } from "../api/client";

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
  const { waiting, messages, pageMessages } = useNotifications();
  const role = user?.role;
  const office = role === "admin" || role === "editor"; // garson yalnızca masaları görür
  const settings = useMemo(() => SETTINGS.filter((p) => mayOpen(p, role)), [role]);
  const groups = useMemo(() => {
    const allowed = GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => mayOpen(p, role)) })).filter((g) => g.pages.length);
    if (!office) return allowed;
    const last: Page = role === "admin" ? { to: settings[0].to, label: "Ayarlar", icon: Settings } : { to: "/cop", label: "Çöp Kutusu", icon: Trash2 };
    return allowed.map((g, i) => (i === allowed.length - 1 ? { ...g, pages: [...g.pages, last] } : g));
  }, [role, office, settings]);
  const allPages = useMemo(() => [...GROUPS.flatMap((g) => g.pages), ...SETTINGS].filter((p) => mayOpen(p, role)), [role]);
  const inSettings = settings.some((p) => p.to === pathname);
  const badge: Record<string, number | null> = { "/yorumlar": waiting, "/mesajlar": messages, "/facebook-mesajlari": pageMessages };
  /** Kaydedilmemiş değişiklik varsa sorar; aynı sayfada kalınıyorsa sormaz. */
  const go = async (to: string) => { if (to.split("?")[0] === pathname || (await confirmLeave())) nav(to); };
  const goRef = useRef(go); goRef.current = go;

  useEffect(() => {
    const wide = matchMedia(WIDE);
    const h = () => setOpen(wide.matches);
    wide.addEventListener("change", h);
    return () => wide.removeEventListener("change", h);
  }, []);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  useEffect(startDeviceReports, []);
  // Tepsi menüsü "Bakım modunu aç/kapat": Ayarlar ekranına götürür (yetki sunucuda kontrol edilir)
  useEffect(() => (window as any).muse?.onToggleMaintenance?.(() => goRef.current("/ayarlar")), []);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "s") { e.preventDefault(); window.dispatchEvent(new Event("muse-save")); }
      if (k === "n") { e.preventDefault(); if (!document.querySelector('[aria-modal="true"]')) goRef.current("/menu?yeni=1"); }
    };
    window.addEventListener("keydown", keys);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("keydown", keys); };
  }, []);

  return (
    <div className="flex h-full">
      <aside className={`${open ? "w-64" : "w-20"} shrink-0 overflow-y-auto overflow-x-hidden bg-espresso p-3 text-cream transition-all dark:border-r dark:border-cream/10`}>
        <div className={`mb-4 flex items-center gap-3 ${open ? "pl-2" : "flex-col"}`}>
          <img src="./logo-mark.svg" alt="" className="h-11 w-11 shrink-0" />
          {open && <span className="flex-1 whitespace-nowrap font-serif text-xl">The Muse</span>}
          <button className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Menüyü daralt" : "Menüyü genişlet"}><MenuIcon /></button>
        </div>
        <nav aria-label="Sayfalar">
          {groups.map((g) => (
            <div key={g.title}>
              {g.title && (open ? <div className="nav-title">{g.title}</div> : <hr className="mx-3 my-2 border-cream/15" />)}
              {g.pages.map(({ to, label, icon: Icon }) => {
                const on = to === pathname || (inSettings && label === "Ayarlar"), n = badge[to];
                return (
                  <NavLink key={to} to={to} onClick={(e) => { e.preventDefault(); go(to); }} title={open ? undefined : label} aria-label={`${label}${n ? `, ${n} bekliyor` : ""}`} aria-current={on ? "page" : undefined}
                    className={`nav-item relative ${open ? "" : "justify-center"} ${on ? "nav-item-on" : ""}`}>
                    <Icon size={21} className="shrink-0" /> {open && <span className="min-w-0 flex-1 truncate">{label}</span>}
                    {!!n && <span className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded-full px-1.5 text-xs font-bold ${on ? "bg-espresso text-cream" : "bg-caramel text-espresso"} ${open ? "" : "absolute right-1 top-0"}`}>{n > 99 ? "99+" : n}</span>}
                  </NavLink>
                );
              })}
            </div>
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
          {office ? <QuickFind pages={allPages} go={go} /> : <span className="mr-auto" />}
          <a className="btn-ghost !px-4" href={SITE_URL} target="_blank" rel="noreferrer" title="Siteyi tarayıcıda aç"><ExternalLink size={18} /> Siteyi aç</a>
          <NotificationBell />
          <button className="btn-ghost !px-3" onClick={() => { localStorage.setItem("muse-theme", dark ? "light" : "dark"); setDark(!dark); }} aria-label={dark ? "Açık görünüme geç" : "Koyu görünüme geç"} title={dark ? "Açık görünüm" : "Koyu görünüm"}>{dark ? <Sun /> : <Moon />}</button>
          <div className="text-right text-sm"><div className="font-semibold">{user?.name || user?.email}</div><div className="opacity-60">{role && ROLE_NAMES[role]}</div></div>
          <button className="btn-ghost !px-3" onClick={async () => { if (await confirmLeave()) logout(); }} aria-label="Oturumu kapat" title="Oturumu kapat"><LogOut /></button>
        </div></header>
        <div className="relative min-h-0 flex-1">
          <main ref={main} className="h-full overflow-auto px-6 pb-10"><div className="page">
            {inSettings && settings.length > 1 && <nav aria-label="Ayarlar" className="flex flex-wrap gap-x-6 border-b border-espresso/15 pt-2 dark:border-cream/15">
              {settings.map(({ to, label, icon: Icon }) => <button key={to} aria-current={to === pathname ? "page" : undefined} className={`tab !text-base ${to === pathname ? "tab-on" : ""}`} onClick={() => go(to)}><Icon size={18} /> {label}</button>)}
            </nav>}
            <Outlet />
          </div></main>
          {youTubeOpen && <YouTube visible={onYouTube} />}
        </div>
      </div>
    </div>
  );
}
