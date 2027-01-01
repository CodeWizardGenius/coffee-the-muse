import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, tokenStore } from "../api/client";
import type { User } from "../api/types";

interface Ctx { user: User | null; loading: boolean; /** Oturum duruyor ama sunucuya ulaşılamıyor; kendiliğinden yeniden denenir */ waiting: boolean; login: (e: string, p: string, r: boolean) => Promise<void>; logout: () => void }
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);
const RETRY_MS = 3000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    let stop = false, timer = 0;
    const out = () => setUser(null);
    window.addEventListener("muse-logout", out);
    // Uygulama bilgisayarla birlikte açılınca internet henüz gelmemiş olabilir: oturum silinmez, bağlanana dek denenir.
    // Oturum gerçekten bittiyse sunucu 401 döner ve belirteci api/client.ts siler.
    const enter = async () => {
      if (tokenStore.get()) {
        try { const r = await api.me(); if (!stop) setUser(r.user); }
        catch { if (!stop && tokenStore.get()) { setWaiting(true); timer = window.setTimeout(enter, RETRY_MS); return; } }
      }
      if (!stop) { setWaiting(false); setLoading(false); }
    };
    enter();
    return () => { stop = true; clearTimeout(timer); window.removeEventListener("muse-logout", out); };
  }, []);

  // Masaüstü uygulamasını yalnızca süper yönetici kapatabilir (electron/main.cjs > before-quit); henüz atanmadıysa yöneticiler
  const mayQuit = !!user?.devices;
  useEffect(() => { (window as any).muse?.mayQuit?.(mayQuit); }, [mayQuit]);

  const login = async (email: string, password: string, remember: boolean) => {
    const r = await api.login(email.trim().toLowerCase(), password, remember);
    tokenStore.set(r.token, remember);
    setUser(r.user);
  };
  const logout = () => { tokenStore.clear(); window.dispatchEvent(new Event("muse-logout")); };
  return <AuthCtx.Provider value={{ user, loading, waiting, login, logout }}>{children}</AuthCtx.Provider>;
}
