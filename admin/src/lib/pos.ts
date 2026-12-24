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
