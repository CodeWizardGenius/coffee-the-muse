import { useEffect, useMemo, useState } from "react";
import { Armchair, Globe, History, MapPin, Users, type LucideIcon } from "lucide-react";
import { api, errorText } from "../api/client";
import { nameWithRole } from "../components/nav";
import { TillLog } from "../components/TillLog";
import { Chip, Empty, Field, Loading, Notice, PageHead, SearchBox, Tabs } from "../components/ui";
import { actionText, actorText, dayTitle, isoDay as iso, targetText } from "../lib/audit";
import { clock, has } from "../lib/pos";
import type { AuditRow, Person } from "../api/types";

type Kind = "all" | "till" | "site" | "google" | "user";
const KINDS: Record<Kind, [string, LucideIcon]> = { all: ["Hepsi", History], till: ["Kasanın eski kayıtları", Armchair], site: ["Site", Globe], google: ["Google", MapPin], user: ["Giriş ve kullanıcılar", Users] };
const kindOf = (r: AuditRow): Kind => (r.action.startsWith("kasa.") ? "till" : r.action.startsWith("google.") ? "google" : /^(giriş|kullanıcı)/.test(r.action) ? "user" : "site");
const LIMIT = 500;

export function AuditPage() {
  const [tab, setTab] = useState<"till" | "office">("till");
  const [users, setUsers] = useState<Person[]>([]);
  // Süper yöneticinin kayıtları başkasına gelmez (worker/src/admin.js > op_auditList): listede adı da olmasın
  useEffect(() => { api.users().then((r) => setUsers(r.users.filter((u) => !u.locked))).catch(() => {}); }, []);
  return <div className="space-y-6 pt-6">
    <PageHead title="İşlem Geçmişi" sub="Kim, ne zaman, ne yaptı? Kasa hareketleri 12 ay saklanır." />
    <Tabs value={tab} onChange={setTab} items={[["till", "Kasa hareketleri"], ["office", "Site ve kullanıcılar"]]} />
    {tab === "till" ? <TillLog users={users} /> : <OfficeLog users={users} />}
  </div>;
}

/** Site, Google ve kullanıcı işlemleri; 0.1.24'ten önceki kasa kayıtları da buradadır. */
function OfficeLog({ users }: { users: Person[] }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [user, setUser] = useState("");
  const [kind, setKind] = useState<Kind>("all"); const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    // Gün sınırları bu bilgisayarın saatine göre
    const at = (d: string, t: string) => (d ? new Date(`${d}T${t}`).toISOString() : "");
    api.audit({ from: at(from, "00:00:00"), to: at(to, "23:59:59.999"), user, limit: String(LIMIT) }).then((r) => { if (live) { setRows(r.items); setErr(""); } }).catch((e) => { if (live) setErr(errorText(e)); });
    return () => { live = false; };
  }, [from, to, user]);

  const found = useMemo(() => (rows ?? []).filter((r) => has(`${actorText(r, users)} ${actionText(r)} ${targetText(r)}`, q)), [rows, users, q]);
  const days = useMemo(() => {
    const m = new Map<string, AuditRow[]>();
    for (const r of found) if (kind === "all" || kindOf(r) === kind) { const d = dayTitle(r.ts); m.set(d, [...(m.get(d) ?? []), r]); }
    return [...m];
  }, [found, kind]);
  const range = (label: string, a: string, b: string) => <Chip on={from === a && to === b} onClick={() => { setFrom(a); setTo(b); }}>{label}</Chip>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-2">
        {range("Tüm zamanlar", "", "")}{range("Bugün", iso(0), iso(0))}{range("Dün", iso(1), iso(1))}{range("Son 7 gün", iso(6), iso(0))}
        <Field label="Başlangıç"><input className="field !w-36 md:!w-44" type="date" max={to || undefined} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Bitiş"><input className="field !w-36 md:!w-44" type="date" min={from || undefined} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Kişi, ürün ya da işlem ara…" />
        <select className="field !w-56" aria-label="Kullanıcı" value={user} onChange={(e) => setUser(e.target.value)}><option value="">Bütün kullanıcılar</option>{users.map((u) => <option key={u.id} value={u.id}>{nameWithRole(u)}</option>)}</select>
      </div>
      <div className="flex flex-wrap gap-2">{(Object.keys(KINDS) as Kind[]).filter((k) => k !== "till" || found.some((r) => kindOf(r) === k)).map((k) => { const [label, Icon] = KINDS[k]; return <Chip key={k} on={kind === k} onClick={() => setKind(k)} count={k === "all" ? found.length : found.filter((r) => kindOf(r) === k).length}><Icon size={18} /> {label}</Chip>; })}</div>
      {err && <Notice error>{err}</Notice>}
      {!rows && !err && <Loading />}
      {days.map(([d, list]) => <section key={d}><h2 className="mb-2 text-base font-semibold">{d}</h2><div className="card !py-1">
        {list.map((r) => { const Icon = KINDS[kindOf(r)][1]; return <div key={r.id} className="flex items-center gap-4 border-b border-espresso/10 py-2 last:border-0 dark:border-cream/10">
          <Icon size={20} className="shrink-0 opacity-60" aria-hidden="true" /><div className="min-w-0 flex-1"><b>{actorText(r, users)}</b> · {actionText(r)}{targetText(r) && <div className="text-sm opacity-70">{targetText(r)}</div>}</div><span className="shrink-0 tabular-nums opacity-70">{clock(r.ts)}</span></div>; })}</div></section>)}
      {rows && !days.length && <Empty icon={History} title="Kayıt bulunamadı" text="Tarihi ya da filtreleri değiştirip yeniden bakın." />}
      {rows && rows.length >= LIMIT && <p className="opacity-70">En yeni {rows.length} kayıt gösteriliyor. Daha eskisi için tarih seçin.</p>}
    </div>
  );
}
