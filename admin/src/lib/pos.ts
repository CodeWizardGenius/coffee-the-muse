import type { PosOrder } from "../api/types";

/** Kasa: tutarlar her yerde KURUŞ cinsinden tam sayıdır. */
export const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: kurus % 100 ? 2 : 0 });
/** "12,50" → 1250; geçersizse null. */
export const parseTl = (s: string) => {
  const v = s.trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
};
/** Sunucu nedeni düz yazı olarak saklar; listeyi değiştirmek eski kayıtları etkilemez. */
export const REMOVE_REASONS = ["Yanlış girildi", "Müşteri vazgeçti", "Ürün kalmamış", "Beğenilmedi", "Geç kaldı"];
export const DISCOUNT_REASONS = ["İşletme ikramı", "Çalışana", "Tanıdık", "Hata ya da gecikme oldu", "Etkinlik"];
/** Seçilen ürünlerin indirim düşülmüş payı; hepsi seçildiyse kalanın tamamı. Sunucu aynı hesabı yapar (worker/src/pos.js > shareOf). */
export const shareOf = (order: PosOrder, items: { lineId: string; qty: number }[]) => {
  if (items.reduce((n, i) => n + i.qty, 0) === order.lines.reduce((n, l) => n + l.left, 0)) return order.due;
  const gross = items.reduce((n, i) => n + i.qty * order.lines.find((l) => l.id === i.lineId)!.price, 0);
  return Math.min(order.due, Math.round((gross * order.total) / (order.total + order.discount)));
};
export const METHODS = { cash: "Nakit", card: "Kart", other: "Diğer" } as const;
export const has = (name: string, q: string) => name.toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr"));
export const clock = (ts: number) => new Date(ts).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
/** Dosya adını ürün adıyla eşleştirmek için: "Türk Kahvesi.webp" → "turkkahvesi" */
export const plain = (s: string) => s.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
/** "bugün", "dün", "12 gün önce" */
export const fmtDay = (ts: number) => {
  const start = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const n = Math.round((start(Date.now()) - start(ts)) / 86400000);
  return n <= 0 ? "bugün" : n === 1 ? "dün" : `${n} gün önce`;
};
