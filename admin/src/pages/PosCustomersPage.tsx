import { useEffect, useState } from "react";
import { api, errorText } from "../api/client";
import { cardNo } from "../components/CardBox";
import { fmtDay, tl } from "../lib/pos";
import type { PosCustomers } from "../api/types";

type View = "all" | "regular" | "lost";
const AWAY_MS = 30 * 86400000;

/** Muse Kart'lı müşteriler ne sıklıkla geliyor? Ad ve telefon tutulmaz, kart numarası görünür. */
export function PosCustomersPage() {
  const [d, setD] = useState<PosCustomers | null>(null);
  const [err, setErr] = useState("");
  const [view, setView] = useState<View>("all");
  useEffect(() => { api.pos<PosCustomers>("customers").then(setD).catch((e) => setErr(errorText(e))); }, []);
  if (!d) return <p className="pt-6 text-base">{err || "Yükleniyor…"}</p>;

  const pct = (a: number, b: number) => (b ? `%${Math.round((a / b) * 100)}` : "–");
  const test: Record<View, (c: PosCustomers["customers"][number]) => boolean> = {
    all: () => true, regular: (c) => c.visits >= 3 && Date.now() - c.last <= AWAY_MS, lost: (c) => c.visits >= 2 && Date.now() - c.last > AWAY_MS
  };
  const rows = d.customers.filter(test[view]);
  const stats: [string, string][] = [
    [String(d.active), "Kartıyla gelen müşteri"], [pct(d.returning, d.active), "Birden fazla kez gelen"],
    [pct(d.cardOrders, d.orders), "Kart okutulan adisyon"], [`${d.rewards} · ${tl(d.rewardAmount)}`, "Verilen ücretsiz kahve"]
  ];
  return (
    <div className="space-y-6 pt-6">
      <div><h1 className="text-4xl">Müşteri Devamlılığı</h1><p className="mt-2 opacity-80">Kasada Muse Kart'ı eklenen müşteriler. Ad ve telefon tutulmaz.</p></div>
      <section><h2 className="mb-4 text-2xl">Son 30 gün</h2>
        <div className="grid gap-4 md:grid-cols-4">{stats.map(([v, label]) => <div key={label} className="card"><div className="text-2xl font-semibold">{v}</div>{label}</div>)}</div></section>
      <div className="flex flex-wrap gap-2">{([["all", "Tümü"], ["regular", "Müdavimler"], ["lost", "Uzun süredir gelmeyenler"]] as [View, string][]).map(([k, label]) =>
        <button key={k} aria-pressed={view === k} className={view === k ? "btn-primary" : "btn-ghost"} onClick={() => setView(k)}>{label} ({d.customers.filter(test[k]).length})</button>)}</div>
      {view !== "all" && <p className="opacity-80">{view === "regular" ? "En az 3 ayrı gün gelmiş ve son 30 günde uğramış müşteriler." : "Önceden en az 2 kez gelmiş, 30 günden uzun süredir uğramamış müşteriler."}</p>}
      {rows.length ? <div className="card overflow-x-auto"><table className="w-full text-left">
        <thead><tr className="border-b border-espresso/20 dark:border-cream/20">{["Kart", "Geliş", "Son geliş", "Ücretsiz kahve", "Toplam harcama"].map((h, i) => <th key={h} className={`p-2 ${i === 1 || i > 2 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((c) => <tr key={c.id} className="border-b border-espresso/10 last:border-0 dark:border-cream/10">
          <td className="p-2 font-semibold tracking-wider">{cardNo(c.id)}</td><td className="p-2 text-right">{c.visits} gün</td><td className="p-2">{fmtDay(c.last)}</td><td className="p-2 text-right">{c.rewards}</td><td className="p-2 text-right font-semibold">{tl(c.spent)}</td></tr>)}</tbody>
      </table></div> : <p className="card">{d.total ? "Bu listede müşteri yok." : "Henüz kartlı satış yok. Masalar ve Kasa'da adisyona \"Muse Kart ekle\" ile müşterinin kartını ekleyin."}</p>}
      {d.total > d.customers.length && <p className="opacity-70">En son gelen {d.customers.length} müşteri gösteriliyor.</p>}
    </div>
  );
}
