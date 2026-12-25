import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { mediaSrc } from "../api/client";

/** Sitedeki bir görselin küçük hâli; görsel yoksa ya da açılmazsa simge. */
export function Thumb({ src, icon: Icon, className = "h-14 w-14" }: { src?: string; icon: LucideIcon; className?: string }) {
  const [broken, setBroken] = useState("");
  return src && broken !== src
    ? <img src={mediaSrc(src)} alt="" loading="lazy" decoding="async" onError={() => setBroken(src)} className={`shrink-0 rounded-xl object-cover ${className}`} />
    : <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-xl bg-caramel/20 ${className}`}><Icon className="h-2/5 w-2/5" strokeWidth={1.5} /></span>;
}
