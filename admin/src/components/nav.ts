import type { Person, Role, User } from "../api/types";
import { PHONE } from "../lib/phone";
import { Armchair, BarChart3, CheckCircle2, ChefHat, Coffee, DatabaseBackup, Facebook, HeartHandshake, History, Home, Image, MapPin, Megaphone, MessageCircle, MessageSquare, MessagesSquare, Monitor, QrCode, Receipt, Settings, Store, Tags, Trash2, Users, Youtube, type LucideIcon } from "lucide-react";

export interface Page { to: string; label: string; icon: LucideIcon; admin?: boolean; /** Yalnızca süper yönetici */ super?: boolean; /** Garson da görür */ waiter?: boolean; /** Mutfak hesabı da görür */ kitchen?: boolean; /** Aramada bulunması için başka sözcükler */ words?: string }

export const ROLE_NAMES: Record<Role, string> = { admin: "Yönetici", editor: "Editör", waiter: "Garson", kitchen: "Mutfak" };
/** Rolleri göremeyene role gelmez. */
export interface WithRole { role?: Role; super?: boolean }
export const roleName = (u: WithRole) => (u.super ? "Süper Yönetici" : u.role ? ROLE_NAMES[u.role] : "");
/** Açılır listelerde: "Ayşe (Garson)" */
export const nameWithRole = (u: Person) => { const role = roleName(u); return `${u.name || u.email}${role ? ` (${role})` : ""}`; };
/** Rolleri, kendi rolü dahil, yalnızca süper yönetici görür. Sunucu da başkasına göndermez (worker/src/admin.js > publicUser). */
export const seesRoles = (u?: User | null): u is User => !!u?.devices;
/** Yalnızca menüyü düzenler; asıl yetki sunucudadır (worker/src/admin.js > mayUse). */
export const mayOpen = (p: Page, u?: User | null) => p.super ? !!u?.devices : mayOpenAs(p, u?.role);
const mayOpenAs = (p: Page, role?: Role) => role === "admin" || (role === "editor" && !p.admin) || (role === "waiter" && !!p.waiter) || (role === "kitchen" && !!p.kitchen);

export const GROUPS: { title: string; pages: Page[] }[] = [
  { title: "", pages: [{ to: "/", label: "Panel", icon: BarChart3, words: "gösterge özet bugün" }] },
  { title: "Kasa", pages: [
    { to: "/masalar", label: "Masalar ve Kasa", icon: Armchair, waiter: true, words: "sipariş adisyon ödeme hızlı satış" },
    { to: "/mutfak", label: "Mutfak", icon: ChefHat, kitchen: true, words: "yemek sipariş hazırlanıyor hazır" },
    { to: "/kasa-urunleri", label: "Kasa Ürünleri", icon: Tags, words: "fiyat fotoğraf masa ekle" },
    { to: "/rapor", label: "Satış Raporu", icon: Receipt, admin: true, words: "ciro kazanç gün sonu kasa sayımı z raporu fark ikram silinen" },
    { to: "/musteriler", label: "Müşteri Devamlılığı", icon: HeartHandshake, admin: true, words: "muse kart damga müdavim" }
  ] },
  { title: "Müşteriyle iletişim", pages: [
    { to: "/mesajlar", label: "WhatsApp Mesajları", icon: MessageCircle, words: "sohbet müşteri yanıt yaz" },
    { to: "/yorumlar", label: "Google Yorumları", icon: MessageSquare, words: "cevap yıldız puan" },
    { to: "/google-menu", label: "Google'daki Menü", icon: MapPin, words: "haritalar" },
    { to: "/facebook-mesajlari", label: "Facebook Mesajları", icon: MessagesSquare, words: "messenger sohbet müşteri yanıt yaz gelen kutusu" },
    { to: "/facebook", label: "Facebook Sayfası", icon: Facebook, admin: true, words: "sosyal medya tanıtım künye çalışma saatleri" }
  ] },
  { title: "İnternet sitesi", pages: [
    { to: "/stok", label: "Var / Tükendi", icon: CheckCircle2, words: "stok bitti" },
    { to: "/menu", label: "Site Menüsü", icon: Coffee, words: "ürün fiyat zam kategori yazdır" },
    { to: "/qr", label: "Menü QR Kodları", icon: QrCode, words: "karekod masa kartı yazdır" },
    { to: "/anasayfa", label: "Ana Sayfa", icon: Home, words: "açılış video hikâye" },
    { to: "/galeri", label: "Galeri", icon: Image, words: "fotoğraf" },
    { to: "/duyurular", label: "Duyurular", icon: Megaphone, words: "kampanya şerit" }
  ] },
  { title: "Diğer", pages: PHONE ? [] : [{ to: "/youtube", label: "YouTube", icon: Youtube, words: "müzik video" }] }
];

/** Yan menüde tek madde ("Ayarlar"); sayfalar arasında üstteki sekmelerle geçilir. */
export const SETTINGS: Page[] = [
  { to: "/isletme", label: "İşletme", icon: Store, admin: true, words: "adres telefon çalışma saatleri tatil özel gün" },
  { to: "/ayarlar", label: "Site ve Bildirimler", icon: Settings, admin: true, words: "bakım modu seo whatsapp numara gönderim geçmişi otomatik başlat açılış" },
  { to: "/cihazlar", label: "Cihazlar ve Sistem", icon: Monitor, super: true, words: "bilgisayar telefon tablet donanım ağ ip mac pil batarya bilgileri disk bellek ram işlemci hata çökme sürüm rapor" },
  { to: "/kullanicilar", label: "Kullanıcılar", icon: Users, admin: true, words: "personel garson pin şifre davet" },
  { to: "/gecmis", label: "İşlem Geçmişi", icon: History, admin: true, words: "kim yaptı kayıt garson sepet silinen iptal" },
  { to: "/yedekler", label: "Yedekler", icon: DatabaseBackup, admin: true, words: "yedek yedekleme geri yükle kopya indir kayıp veri" },
  { to: "/cop", label: "Çöp Kutusu", icon: Trash2, words: "silinen geri al" }
];
