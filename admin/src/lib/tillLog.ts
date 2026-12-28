/* Kasa hareketlerinin okunur karşılıkları. Türler worker/src/pos.js ve pos-log.js'teki this.log.write çağrılarıyla aynıdır. */
import { Ban, ChefHat, CreditCard, Percent, Receipt, ShoppingBasket, Tags, type LucideIcon } from "lucide-react";
import { idText } from "./backup";
import type { TillEvent } from "../api/types";

export const EVENT_GROUPS: { key: string; title: string; icon: LucideIcon; types: Record<string, string> }[] = [
  { key: "g:cart", title: "Sepet (kaydedilmeden)", icon: ShoppingBasket, types: { cart_add: "Sepete ekledi", cart_qty: "Sepette adedi değiştirdi", cart_remove: "Sepetten çıkardı" } },
  { key: "g:order", title: "Adisyon", icon: Receipt, types: { open: "Masayı açtı", add: "Siparişi kaydetti", qty: "Adisyonda adedi değiştirdi", guests: "Kişi sayısını değiştirdi", note: "Adisyon notunu değiştirdi", move: "Masayı taşıdı" } },
  { key: "g:remove", title: "Silme ve iptal", icon: Ban, types: { remove: "Adisyondan ürün sildi", cancel: "Adisyon iptal oldu", undo: "Kapanan adisyonu geri aldı" } },
  { key: "g:discount", title: "İndirim ve ikram", icon: Percent, types: { discount: "İndirimi değiştirdi", gift: "Ürünü ikram etti", gift_undo: "Ürün ikramını geri aldı", reward: "Muse Kart ikramı yaptı", reward_undo: "Muse Kart ikramını geri aldı", card: "Muse Kart'ı değiştirdi" } },
  { key: "g:pay", title: "Ödeme", icon: CreditCard, types: { pay: "Ödeme aldı", close: "Adisyonu kapattı", count: "Kasayı saydı" } },
  { key: "g:kitchen", title: "Mutfak", icon: ChefHat, types: { kitchen: "Siparişin aşamasını değiştirdi", kitchen_cats: "Mutfağa düşen kategorileri değiştirdi" } },
  { key: "g:list", title: "Ürün ve masa listesi", icon: Tags, types: { stock: "Var / Tükendi değiştirdi", product_new: "Ürün ekledi", product: "Ürünü değiştirdi", product_del: "Ürünü sildi", photo: "Ürün fotoğrafını değiştirdi", table_new: "Masa ekledi", table: "Masayı değiştirdi", table_del: "Masayı sildi", restore: "Kasayı yedekten geri yükledi" } }
];
const groupOf = (type: string) => EVENT_GROUPS.find((g) => type in g.types);

export const eventText = (e: TillEvent) => groupOf(e.type)?.types[e.type] ?? e.type;
export const eventIcon = (type: string) => groupOf(type)?.icon ?? Receipt;
export const eventDetail = (e: TillEvent) => [e.tableName, e.product, e.type === "restore" ? `${idText(e.note)} yedeği` : e.note].filter(Boolean).join(" · ");
/** Seçim: "" hepsi, "g:…" bir küme, yoksa tek tür */
export const typesOf = (kind: string) => (!kind ? undefined : kind.startsWith("g:") ? Object.keys(EVENT_GROUPS.find((g) => g.key === kind)!.types) : [kind]);
