/* Yedeklerin okunur karşılıkları (worker/src/backup.js) */
import type { BackupDiff, BackupItem, BackupJob, BackupPart } from "../api/types";

export const KINDS: Record<BackupItem["kind"], string> = { auto: "Gece yedeği", manual: "Elle alındı", safety: "Geri yüklemeden önce", upload: "Dosyadan yüklendi" };
export const PARTS: Record<BackupPart, { title: string; text: string }> = {
  kasa: { title: "Kasa", text: "Adisyonlar, ödemeler, kasa ürünleri, masalar ve kasa sayımları" },
  kart: { title: "Muse Kart", text: "Müşterilerin damgaları ve yedek kodları" },
  site: { title: "Site ve hesaplar", text: "Site menüsü, sayfa yazıları ve ayarlar. Hesaplarda yalnızca silinmiş olanlar geri gelir; şifre, PIN ve yetkiler değişmez." }
};
export const allParts = Object.keys(PARTS) as BackupPart[];

const num = (n: number) => n.toLocaleString("tr-TR");
export const sizeText = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`);
export const contentText = (b: BackupItem) => `${num(b.orders)} adisyon, ${num(b.cards)} kart, ${num(b.products)} ürün · ${sizeText(b.size)}`;

/** O an yapılan iş. Geri yükleme önce bugünün yedeğini alır. */
export const stageText = (job: BackupJob) => /^(plan|check)$/.test(job.stage) && job.type === "compare" ? "Yedek bugünkü verilerle karşılaştırılıyor…"
  : /^(plan|apply|photosBack|settle)$/.test(job.stage) ? "Geri yükleniyor…" : job.type === "restore" ? "Önce bugünkü verilerin yedeği alınıyor…" : "Yedek alınıyor…";

const TABLES: Record<string, string> = { orders: "Adisyon", lines: "Adisyondaki ürün", payments: "Ödeme", products: "Kasa ürünü", tables: "Masa", counts: "Kasa sayımı", cards: "Muse Kart", content: "Site içeriği", users: "Kullanıcı hesabı" };
export type DiffRow = BackupDiff & { label: string };
const add = (a: BackupDiff, b: BackupDiff) => ({ missing: a.missing + b.missing, fill: a.fill + b.fill, changed: a.changed + b.changed, extra: a.extra + b.extra });
const none: BackupDiff = { missing: 0, fill: 0, changed: 0, extra: 0 };
/** Farkı olan kayıtlar; adı bilinmeyenler (işlem kayıtları, ayarlar) tek satırda toplanır. */
export const diffRows = (tables: Record<string, BackupDiff>): DiffRow[] => {
  const known = Object.entries(TABLES).map(([key, label]) => ({ label, ...(tables[key] ?? none) }));
  const rest = Object.entries(tables).filter(([key]) => !(key in TABLES)).reduce((sum, [, d]) => add(sum, d), none);
  return [...known, { label: "İşlem kaydı ve ayar", ...rest }].filter((d) => d.missing + d.changed + d.extra > 0);
};
export const diffTotal = (rows: DiffRow[]) => rows.reduce<BackupDiff>(add, none);
export const count = (n: number, word = "kayıt") => `${num(n)} ${word}`;

/** "2026-12-28_050000" → "28.12.2026 05:00" */
export const idText = (id: string) => id.replace(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)\d\d$/, "$3.$2.$1 $4:$5");
