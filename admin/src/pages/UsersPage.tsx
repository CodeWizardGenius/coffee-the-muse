import { useEffect, useRef, useState } from "react";
import { Copy, KeyRound, UserPlus } from "lucide-react";
import { api, errorText } from "../api/client";
import { useAuth } from "../lib/auth";
import { ask } from "../lib/dialog";
import { Field, Initial, Loading, Modal, Notice, PageHead, Pill } from "../components/ui";
import type { User } from "../api/types";

type Code = { name: string; code: string; days: number };

export function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[] | null>(null);
  const [invite, setInvite] = useState(false);
  const [code, setCode] = useState<Code | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const load = () => api.users().then((r) => setUsers(r.users));
  useEffect(() => { load().catch((e) => setErr(errorText(e))); }, []);
  const run = async (fn: () => Promise<any>) => {
    if (busy) return false;
    setErr(""); setBusy(true);
    try { await fn(); await load(); return true; } catch (e) { setErr(errorText(e)); return false; } finally { setBusy(false); }
  };
  const label = (u: User) => u.name || u.email;
  const setRole = async (u: User, role: User["role"]) => {
    if (role === "admin" && !(await ask(`${label(u)} yönetici olsun mu?\n\nYöneticiler satış raporunu, kullanıcıları ve bütün ayarları görür ve değiştirir.`, "Yönetici yap"))) return;
    run(() => api.updateUser(u.id, { role }));
  };
  const setActive = async (u: User) => {
    if (u.active && !(await ask(`${label(u)} artık giriş yapamasın mı?\n\nHesabı silinmez, istediğinizde yeniden açabilirsiniz.`, "Hesabı kapat"))) return;
    run(() => api.updateUser(u.id, { active: !u.active }));
  };

  return (
    <div className="space-y-5 pt-6">
      <PageHead title="Kullanıcılar" sub="Editör kasayı, yorumları ve menüyü kullanır. Yönetici ayrıca raporları, ayarları ve kullanıcıları görür."><button className="btn-primary" onClick={() => { setErr(""); setInvite(true); }}><UserPlus size={20} /> Kişi ekle</button></PageHead>
      {err && !invite && <Notice error>{err}</Notice>}
      {!users && !err && <Loading />}
      {users && <div className="card !py-1">
        {users.map((u) => { const self = u.id === me?.id; return (
          <div key={u.id} className="flex flex-wrap items-center gap-3 border-b border-espresso/10 py-3 last:border-0 dark:border-cream/10">
            <Initial name={label(u)} />
            <div className="min-w-[12rem] flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-lg">{label(u)}</b>{self && <Pill tone="plain">Siz</Pill>}{!u.active ? <Pill tone="bad">Hesap kapalı</Pill> : !u.hasPassword && <Pill tone="wait">Şifresini belirlemedi</Pill>}</div>{u.name && <div className="text-sm opacity-70">{u.email}</div>}</div>
            <select className="field !w-36" aria-label={`${label(u)} rolü`} value={u.role} disabled={self || busy} onChange={(e) => setRole(u, e.target.value as User["role"])}><option value="editor">Editör</option><option value="admin">Yönetici</option></select>
            <button className="btn-ghost" disabled={busy} onClick={() => run(async () => setCode({ name: label(u), code: (await api.resetUser(u.id)).setupToken, days: 2 }))}><KeyRound size={18} /> Şifre kodu</button>
            {!self && <button className="btn-ghost" disabled={busy} onClick={() => setActive(u)}>{u.active ? "Hesabı kapat" : "Hesabı aç"}</button>}
          </div>
        ); })}
      </div>}
      {invite && <InviteModal busy={busy} err={err} onClose={() => setInvite(false)} onSave={async (email, name, role) => { if (await run(async () => setCode({ name: name || email, code: (await api.invite(email, name, role)).setupToken, days: 7 }))) setInvite(false); }} />}
      {code && <CodeModal value={code} onClose={() => setCode(null)} />}
    </div>
  );
}

function InviteModal({ busy, err, onClose, onSave }: { busy: boolean; err: string; onClose: () => void; onSave: (email: string, name: string, role: string) => void }) {
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [role, setRole] = useState("editor");
  return <Modal title="Kişi ekle" onClose={onClose} footer={<button form="invite" className="btn-primary ml-auto" disabled={busy}>{busy ? "Ekleniyor…" : "Ekle ve kod oluştur"}</button>}>
    <form id="invite" className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(email.trim(), name.trim(), role); }}>
      <Field label="Adı"><input className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="E-postası (girişte kullanır)"><input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <fieldset className="space-y-2"><legend className="label">Yetkisi</legend>
        {([["editor", "Editör", "Kasa, Var/Tükendi, yorumlar, menü, galeri ve duyurular"], ["admin", "Yönetici", "Her şey: raporlar, ayarlar ve kullanıcılar da"]] as const).map(([k, title, text]) =>
          <label key={k} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 ${role === k ? "border-caramel bg-caramel/15" : "border-espresso/20 dark:border-cream/25"}`}><input type="radio" name="role" className="h-5 w-5 accent-[#C08552]" checked={role === k} onChange={() => setRole(k)} /><span><b>{title}</b><span className="block text-sm opacity-70">{text}</span></span></label>)}</fieldset>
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
    <ol className="mb-4 list-decimal space-y-1 pl-5"><li>Kodu yalnızca {value.name} ile paylaşın.</li><li>Giriş ekranında <b>Kodum var</b>'a bassın.</li><li>Kodu yapıştırıp yeni şifresini yazsın.</li></ol>
    <textarea ref={box} className="field font-mono text-xs" rows={4} readOnly aria-label="Şifre kodu" value={value.code} onFocus={(e) => e.target.select()} />
    <p className="mt-2 text-sm opacity-70">Kod {value.days} gün geçerli. Kapattıktan sonra yeniden görünmez, gerekirse yenisini oluşturun.</p></Modal>;
}
