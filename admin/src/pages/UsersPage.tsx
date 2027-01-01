import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Grid3x3, KeyRound, LogOut, Mail, Smartphone, UserPlus } from "lucide-react";
import { api, errorText, PHONE_URL } from "../api/client";
import { useAuth } from "../lib/auth";
import { ask } from "../lib/dialog";
import { ROLE_NAMES, roleName, seesRoles } from "../components/nav";
import { RolePill } from "../components/RolePill";
import { Chip, Field, Initial, Loading, Modal, Notice, PageHead, Pill, Toggle } from "../components/ui";
import { PHONE } from "../lib/phone";
import { pin } from "../lib/pin";
import { qrCode } from "../lib/qr";
import type { Person, Role } from "../api/types";

type Code = { name: string; code: string; days: number };
const ROLE_TEXT: Record<Role, string> = {
  waiter: "Yalnızca Masalar ve Kasa. Ortak bilgisayarda PIN ile tanınır",
  kitchen: "Yalnızca Mutfak ekranı. Kasayı, tutarları ve raporları görmez",
  editor: "Kasa, Var/Tükendi, yorumlar, menü, galeri ve duyurular", admin: "Her şey: raporlar, ayarlar ve kullanıcılar da"
};
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 4);

export function UsersPage() {
  const { user: me } = useAuth();
  const roles = seesRoles(me);
  const [users, setUsers] = useState<Person[] | null>(null);
  const [only, setOnly] = useState("");
  const [invite, setInvite] = useState(false);
  const [code, setCode] = useState<Code | null>(null);
  const [pinFor, setPinFor] = useState<Person | null>(null);
  const [mailFor, setMailFor] = useState<Person | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const load = () => api.users().then((r) => setUsers(r.users));
  useEffect(() => { load().catch((e) => setErr(errorText(e))); }, []);
  const run = async (fn: () => Promise<any>) => {
    if (busy) return false;
    setErr(""); setBusy(true);
    try { await fn(); await load(); return true; } catch (e) { setErr(errorText(e)); return false; } finally { setBusy(false); }
  };
  const label = (u: Person) => u.name || u.email;
  const setRole = async (u: Person, role: Role) => {
    if (role === "admin" && !(await ask(`${label(u)} yönetici olsun mu?\n\nYöneticiler satış raporunu, kullanıcıları ve bütün ayarları görür ve değiştirir.`, "Yönetici yap"))) return;
    run(() => api.updateUser(u.id, { role }));
  };
  const setActive = async (u: Person) => {
    if (u.active && !(await ask(`${label(u)} artık giriş yapamasın mı?\n\nHesabı silinmez, istediğinizde yeniden açabilirsiniz.`, "Hesabı kapat"))) return;
    run(() => api.updateUser(u.id, { active: !u.active }));
  };
  const newCode = async (u: Person) => setCode({ name: label(u), code: (await api.resetUser(u.id)).setupToken, days: 2 });
  const logoutAll = async (u: Person) => {
    const self = u.id === me?.id;
    if (!(await ask(`${self ? "Hesabınızın" : `${label(u)} için`} bütün cihazlardaki oturumları kapatılsın mı?\n\nHesap ve şifre değişmez; ${self ? "burası dahil her yerde yeniden giriş yapmanız" : "yeniden e-posta ve şifreyle girmesi"} gerekir. Telefon kaybolduysa ardından Şifre kodu ile şifreyi de değiştirin.`, "Oturumları kapat"))) return;
    run(() => api.logoutUser(u.id));
  };

  const kinds = ["Süper Yönetici", ...Object.values(ROLE_NAMES)].map((name) => [name, users?.filter((u) => roleName(u) === name).length ?? 0] as const).filter(([, n]) => n);
  const filter = kinds.some(([name]) => name === only) ? only : ""; // o rolde kimse kalmadıysa herkes görünür
  const shown = users?.filter((u) => !filter || roleName(u) === filter);

  return (
    <div className="space-y-6 pt-6">
      <PageHead title="Kullanıcılar" sub={roles ? "Garson yalnızca kasayı kullanır. Editör ayrıca yorumları ve menüyü, yönetici her şeyi görür. Rolleri yalnızca süper yönetici görür." : "Kişi ekleyin, PIN ya da şifre kodu verin, ayrılanın hesabını kapatın."}><button className="btn-primary" onClick={() => { setErr(""); setInvite(true); }}><UserPlus size={20} /> Kişi ekle</button></PageHead>
      {err && !invite && !pinFor && !mailFor && <Notice error>{err}</Notice>}
      {!users && !err && <Loading />}
      {users && roles && <div className="flex flex-wrap gap-2" role="group" aria-label="Role göre süz"><Chip on={!filter} onClick={() => setOnly("")} count={users.length}>Tümü</Chip>{kinds.map(([name, n]) => <Chip key={name} on={filter === name} onClick={() => setOnly(name)} count={n}>{name}</Chip>)}</div>}
      {shown && <div className="card !py-1">
        {shown.map((u) => { const self = u.id === me?.id; return (
          <div key={u.id} className="flex flex-wrap items-center gap-2 md:justify-end border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10">
            <Initial name={label(u)} />
            <div className="min-w-[12rem] flex-1"><div className="flex flex-wrap items-center gap-2"><b>{label(u)}</b>{self && <Pill tone="plain">Siz</Pill>}<RolePill of={u} />{!u.active ? <Pill tone="bad">Hesap kapalı</Pill> : u.email && !u.hasPassword && <Pill tone="wait">Şifresini belirlemedi</Pill>}{u.active && u.hasPin && <Pill tone="ok">PIN var</Pill>}</div>{u.name && <div className="text-sm opacity-70">{u.email || "Yalnızca PIN ile"}</div>}</div>
            {u.locked ? <span className="text-sm opacity-70">Bu hesabı yalnızca kendisi değiştirebilir</span> : <>{roles && !self && !u.super && u.email && <select className="field !w-44 cursor-pointer font-semibold" aria-label={`${label(u)} için rolü değiştir`} value="" disabled={busy} onChange={(e) => setRole(u, e.target.value as Role)}><option value="" hidden>Rolü değiştir</option>{(Object.keys(ROLE_TEXT) as Role[]).map((r) => <option key={r} value={r} disabled={r === u.role}>{ROLE_NAMES[r]}{r === u.role ? " (şimdiki)" : ""}</option>)}</select>}
            {!u.noPin && <button className="btn-ghost" disabled={busy} onClick={() => { setErr(""); setPinFor(u); }}><Grid3x3 size={18} /> {u.hasPin ? "PIN değiştir" : "PIN ver"}</button>}
            {u.email ? <>
              <button className="btn-ghost" disabled={busy} onClick={() => run(() => newCode(u))}><KeyRound size={18} /> Şifre kodu</button>
              {u.hasPassword && <button className="btn-ghost" disabled={busy} title="Telefonu kaybolduysa ya da başkasında kaldıysa" onClick={() => logoutAll(u)}><LogOut size={18} /> Oturumları kapat</button>}
            </> : <button className="btn-ghost" disabled={busy} title="Telefondan kendi hesabıyla girebilsin" onClick={() => { setErr(""); setMailFor(u); }}><Mail size={18} /> E-posta ekle</button>}
            {!self && <button className="btn-ghost" disabled={busy} onClick={() => setActive(u)}>{u.active ? "Hesabı kapat" : "Hesabı aç"}</button>}</>}
          </div>
        ); })}
      </div>}
      {users && <PhoneHelp />}
      {users && !PHONE && <PinSetting ready={users.some((u) => u.active && u.hasPin)} />}
      {invite && <InviteModal roles={roles} busy={busy} err={err} onClose={() => setInvite(false)} onSave={async (p) => {
        if (await run(async () => { const { setupToken } = await api.invite(p); if (setupToken) setCode({ name: p.name || p.email, code: setupToken, days: 7 }); })) setInvite(false); }} />}
      {pinFor && <PinModal user={pinFor} busy={busy} err={err} onClose={() => setPinFor(null)} onSave={async (value) => { if (await run(() => api.updateUser(pinFor.id, { pin: value }))) setPinFor(null); }} />}
      {mailFor && <MailModal user={mailFor} busy={busy} err={err} onClose={() => setMailFor(null)} onSave={async (email) => { if (await run(async () => { await api.updateUser(mailFor.id, { email }); await newCode(mailFor); })) setMailFor(null); }} />}
      {code && <CodeModal value={code} onClose={() => setCode(null)} />}
    </div>
  );
}

const Qr = ({ text, label }: { text: string; label: string }) => {
  const { path, size } = useMemo(() => qrCode(text, "L"), [text]);
  return <svg viewBox={`0 0 ${size} ${size}`} className="w-52 max-w-full shrink-0 rounded-xl bg-white" shapeRendering="crispEdges" role="img" aria-label={label}><path d={path} fill="#1E1410" /></svg>;
};

function PhoneHelp() {
  return <section className="card flex flex-wrap items-center gap-6"><Qr text={PHONE_URL} label="Telefon adresinin karekodu" />
    <div className="min-w-[15rem] flex-1"><h2 className="flex items-center gap-2 text-2xl"><Smartphone size={20} /> Telefondan kullanım</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-6"><li>Telefonun kamerasıyla karekodu okutun.</li><li>Kişi kendi e-postası ve şifresiyle girsin. PIN telefonda geçmez.</li><li>Ana ekrana ekleyin. iPhone: <b>Paylaş</b> › <b>Ana Ekrana Ekle</b>. Android: sağ üstteki <b>⋮</b> › <b>Ana ekrana ekle</b>. iPhone, ana ekrandan ilk açılışta girişi bir kez daha ister.</li></ol>
      <p className="mt-2 break-all text-sm opacity-70">{PHONE_URL}</p></div>
  </section>;
}

function MailModal({ user, busy, err, onClose, onSave }: { user: Person; busy: boolean; err: string; onClose: () => void; onSave: (email: string) => void }) {
  const [email, setEmail] = useState("");
  return <Modal title={`${user.name} için e-posta`} onClose={onClose} footer={<button form="mail" className="btn-primary ml-auto" disabled={busy || !email.trim()}>Ekle ve şifre kodu oluştur</button>}>
    <form id="mail" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(email.trim()); }}>
      <Field label="E-postası" hint="Girişte kullanıcı adı olarak yazar; bu adrese e-posta gönderilmez. Sonradan değiştirilemez."><input className="field" type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <p>Kasadaki PIN'i aynı kalır. Kendi hesabıyla telefondan da girebilir.</p>
      {err && <Notice error>{err}</Notice>}
    </form></Modal>;
}

/** Bu bilgisayarın ayarı; hangi bilgisayarın ortak kullanıldığını yönetici bilir. */
function PinSetting({ ready }: { ready: boolean }) {
  const [on, setOn] = useState(pin.asked);
  return <section className="card"><h2 className="flex items-center gap-2 text-2xl"><Grid3x3 size={20} /> Kasada PIN sor</h2>
    <p className="mt-1 opacity-80">Bu bilgisayarı birden fazla kişi kullanıyorsa açın. Masalar ve Kasa, PIN girilince açılır; işlemler o kişinin adına kaydedilir. 15 saniye dokunulmazsa kilitlenir, sepette kaydedilmemiş ürün varsa 1 dakika bekler.</p>
    <Toggle label="Bu bilgisayarda PIN sor" checked={on} onChange={(v) => { pin.setAsked(v); setOn(v); }} />
    {on && !ready && <p className="font-semibold">Henüz kimsenin PIN'i yok. En az bir kişiye PIN verene kadar kasa PIN sormadan açılır.</p>}
  </section>;
}

function PinModal({ user, busy, err, onClose, onSave }: { user: Person; busy: boolean; err: string; onClose: () => void; onSave: (pin: string) => void }) {
  const [value, setValue] = useState("");
  const name = user.name || user.email;
  return <Modal title={`${name} için PIN`} onClose={onClose} footer={<>
    {user.hasPin && <button className="btn-ghost" disabled={busy || !user.email} title={user.email ? undefined : "E-postası olmayan garson yalnızca PIN ile çalışır; ayrıldıysa hesabını kapatın"} onClick={() => onSave("")}>PIN'i kaldır</button>}
    <button form="pin" className="btn-primary ml-auto" disabled={busy || value.length !== 4}>PIN'i kaydet</button></>}>
    <form id="pin" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (value.length === 4) onSave(value); }}>
      <Field label="4 rakam" hint={user.hasPin ? "Eski PIN hemen geçersiz olur, kilitlendiyse açılır." : undefined}><input className="field !w-40 text-center text-2xl tracking-[0.5em]" autoFocus inputMode="numeric" autoComplete="off" value={value} onChange={(e) => setValue(digits(e.target.value))} /></Field>
      <p>PIN'i yalnızca {name} bilsin: onunla yapılan her işlem onun adına kaydedilir. 5 yanlış denemede 5 dakika kilitlenir.</p>
      {err && <Notice error>{err}</Notice>}
    </form></Modal>;
}

/** roles: rolü seçebilir. Seçemeyen yalnızca garson ekler (sunucu da denetler). */
function InviteModal({ roles, busy, err, onClose, onSave }: { roles: boolean; busy: boolean; err: string; onClose: () => void; onSave: (person: { email: string; name: string; role: Role; pin?: string }) => void }) {
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [role, setRole] = useState<Role>("waiter"); const [code, setCode] = useState("");
  const waiter = role === "waiter";
  return <Modal title="Kişi ekle" onClose={onClose} footer={<button form="invite" className="btn-primary ml-auto" disabled={busy || (waiter && code.length !== 4)}>{busy ? "Ekleniyor…" : email.trim() ? "Ekle ve şifre kodu oluştur" : "Ekle"}</button>}>
    <form id="invite" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave({ email: email.trim(), name: name.trim(), role, pin: waiter ? code : undefined }); }}>
      <Field label="Adı"><input className="field" autoFocus required={waiter} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {waiter && <Field label="4 haneli PIN" hint="Ortak kasa bilgisayarında bununla tanınır."><input className="field !w-40 text-center text-2xl tracking-[0.5em]" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(digits(e.target.value))} /></Field>}
      <Field label={waiter ? "E-postası (isteğe bağlı)" : "E-postası (girişte kullanır)"} hint={waiter ? "Telefondan da girecekse yazın." : undefined}><input className="field" type="email" required={!waiter} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      {!roles ? <p className="opacity-80">Yeni kişi Masalar ve Kasa'yı kullanır. Başka bölümleri de kullanacaksa süper yöneticiye söyleyin.</p> : <fieldset className="space-y-2"><legend className="label">Yetkisi</legend>
        {(Object.keys(ROLE_TEXT) as Role[]).map((k) => [k, ROLE_NAMES[k], ROLE_TEXT[k]] as const).map(([k, title, text]) =>
          <label key={k} className={`flex cursor-pointer items-center gap-4 rounded-xl border p-4 ${role === k ? "border-caramel bg-caramel/15" : "border-espresso/20 dark:border-cream/25"}`}><input type="radio" name="role" className="h-6 w-6 accent-[#C08552]" checked={role === k} onChange={() => setRole(k)} /><span><b>{title}</b><span className="block text-sm opacity-70">{text}</span></span></label>)}</fieldset>}
      {err && <Notice error>{err}</Notice>}
    </form></Modal>;
}

function CodeModal({ value, onClose }: { value: Code; onClose: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value.code); } catch { box.current?.select(); document.execCommand("copy"); }
    setCopied(true);
  };
  return <Modal title={`${value.name} için şifre kodu`} onClose={onClose} footer={<><button className="btn-ghost ml-auto" onClick={onClose}>Kapat</button><button autoFocus className="btn-primary" onClick={copy}><Copy size={18} /> {copied ? "Kopyalandı ✓" : "Kodu kopyala"}</button></>}>
    <div className="mb-6 flex flex-wrap items-center gap-6"><Qr text={`${PHONE_URL}#/kod/${value.code}`} label="Şifre belirleme karekodu" />
      <div className="min-w-[13rem] flex-1"><h3 className="mb-1 text-base font-semibold">Telefonda</h3><p>{value.name}, karekodu kendi telefonunun kamerasıyla okutsun ve şifresini yazsın. Karekodu başkasına göstermeyin.</p></div></div>
    <h3 className="mb-1 text-base font-semibold">Bilgisayarda</h3>
    <p className="mb-4">Giriş ekranında <b>Kodum var</b>'a basıp aşağıdaki kodu yapıştırsın. Kodu yalnızca {value.name} ile paylaşın.</p>
    <textarea ref={box} className="field font-mono text-sm" rows={3} readOnly aria-label="Şifre kodu" value={value.code} onFocus={(e) => e.target.select()} />
    <p className="mt-2 text-sm opacity-70">Kod {value.days} gün geçerli. Kapattıktan sonra yeniden görünmez, gerekirse yenisini oluşturun.</p></Modal>;
}
