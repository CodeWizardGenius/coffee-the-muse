/** Kasa: tutarlar her yerde KURUŞ cinsinden tam sayıdır. */
export const tl = (kurus: number) => (kurus / 100).toLocaleString("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: kurus % 100 ? 2 : 0 });
/** "12,50" → 1250; geçersizse null. */
export const parseTl = (s: string) => {
  const v = s.trim().replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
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
