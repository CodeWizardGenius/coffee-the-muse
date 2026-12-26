/* Ortak kasa bilgisayarında kimin işlem yaptığı. Yalnızca bellekte durur: uygulama kapanınca ya da kasa kilitlenince silinir.
   PIN'i sunucu denetler (worker/src/admin.js > /admin/pin); burada tutulan, işlemlere eklenen imzalı belirtecidir. */
import { useSyncExternalStore } from "react";

export interface PinUser { id: string; name: string; token: string }

const ASK = "muse-pin-ask"; // bu bilgisayarın ayarı
let who: PinUser | null = null;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export const pin = {
  get: () => who,
  set: (next: PinUser | null) => { if (next === who) return; who = next; subs.forEach((f) => f()); },
  asked: () => localStorage.getItem(ASK) === "1",
  setAsked: (on: boolean) => { localStorage.setItem(ASK, on ? "1" : "0"); pin.set(null); }
};
export const usePin = () => useSyncExternalStore(subscribe, pin.get);
window.addEventListener("muse-logout", () => pin.set(null));
