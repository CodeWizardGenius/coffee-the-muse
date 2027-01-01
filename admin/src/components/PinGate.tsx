import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Delete, Lock, UserRound } from "lucide-react";
import { api, ApiError, errorText } from "../api/client";
import { useAuth } from "../lib/auth";
import { dismissDialog } from "../lib/dialog";
import { pin, usePin } from "../lib/pin";
import { Initial, Loading, Notice } from "./ui";

const Locked = createContext(false);
/** Kilitliyken içerideki ekran gizlidir ama çalışmayı sürdürür; dışarıya çizdiği düğmeleri kendisi gizlemelidir. */
export const useLocked = () => useContext(Locked);

type Person = { id: string; name: string };
const IDLE_MS = 15_000, IDLE_BUSY_MS = 60_000;

/** Ortak bilgisayarda kasayı PIN ile açar. Kilitlenince içerideki ekran yerinde kalır, yarım sepet kaybolmaz. */
export function PinGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const who = usePin();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [err, setErr] = useState("");
  const asked = pin.asked() && user?.role !== "waiter"; // garson kendi hesabıyla girdiyse zaten bellidir
  const locked = asked && !who && people?.length !== 0; // kimsenin PIN'i yoksa kasa kapalı kalmasın

  const load = useCallback(() => { api.pins().then((r) => { setPeople(r.users); setErr(""); }).catch((e) => setErr(errorText(e))); }, []);
  useEffect(() => { if (asked && !who) load(); }, [asked, who, load]);
  useEffect(() => () => pin.set(null), []); // sayfadan çıkınca kilitlenir
  useEffect(() => { if (locked) dismissDialog(); }, [locked]);

  useEffect(() => {
    if (!who) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, touch, true));
    const t = setInterval(() => {
      const busy = (window as any).__museDirty || document.querySelector('[aria-modal="true"]');
      if (Date.now() - last > (busy ? IDLE_BUSY_MS : IDLE_MS)) pin.set(null);
    }, 1000);
    return () => { events.forEach((e) => window.removeEventListener(e, touch, true)); clearInterval(t); };
  }, [who]);

  return <>
    {who && <div className="flex items-center gap-4 pt-4">
      <UserRound size={20} aria-hidden="true" /><span className="mr-auto text-base">İşlemler <b>{who.name}</b> adına kaydediliyor</span>
      <button className="btn-ghost" onClick={() => pin.set(null)}><Lock size={18} /> Kilitle</button>
    </div>}
    <div hidden={locked}><Locked.Provider value={locked}>{children}</Locked.Provider></div>
    {locked && <div className="mx-auto max-w-2xl space-y-6 pt-12">
      {people ? <PinPad people={people} /> : !err && <Loading />}
      {err && !people && <><Notice error>{err}</Notice><button className="btn-primary" onClick={load}>Yeniden dene</button></>}
    </div>}
  </>;
}

const pinError = (e: unknown) => {
  if (e instanceof ApiError && e.code === "pin_wrong") return `PIN yanlış. ${e.info.left} deneme hakkı kaldı.`;
  if (e instanceof ApiError && e.code === "pin_locked") return `Çok fazla yanlış deneme. ${e.info.minutes} dakika sonra yeniden deneyin ya da yöneticiden yeni PIN isteyin.`;
  return errorText(e);
};

function PinPad({ people }: { people: Person[] }) {
  const [person, setPerson] = useState<Person | null>(people.length === 1 ? people[0] : null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const press = useCallback((key: string) => {
    if (busy) return;
    setErr("");
    setCode((c) => (key === "Backspace" ? c.slice(0, -1) : c.length < 4 ? c + key : c));
  }, [busy]);
  const back = () => { setPerson(null); setCode(""); setErr(""); };

  useEffect(() => {
    if (!person) return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea, select") || e.ctrlKey || e.altKey || e.metaKey) return;
      if (/^\d$/.test(e.key) || e.key === "Backspace") { e.preventDefault(); press(e.key); }
      if (e.key === "Escape" && people.length > 1) back();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [person, press, people.length]);

  useEffect(() => {
    if (!person || code.length !== 4) return;
    setBusy(true);
    api.checkPin(person.id, code).then((r) => pin.set({ ...r.user, token: r.token })).catch((e) => { setErr(pinError(e)); setCode(""); setBusy(false); });
  }, [person, code]);

  if (!person) return <>
    <h1 className="text-4xl">Kim işlem yapacak?</h1>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4">
      {people.map((p) => <button key={p.id} className="card flex min-h-[5rem] items-center gap-4 text-left text-base font-semibold hover:border-caramel" onClick={() => setPerson(p)}><Initial name={p.name} /><span className="min-w-0 break-words">{p.name}</span></button>)}
    </div>
  </>;

  const key = "flex h-16 items-center justify-center rounded-2xl border border-espresso/20 text-2xl font-semibold hover:bg-espresso/5 disabled:opacity-50 dark:border-cream/25 dark:hover:bg-cream/10";
  return <div className="mx-auto max-w-xs space-y-6 text-center">
    <h1 className="text-4xl">{person.name}</h1>
    <p>4 haneli PIN'inizi girin.</p>
    <div className="flex justify-center gap-4" role="status" aria-label={`${code.length} rakam girildi`}>{[0, 1, 2, 3].map((i) => <span key={i} className={`h-6 w-6 rounded-full border-2 border-caramel ${i < code.length ? "bg-caramel" : ""}`} />)}</div>
    {err && <p role="alert" className="font-semibold text-red-600 dark:text-red-400">{err}</p>}
    <div className="grid grid-cols-3 gap-4">
      {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <button key={n} className={key} disabled={busy} onClick={() => press(n)}>{n}</button>)}
      {people.length > 1 ? <button className={key} disabled={busy} onClick={back} aria-label="Başka kişi seç"><ArrowLeft /></button> : <span />}
      <button className={key} disabled={busy} onClick={() => press("0")}>0</button>
      <button className={key} disabled={busy} onClick={() => press("Backspace")} aria-label="Son rakamı sil"><Delete /></button>
    </div>
  </div>;
}
