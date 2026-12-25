import type { AuditRow, User } from "../api/types";

export const CONTENT_NAMES: Record<string, string> = { menu: "Menü", "menu-category": "Menü kategorisi", site: "İşletme bilgileri", hero: "Ana sayfa", story: "Hikâye", gallery: "Galeri", announcements: "Duyurular", seo: "SEO", maintenance: "Bakım modu" };

const ACTIONS: Record<string, string> = {
  "giriş": "Giriş yaptı", "kullanıcı.ekle": "Kullanıcı ekledi", "kullanıcı.güncelle": "Kullanıcıyı güncelledi", "kullanıcı.sıfırlama": "Şifre kodu oluşturdu", "kullanıcı.şifre": "Yeni şifre belirledi",
  "içerik.yayınla": "Yayınladı", "içerik.taslak": "Taslak kaydetti", "çöp.sil": "Sildi", "çöp.geri-al": "Çöpten geri aldı", "medya.yükle": "Fotoğraf yükledi",
  "google.yorum-cevabı": "Google yorumuna cevap yazdı", "google.cevap-sil": "Google yorum cevabını sildi",
  "google.menü-gönder": "Sitedeki menüyü Google'a gönderdi", "google.menü-düzenle": "Google menüsünü düzenledi",
  "kasa.qty": "Adisyonda adet azalttı", "kasa.discount": "Adisyona indirim yaptı", "kasa.move": "Masayı taşıdı", "kasa.undo": "Kapanan adisyonu geri aldı",
  "kasa.product": "Kasa ürününü değiştirdi", "kasa.table": "Masa listesini değiştirdi",
  "kasa.reward": "Muse Kart ikramı", "kasa.quick": "Muse Kart ikramı"
};
export const actionText = (r: AuditRow) => ACTIONS[r.action] ?? r.action;

/** Google yorum numarası ve dosya adı gibi teknik değerler yerine okunur karşılığı. */
export const targetText = (r: AuditRow) => {
  if (/^(google|kasa)\./.test(r.action)) return r.detail;
  if (r.action === "medya.yükle" || r.action === "kullanıcı.şifre" || r.action === "giriş") return "";
  const [key, ...label] = r.target.split(": "); // "menu: Latte" → "Menü: Latte"
  return CONTENT_NAMES[key] ? [CONTENT_NAMES[key], ...label].join(": ") : r.target;
};

/** İlk kurulumda adı bozuk harfle kaydedilen satırlarda kullanıcının şimdiki adı gösterilir. */
export const actorText = (r: AuditRow, users: User[]) => {
  if (r.user_name && !r.user_name.includes("\uFFFD")) return r.user_name;
  const u = users.find((x) => x.id === r.user_id);
  return u?.name || u?.email || r.user_name || "Sistem";
};
