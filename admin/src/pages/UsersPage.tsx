import { useEffect, useState } from "react";
import { UserPlus, KeyRound } from "lucide-react";
import { api, errorText } from "../api/client";
import { useAuth } from "../lib/auth";
import { Field } from "../components/ui";
import type { User } from "../api/types";

export function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [email, setEmail] = useState(""); const [name, setName] = useState(""); const [role, setRole] = useState("editor");
  const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const load = () => api.users().then((r) => setUsers(r.users)).catch((e) => setErr(errorText(e)));
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<any>) => { setErr(""); try { await fn(); await load(); } catch (e) { setErr(errorText(e)); } };

  return (
    <div className="space-y-6 pt-6">
      <h1 className="text-3xl">Kullanıcılar</h1>
      {err && <p className="text-red-600">{err}</p>}
      <form className="card grid gap-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await api.invite(email.trim(), name.trim(), role); setCode(r.setupToken); setEmail(""); setName(""); }); }}>
        <Field label="E-posta"><input className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Ad"><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Rol"><select className="field" value={role} onChange={(e) => setRole(e.target.value)}><option value="editor">Editör</option><option value="admin">Yönetici</option></select></Field>
        <button className="btn-primary self-end"><UserPlus /> Davet et</button>
      </form>
      {code && <div className="card"><p className="mb-2">Bu kodu kişiye iletin (7 gün geçerli). Girişte "Kodum var" bölümüne yapıştırıp şifresini belirleyecek:</p><textarea className="field font-mono text-xs" readOnly value={code} onFocus={(e) => e.target.select()} /></div>}
      <div className="space-y-2">
        {users.map((u) => (
          <div key={u.id} className="card flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><div className="font-semibold">{u.name || u.email}</div><div className="text-sm opacity-70">{u.email}{!u.hasPassword && " · davet bekliyor"}{!u.active && " · devre dışı"}</div></div>
            <select className="field w-36" value={u.role} disabled={u.id === me?.id} onChange={(e) => run(() => api.updateUser(u.id, { role: e.target.value as User["role"] }))}><option value="editor">Editör</option><option value="admin">Yönetici</option></select>
            <button className="btn-ghost" onClick={() => run(async () => setCode((await api.resetUser(u.id)).setupToken))}><KeyRound size={18} /> Şifre kodu</button>
            <button className="btn-ghost" disabled={u.id === me?.id} onClick={() => run(() => api.updateUser(u.id, { active: !u.active }))}>{u.active ? "Devre dışı bırak" : "Etkinleştir"}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
