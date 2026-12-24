import { useState } from "react";
import { Beef, CakeSlice, Coffee, CupSoda, Drumstick, EggFried, GlassWater, Martini, Pizza, Sandwich, Soup, Utensils, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { api } from "../api/client";
import { plain } from "../lib/pos";
import type { PosProduct } from "../api/types";

// Sıra önemlidir: ilk eşleşen kullanılır ("Soğuk Kahveler" kahveden önce)
const ICONS: [RegExp, LucideIcon, string][] = [
  [/kokteyl/, Martini, "bg-fuchsia-200 text-fuchsia-950"], [/sogukkahve/, CupSoda, "bg-amber-200 text-amber-950"], [/soguk|mesrubat/, GlassWater, "bg-sky-200 text-sky-950"],
  [/kahvalti/, EggFried, "bg-yellow-200 text-yellow-950"], [/kahve/, Coffee, "bg-orange-200 text-orange-950"], [/sicak|cay/, Coffee, "bg-red-200 text-red-950"],
  [/tatli|pasta/, CakeSlice, "bg-pink-200 text-pink-950"], [/burger|tost|sandvic/, Sandwich, "bg-lime-200 text-lime-950"], [/pizza/, Pizza, "bg-red-200 text-red-950"],
  [/makarna|corba/, Soup, "bg-amber-200 text-amber-950"], [/aperatif/, Drumstick, "bg-yellow-200 text-yellow-950"], [/^et|tavuk|kofte/, Beef, "bg-rose-200 text-rose-950"], [/menu/, UtensilsCrossed, "bg-teal-200 text-teal-950"]
];
const look = (category: string) => { const c = plain(category); return ICONS.find(([r]) => r.test(c)) ?? [null, Utensils, "bg-stone-300 text-stone-950"] as const; };

export function CategoryIcon({ category, size = 20 }: { category: string; size?: number }) {
  const Icon = look(category)[1];
  return <Icon size={size} className="shrink-0" aria-hidden="true" />;
}

/** Ürün fotoğrafı; yoksa ya da yüklenemezse kategorinin simgesi. */
export function ProductPhoto({ product, className = "" }: { product: Pick<PosProduct, "category" | "image">; className?: string }) {
  const [broken, setBroken] = useState("");
  const [, Icon, colors] = look(product.category);
  return product.image && broken !== product.image
    ? <img src={api.posImage(product.image)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(product.image!)} className={`bg-white object-cover ${className}`} />
    : <span aria-hidden="true" className={`flex items-center justify-center ${colors} ${className}`}><Icon className="h-2/5 w-2/5" strokeWidth={1.5} /></span>;
}
