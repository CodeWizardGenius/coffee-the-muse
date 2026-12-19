import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, tokenStore } from "../api/client";
import type { User } from "../api/types";

interface Ctx { user: User | null; loading: boolean; login: (e: string, p: string, r: boolean) => Promise<void>; logout: () => void }
const AuthCtx = createContext<Ctx>(null!);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const out = () => setUser(null);
    window.addEventListener("muse-logout", out);
    if (!tokenStore.get()) { setLoading(false); return; }
    api.me().then((r) => setUser(r.user)).catch(() => {
      // çevrimdışıysa oturumu düşürme
      if (navigator.onLine) tokenStore.clear();
    }).finally(() => setLoading(false));
    return () => window.removeEventListener("muse-logout", out);
  }, []);

  const login = async (email: string, password: string, remember: boolean) => {
    const r = await api.login(email.trim().toLowerCase(), password, remember);
    tokenStore.set(r.token, remember);
    setUser(r.user);
  };
  const logout = () => { tokenStore.clear(); setUser(null); };
  return <AuthCtx.Provider value={{ user, loading, login, logout }}>{children}</AuthCtx.Provider>;
}
