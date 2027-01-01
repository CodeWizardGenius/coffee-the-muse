import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ExternalLink, LogOut, Menu as MenuIcon, Moon, Settings, Sun, Trash2, WifiOff } from "lucide-react";
import { confirmLeave } from "../lib/dialog";
import { useAuth } from "../lib/auth";
import { startDeviceReports } from "../lib/deviceReport";
import { useNotifications } from "../lib/notifications";
import { GROUPS, mayOpen, roleName, seesRoles, SETTINGS, type Page } from "./nav";
import { NotificationBell } from "./NotificationBell";
import { QuickFind } from "./QuickFind";
import { hasResume, YouTube } from "./YouTube";
import { queueSize, SITE_URL } from "../api/client";

// Dar pencerede yan menü kendiliğinden simgelere iner, genişleyince açılır. Telefonda gizlidir, üstteki düğmeyle açılır.
const WIDE = "(min-width: 1100px)", SMALL = "(max-width: 767px)";

export function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(() => matchMedia(WIDE).matches);
  const [small, setSmall] = useState(() => matchMedia(SMALL).matches);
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
  const settings = useMemo(() => SETTINGS.filter((p) => mayOpen(p, user)), [user]);
  const groups = useMemo(() => {
    const last: Page[] = !office ? [] : role === "admin" ? [{ to: settings[0].to, label: "Ayarlar", icon: Settings }] : [{ to: "/cop", label: "Çöp Kutusu", icon: Trash2 }];
    return GROUPS.map((g, i) => ({ ...g, pages: [...g.pages.filter((p) => mayOpen(p, user)), ...(i === GROUPS.length - 1 ? last : [])] })).filter((g) => g.pages.length);
  }, [user, office, settings]);
  const allPages = useMemo(() => [...GROUPS.flatMap((g) => g.pages), ...SETTINGS].filter((p) => mayOpen(p, user)), [user]);
  const longMenu = groups.reduce((n, g) => n + g.pages.length, 0) > 17; // alçak ekranda grup adlarıyla sığmaz (index.css > .side-long)
  const inSettings = settings.some((p) => p.to === pathname);
  const badge: Record<string, number | null> = { "/yorumlar": waiting, "/mesajlar": messages, "/facebook-mesajlari": pageMessages };
  /** Kaydedilmemiş değişiklik varsa sorar; aynı sayfada kalınıyorsa sormaz. */
  const go = async (to: string) => { if (to.split("?")[0] === pathname || (await confirmLeave())) { if (small) setOpen(false); nav(to); } };
  const goRef = useRef(go); goRef.current = go;

  useEffect(() => {
    const wide = matchMedia(WIDE), phone = matchMedia(SMALL);
    const h = () => { setOpen(wide.matches); setSmall(phone.matches); };
    wide.addEventListener("change", h); phone.addEventListener("change", h);
    return () => { wide.removeEventListener("change", h); phone.removeEventListener("change", h); };
  }, []);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    main.current?.querySelector('nav [aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center" }); // telefonda yana kayan ayar sekmeleri
  }, [pathname]);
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

  const site = <a className="btn-ghost !px-4" href={SITE_URL} target="_blank" rel="noreferrer" title="Siteyi tarayıcıda aç"><ExternalLink size={18} /> Siteyi aç</a>;
  const theme = <button className="btn-ghost btn-icon" onClick={() => { localStorage.setItem("muse-theme", dark ? "light" : "dark"); setDark(!dark); }} aria-label={dark ? "Açık görünüme geç" : "Koyu görünüme geç"} title={dark ? "Açık görünüm" : "Koyu görünüm"}>{dark ? <Sun /> : <Moon />}</button>;
  const me = <div className="text-right text-sm"><div className="font-semibold">{user?.name || user?.email}</div>{seesRoles(user) && <div className="opacity-60">{roleName(user)}</div>}</div>;
  const leave = <button className="btn-ghost btn-icon" onClick={async () => { if (await confirmLeave()) logout(); }} aria-label="Oturumu kapat" title="Oturumu kapat"><LogOut /></button>;
  const waitingAll = allPages.reduce((n, p) => n + (badge[p.to] || 0), 0);

  return (
    <div className="flex h-full">
      {small && open && <button className="fixed inset-0 z-40 bg-black/50" onClick={() => setOpen(false)} aria-label="Menüyü kapat" />}
      <aside hidden={small && !open} className={`${small ? "fixed inset-y-0 left-0 z-40 pt-[max(0.5rem,env(safe-area-inset-top))] shadow-2xl" : ""} ${longMenu ? "side-long" : ""} ${open ? "w-64" : "w-20"} shrink-0 overflow-y-auto overflow-x-hidden bg-espresso p-2 text-cream transition-all dark:border-r dark:border-cream/10`}>
        <div className={`side-head mb-4 flex items-center gap-2 ${open ? "pl-4" : "flex-col"}`}>
          <img src="./logo-mark.webp" alt="" className="h-12 w-auto shrink-0" />
          {open && <span className="flex-1 whitespace-nowrap font-serif text-2xl">The Muse</span>}
          <button className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Menüyü daralt" : "Menüyü genişlet"}><MenuIcon /></button>
        </div>
        <nav aria-label="Sayfalar">
          {groups.map((g) => (
            <div key={g.title}>
              {g.title && (open ? <div className="nav-title">{g.title}</div> : <hr className="mx-2 my-2 border-cream/15" />)}
              {g.pages.map(({ to, label, icon: Icon }) => {
                const on = to === pathname || (inSettings && label === "Ayarlar"), n = badge[to];
                return (
                  <NavLink key={to} to={to} onClick={(e) => { e.preventDefault(); go(to); }} title={open ? undefined : label} aria-label={`${label}${n ? `, ${n} bekliyor` : ""}`} aria-current={on ? "page" : undefined}
                    className={`nav-item relative ${open ? "" : "justify-center"} ${on ? "nav-item-on" : ""}`}>
                    <Icon size={21} className="shrink-0" /> {open && <span className="min-w-0 flex-1 truncate">{label}</span>}
                    {!!n && <span className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded-full px-2 text-sm font-bold ${on ? "bg-espresso text-cream" : "bg-caramel text-espresso"} ${open ? "" : "absolute right-1 top-0"}`}>{n > 99 ? "99+" : n}</span>}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
        {small && <div className="mt-4 space-y-4 border-t border-cream/15 pb-4 pt-4 [&_.btn-ghost]:border-cream/25">
          <div className="flex items-center gap-2 px-1 [&>:first-child]:mr-auto [&>:first-child]:text-left">{me}{theme}{leave}</div>{office && <div className="grid">{site}</div>}
        </div>}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {!online && (
          <div className="flex items-center gap-2 bg-amber-500 px-4 py-2 md:px-6 font-medium text-espresso">
            <WifiOff size={18} /> Çevrimdışı – değişiklikler bağlantı gelince kaydedilecek{queueSize() ? ` (${queueSize()} bekliyor)` : ""}
          </div>
        )}
        <header className="app-header shrink-0 border-b border-espresso/10 py-2 pl-4 dark:border-cream/15 md:py-2 md:pl-6"><div className="page flex items-center gap-4">
          {small ? <>
            <button className="btn-ghost relative btn-icon" onClick={() => setOpen(true)} aria-expanded={open} aria-label={`Menüyü aç${waitingAll ? `, ${waitingAll} bekliyor` : ""}`}><MenuIcon />{waitingAll > 0 && <span className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-caramel" />}</button>
            <span className="mr-auto font-serif text-2xl">The Muse</span><NotificationBell />
          </> : <>
            {office ? <QuickFind pages={allPages} go={go} /> : <span className="mr-auto" />}
            {site}<NotificationBell />{theme}{me}{leave}
          </>}
        </div></header>
        <div className="relative min-h-0 flex-1">
          <main ref={main} className="h-full overflow-auto px-4 pb-12 md:px-6"><div className="page">
            {inSettings && settings.length > 1 && <nav aria-label="Ayarlar" className="flex gap-x-6 border-b border-espresso/15 pt-2 dark:border-cream/15 max-md:overflow-x-auto max-md:overflow-y-hidden md:flex-wrap">
              {settings.map(({ to, label, icon: Icon }) => <button key={to} aria-current={to === pathname ? "page" : undefined} className={`tab shrink-0 !text-base ${to === pathname ? "tab-on" : ""}`} onClick={() => go(to)}><Icon size={18} /> {label}</button>)}
            </nav>}
            <Outlet />
          </div></main>
          {youTubeOpen && <YouTube visible={onYouTube} />}
        </div>
        <div id="bottom-bar" className="shrink-0" />
      </div>
    </div>
  );
}
