import { useEffect, useState } from "react";
import { Undo2 } from "lucide-react";
import { api, errorText } from "../api/client";
import { fmtDate } from "../components/ui";
import { CONTENT_NAMES } from "../lib/audit";
import type { MenuDoc, TrashRow } from "../api/types";

export function TrashPage() {
  const [rows, setRows] = useState<TrashRow[]>([]);
  const [msg, setMsg] = useState("");
  const load = () => api.trashList().then((r) => setRows(r.items)).catch((e) => setMsg(errorText(e)));
  useEffect(() => { load(); }, []);

  // Geri alınan kayıt, ilgili koleksiyonun taslağına eklenir; yayınlamak için ilgili ekrandan Yayınla'ya basılır.
  const restore = async (row: TrashRow) => {
    try {
      const r: string = await (api as any).restoreAndMerge(row);
      setMsg(r); load();
    } catch (e) { setMsg(errorText(e)); }
  };
  return (
    <div className="space-y-4 pt-6">
      <h1 className="text-3xl">Çöp kutusu</h1>
      <p className="opacity-70">Silinenler 30 gün burada saklanır.</p>
      {msg && <p>{msg}</p>}
      {rows.map((r) => (
        <div key={r.id} className="card flex items-center gap-3"><div className="min-w-0 flex-1"><b>{r.label || "(adsız)"}</b><div className="text-sm opacity-70">{CONTENT_NAMES[r.collection] ?? r.collection} · {r.deleted_by} · {fmtDate(r.deleted_at)}</div></div>
          <button className="btn-ghost" onClick={() => restore(r)}><Undo2 size={18} /> Geri al</button></div>
      ))}
      {!rows.length && <p className="opacity-60">Çöp kutusu boş.</p>}
    </div>
  );
}
export type _Unused = MenuDoc;
