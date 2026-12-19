import { useEffect, useState } from "react";
import { api } from "../api/client";
import { fmtDate } from "../components/ui";
import type { AuditRow, User } from "../api/types";

export function AuditPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [user, setUser] = useState("");
  useEffect(() => { api.users().then((r) => setUsers(r.users)).catch(() => {}); }, []);
  useEffect(() => { api.audit({ from, to: to ? `${to}T23:59:59` : "", user }).then((r) => setRows(r.items)).catch(() => {}); }, [from, to, user]);
  return (
    <div className="space-y-4 pt-6">
      <h1 className="text-3xl">İşlem geçmişi</h1>
      <div className="flex flex-wrap gap-3">
        <input className="field w-44" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input className="field w-44" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <select className="field w-56" value={user} onChange={(e) => setUser(e.target.value)}><option value="">Tüm kullanıcılar</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}</select>
      </div>
      <div className="card">{rows.map((r) => <div key={r.id} className="flex flex-wrap gap-3 border-b border-espresso/10 py-2"><span className="w-44 text-sm opacity-70">{fmtDate(r.ts)}</span><b>{r.user_name}</b><span>{r.action}</span><span className="opacity-70">{r.target}</span></div>)}{!rows.length && <p className="opacity-60">Kayıt yok.</p>}</div>
    </div>
  );
}
