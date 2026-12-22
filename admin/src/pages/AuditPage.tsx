import { useEffect, useState } from "react";
import { api } from "../api/client";
import { fmtDate } from "../components/ui";
import { actionText, actorText, targetText } from "../lib/audit";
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
      <div className="card">{rows.map((r) => <div key={r.id} className="flex gap-3 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10"><span className="w-40 shrink-0 text-sm opacity-70">{fmtDate(r.ts)}</span><div className="min-w-0 flex-1"><b>{actorText(r, users)}</b> · {actionText(r)}{targetText(r) && <div className="text-sm opacity-70">{targetText(r)}</div>}</div></div>)}{!rows.length && <p className="opacity-60">Kayıt yok.</p>}</div>
    </div>
  );
}
