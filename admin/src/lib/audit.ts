import { roleName } from "../components/nav";
import { idText, PARTS } from "./backup";
import { fmtDay } from "./pos";
import type { AuditRow, Person, Role } from "../api/types";

export const CONTENT_NAMES: Record<string, string> = { menu: "Menü", "menu-category": "Menü kategorisi", site: "İşletme bilgileri", hero: "Ana sayfa", story: "Hikâye", gallery: "Galeri", announcements: "Duyurular", seo: "SEO", maintenance: "Bakım modu" };

const ACTIONS: Record<string, string> = {
  "giriş": "Giriş yaptı", "kullanıcı.ekle": "Kullanıcı ekledi", "kullanıcı.güncelle": "Kullanıcıyı güncelledi", "kullanıcı.sıfırlama": "Şifre kodu oluşturdu", "kullanıcı.şifre": "Yeni şifre belirledi",
  "kullanıcı.oturum-kapat": "Bütün cihazlardaki oturumunu kapattı", "kullanıcı.e-posta": "Kullanıcıya kendi hesabını açtı",
  "kullanıcı.süper": "Süper yönetici yapıldı", "kullanıcı.pin": "Kasa PIN'i verdi", "kullanıcı.pin-sil": "Kasa PIN'ini kaldırdı", "kullanıcı.pin-kilit": "PIN'i çok kez yanlış girildi, kilitlendi",
  "içerik.yayınla": "Yayınladı", "içerik.taslak": "Taslak kaydetti", "çöp.sil": "Sildi", "çöp.geri-al": "Çöpten geri aldı", "medya.yükle": "Fotoğraf yükledi",
  "google.yorum-cevabı": "Google yorumuna cevap yazdı", "google.cevap-sil": "Google yorum cevabını sildi",
  "google.menü-gönder": "Sitedeki menüyü Google'a gönderdi", "google.menü-düzenle": "Google menüsünü düzenledi",
  "facebook.düzenle": "Facebook Sayfasını düzenledi", "facebook.mesaj": "Facebook mesajına yanıt yazdı", "facebook.mesaj-sil": "Facebook yazışmasını uygulamadan sildi",
  "kasa.qty": "Adisyonda adet azalttı", "kasa.discount": "Adisyona indirim yaptı", "kasa.move": "Masayı taşıdı", "kasa.undo": "Kapanan adisyonu geri aldı",
  "kasa.product": "Kasa ürününü değiştirdi", "kasa.table": "Masa listesini değiştirdi",
  "whatsapp.ekle": "WhatsApp bildirimine numara ekledi", "whatsapp.çıkar": "WhatsApp bildiriminden numara çıkardı", "whatsapp.güncelle": "WhatsApp bildirimini değiştirdi", "cihaz.çıkar": "Cihazı listeden çıkardı", "mesajlar.sil": "WhatsApp sohbetini sildi",
  "yedek.al": "Yedek aldı", "yedek.indir": "Yedeği indirdi", "yedek.yükle": "Dosyadan yedek yükledi", "yedek.geri-yükle": "Yedekten geri yükledi",
  "kasa.reward": "Muse Kart ikramı", "kasa.quick": "Muse Kart ikramı"
};
/** Kaç gün önce, "2026-12-26" biçiminde. resetHour: günün değiştiği saat */
export const isoDay = (ago: number, resetHour = 0) => new Date(Date.now() - ago * 86400000 - resetHour * 3600000).toLocaleDateString("en-CA");
export const dayTitle = (ts: number) => {
  const d = new Date(ts).toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }), near = fmtDay(ts);
  return near === "bugün" || near === "dün" ? `${near === "dün" ? "Dün" : "Bugün"} · ${d}` : d;
};

export const actionText = (r: AuditRow) => ACTIONS[r.action] ?? r.action;

/** "rol=editor aktif=1" → "Editör, hesabı açık". Ayrıntı yalnızca süper yöneticiye gelir (worker/src/admin.js > op_auditList). */
const roleDetail = (r: AuditRow) => {
  const [, role, active] = r.detail.match(/^(?:rol=)?(admin|editor|waiter|kitchen)(?: aktif=([01]))?$/) ?? [];
  return role ? ` · ${roleName({ role: role as Role })}${active ? `, hesabı ${active === "1" ? "açık" : "kapalı"}` : ""}` : "";
};

/** Google yorum numarası ve dosya adı gibi teknik değerler yerine okunur karşılığı. */
export const targetText = (r: AuditRow) => {
  if (/^(google|kasa|facebook)\./.test(r.action)) return r.detail;
  if (r.action.startsWith("yedek.")) return [idText(r.target), r.detail.replace(/\b(kasa|kart|site)\b/g, (p) => `${PARTS[p as keyof typeof PARTS].title},`).replace(/, (tamamen|eksikler)$/, (_, how) => `: ${how === "tamamen" ? "tamamen o güne dönüldü" : "yalnızca eksikler"}`)].filter(Boolean).join(" · ");
  if (r.action === "medya.yükle" || r.action === "kullanıcı.şifre" || r.action === "giriş") return "";
  if (r.action === "kullanıcı.ekle" || r.action === "kullanıcı.güncelle") return r.target + roleDetail(r);
  const [key, ...label] = r.target.split(": "); // "menu: Latte" → "Menü: Latte"
  return CONTENT_NAMES[key] ? [CONTENT_NAMES[key], ...label].join(": ") : r.target;
};

/** İlk kurulumda adı bozuk harfle kaydedilen satırlarda kullanıcının şimdiki adı gösterilir. */
export const actorText = (r: AuditRow, users: Person[]) => {
  if (r.user_name && !r.user_name.includes("\uFFFD")) return r.user_name;
  const u = users.find((x) => x.id === r.user_id);
  return u?.name || u?.email || r.user_name || "Sistem";
};
