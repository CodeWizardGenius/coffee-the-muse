export type Role = "admin" | "editor" | "waiter" | "kitchen";
interface Account { id: string; /** yalnızca PIN ile çalışan garsonda boştur */ email: string; name: string; /** süper yönetici: hesabına başka yönetici dokunamaz */ super?: boolean }
/** Oturumu açık olan kişi */
export interface User extends Account { role: Role; /** cihaz bilgilerini ve kullanıcıların rollerini görebilir (süper yönetici) */ devices?: boolean }
/** Kullanıcılar listesindeki kişi. Rolleri göremeyene role ve super gelmez. */
export interface Person extends Account { role?: Role; /** bu hesabı siz değiştiremezsiniz */ locked?: boolean; /** kasayı kullanmaz, PIN verilmez */ noPin?: boolean; active?: boolean; hasPassword?: boolean; hasPin?: boolean; created_at?: number }

export interface Category { id: string; name: string; title?: string; accent?: string; short?: string; description?: string; order: number; hidden?: boolean }
export interface MenuItem {
  id: string; category: string; name: string; portion?: string; description?: string;
  price: number | null; temperature?: "sicak" | "soguk" | "tatli"; signature?: boolean;
  /** alan yoksa bilgi girilmedi, boş liste "alerjen yok" demektir */ allergens?: string[]; available: boolean; /** pasif: sitede hiç görünmez */ hidden?: boolean; featured?: boolean; featuredOrder?: number;
  image?: string; imageLarge?: string;
  sizes?: { name: "Small" | "Medium" | "Large"; price: number | null }[];
  tags?: string[];
  /** kasadaki karşılığı: fiyat ve durum oradan gelir (lib/menu.ts > fromTill) */ posId?: string;
}
export interface MenuDoc { updated?: string; currency?: string; note?: string; categories: Category[]; items: MenuItem[]; /** siteye konmayan kasa ürünleri */ posSkip?: string[] }

export interface DayHours { open: string; close: string; closed?: boolean }
export interface SpecialDay { date: string; label: string; closed: boolean; open?: string; close?: string }
export interface SiteDoc {
  name: string; description: string; phone: string; whatsapp: string; email?: string; instagram: string;
  googleMapsUrl: string; address: { full: string; [k: string]: string };
  hours: Record<string, DayHours>; specialDays?: SpecialDay[];
  coordinates?: { latitude: number; longitude: number }; [k: string]: unknown;
}
export interface Announcement { id: string; title: string; text: string; image?: string; start?: string; end?: string; banner: boolean; active: boolean }
export interface AnnouncementsDoc { items: Announcement[] }
export interface GalleryPhoto { id: string; src: string; alt: string; caption?: string; visible: boolean }
export interface GalleryDoc { items: GalleryPhoto[] }
export interface HeroDoc { eyebrow: string; line1: string; line2: string; subtitle: string; video?: string; poster?: string; loadingText: string }
export interface Scene { id: string; kicker?: string; title: string; text: string; media?: string; ctaText?: string; ctaLink?: string }
export interface StoryDoc { scenes: Scene[] }
export interface SeoDoc { title: string; description: string }
export interface MaintenanceDoc { enabled: boolean }

export type ContentStatus = "draft" | "published" | "modified";
export interface ContentRecord<T> { key: string; status: ContentStatus; draft: T | null; published: T | null; updated_at: number; updated_by: string }
export interface AuditRow { id: number; ts: number; user_id: string; user_name: string; action: string; target: string; detail: string }
export interface TrashRow { id: string; collection: string; label: string; payload: unknown; deleted_at: number; deleted_by: string }
export interface TableCall { id: string; masa: number; type: "waiter" | "bill"; createdAt: number }
export interface GReview {
  id: string; author: string; rating: number; text: string; time: string;
  photo?: string; url?: string; media?: { thumb: string; video: string }[];
  reply: { text: string; time: string; state?: "pending" | "rejected" | "approved"; violation?: string } | null;
}

/** Google yemek menüsü (Business Profile v4). Burada geçmeyen alanlar da (fotoğraf, seçenek…) olduğu gibi korunur. */
export interface GLabel { displayName: string; description?: string; languageCode?: string }
export interface GPrice { currencyCode: string; units?: string; nanos?: number }
export interface GItem { labels: GLabel[]; attributes?: { price?: GPrice; [k: string]: unknown }; [k: string]: unknown }
export interface GSection { labels: GLabel[]; items?: GItem[]; [k: string]: unknown }
export interface GMenu { labels: GLabel[]; sections?: GSection[]; [k: string]: unknown }
export interface GoogleMenuState { menu: { menus: GMenu[] }; version: string }

/** Kasa. Bütün tutarlar kuruştur. */
export type PayMethod = "cash" | "card" | "other";
export interface PosTable { id: string; name: string; area: string }
export interface PosProduct { id: string; name: string; category: string; price: number; available: boolean; /** boşsa fotoğraf yok */ image?: string; /** Muse Kart damgası kazandırır */ stamp?: boolean }
/** Müşterinin Muse Kart'ı; ad ya da telefon tutulmaz */
export interface PosCard { id: string; stamps: number; balance: number; rewardReady: boolean; lastStampAt: number; visits: number; lastVisit: number; usual: string[] }
export interface PosCustomers {
  total: number; active: number; returning: number; orders: number; cardOrders: number; rewards: number; rewardAmount: number;
  customers: { id: string; visits: number; first: number; last: number; rewards: number; spent: number }[];
}
export interface PosLine { id: string; productId: string; name: string; category: string; price: number; qty: number; note: string; stamp: number; createdAt: number; createdBy: string; /** ikram edilen adet */ free: number; freeReason: string; /** tek tek ödenebilecek adet */ left: number }
export interface PosPayment { id: string; method: PayMethod; amount: number; ts: number; createdBy: string }
export interface PosOrder {
  id: string; tableId: string | null; tableName: string; status: "open" | "paid" | "cancelled" | "merged"; guests: number; note: string;
  discountKind: "pct" | "tl"; discountValue: number; discountReason?: string; openedAt: number; openedBy: string; closedAt: number; closedBy: string; day: string;
  cardId: string; reward: number; rewardLineId: string; /** kapanınca karta eklenecek damga */ stamps: number;
  /** ikram edilen ürünlerin tutarı */ gift: number; /** mutfaktaki yemek ne zaman hazır oldu; yoksa 0 */ readyAt: number;
  lines: PosLine[]; payments: PosPayment[]; subtotal: number; discount: number; total: number; paid: number; due: number;
}
export interface PosState { /** her değişiklikte artar */ rev: number; day: string; tables: PosTable[]; products: PosProduct[]; open: PosOrder[] }
export type TicketStatus = "new" | "cooking" | "ready" | "done";
/** Mutfak fişi: birlikte kaydedilen ürünler. cut: sonradan silinen adet, moved: siparişin ilk verildiği masa */
export interface Ticket { id: string; tableName: string; moved: string; createdBy: string; status: TicketStatus; createdAt: number; startedAt: number; readyAt: number; items: { lineId: string; name: string; qty: number; cut: number; note: string }[] }
export interface KitchenState { rev: number; /** sunucunun saati */ now: number; readyMs: number; /** mutfağa düşmeyen kategoriler */ off: string[]; categories: string[]; tickets: Ticket[] }
/** Gün sonu sayımı. sys*: sayım anında kasada görünen tutarlar; sayılmayan alan null */
export interface PosCount { day: string; opening: number; cash: number | null; card: number | null; z: number | null; note: string; sysCash: number; sysCard: number; sysTotal: number; ts: number; userName: string }
/** Kasa hareketi (worker/src/pos-log.js). from/to: okunur eski ve yeni değer. */
export interface TillEvent {
  id: number; ts: number; userId: string; userName: string; /** PIN ile çalışıldıysa bilgisayarın açık hesabı */ account: string; device: string;
  type: string; tableName: string; product: string; from: string; to: string; note: string;
}
export interface TillEventFilter { from?: number; to?: number; userId?: string; tableId?: string; productId?: string; types?: string[]; before?: { ts: number; id: number } | null }
/** Kim, hangi nedenle ne kadar: remove silinen ürün (n adet), discount indirim, free %100 indirimle kapanan adisyon, gift ikram edilen ürün. Neden boşsa eski uygulamadan gelmiştir. */
export interface PosLoss { uid: string; name: string; kind: "remove" | "discount" | "free" | "gift"; reason: string; n: number; amount: number }
export interface PosReport {
  from: string; to: string; /** kasa günü */ today: string; count: number; guests: number; subtotal: number; discount: number; reward: number; gift: number; total: number;
  counts: PosCount[]; /** önceki sayımda güne başlarken kasada olan para */ lastOpening: number;
  methods: { method: PayMethod; amount: number; n: number }[]; products: { name: string; category: string; qty: number; amount: number }[];
  hours: Record<string, number>; days: Record<string, number>; losses?: PosLoss[]; openCount: number; openDue: number;
  orders: { id: string; tableName: string; total: number; discount: number; closedAt: number; closedBy: string; methods: PayMethod[]; items: string }[];
}

/** WhatsApp bildirimi (worker/src/notify.js) */
export interface Recipient { phone: string; name: string; /** yeni Google yorumları */ reviews: boolean; /** cihaz özeti ve uyarıları */ devices: boolean }
export interface NotifyRow { id: number; ts: number; kind: "reviews" | "devices" | "test"; phone: string; name: string; title: string; /** Meta kabul etti */ ok: boolean; /** Meta'nın hata kodu */ code: number; template: boolean; tries: number }
export interface NotifyState { configured: boolean; /** Meta'nın onayladığı mesaj metni sunucuya girildi mi */ template: boolean; sender: { code: number; number: string } | null; recipients: Recipient[]; items: NotifyRow[] }

/** Cihaz raporu (electron/device.cjs ve lib/deviceInfo.ts → worker/src/devices.js). Bellek ve disk MB cinsindendir; okunamayan değer null. */
export interface DeviceInfo {
  /** app: bilgisayardaki uygulama, web: telefon sürümü */ source: "app" | "web" | null; kind: "desktop" | "laptop" | "tablet" | "phone" | null; role: Role | "super";
  model: string | null; browser: string | null; arch: string | null; screen: string | null; /** cores: iş parçacığı */ realCores: number | null; upMin: number | null;
  /** tarayıcı belleği yuvarlayarak verir */ ramAbout: boolean; ramFree: number | null; /** son 1 saniye */ cpuNow: number | null;
  /** yüzde; none: pili yok */ battery: number | "none" | null; charging: boolean | null;
  localIp: string | null; mac: string | null; adapter: string | null; net: "wifi" | "ethernet" | "cellular" | null; /** Mbit/sn */ speed: number | null; /** ms */ latency: number | null;
}
export type DeviceErrorType = "crash" | "hang" | "part" | "ui";
export interface DeviceReport { id: string; errors: { id: string; type: DeviceErrorType; message: string; count: number; ago: number }[]; info?: Partial<DeviceInfo>; [k: string]: unknown }
export interface Device {
  id: string; name: string; os: string; bits: number | null; cpu: string; cores: number | null; ram: number | null; version: string; user_name: string;
  started_at: number; start_ms: number | null; disk_free: number | null; disk_total: number | null; ram_pct: number | null; cpu_pct: number | null; app_mb: number | null; pc_hours: number | null;
  first_seen: number; last_seen: number; /** internete çıktığı adres */ ip: string; /** 0.1.29 ve öncesi göndermez */ info: DeviceInfo | null; /** son 7 dakikada haber geldi */ live: boolean; problems: { key: string; urgent: boolean; text: string }[];
  errors: { id: string; ts: number; type: DeviceErrorType; message: string; count: number }[]; days: { day: string; reports: number; ram: number; cpu: number; app: number }[];
}

/** WhatsApp mesajları (worker/src/inbox.js) */
export interface InboxChat {
  id: number; /** Müşteri numarasını gizlediyse boş */ phone: string; name: string; ts: number; type: string; text: string; dir: "in" | "out"; /** Müşterinin son mesajı */ lastIn: number; unread: number; /** Son yanıt gönderilemedi */ failed: boolean;
}
export interface InboxMessage {
  id: string; /** Aynı saniyedeki mesajların sırası */ seq: number; /** Uygulamadan gönderilenin değişmeyen kimliği */ cid: string; chat: number; ts: number; dir: "in" | "out"; type: string; text: string; mime: string; /** Dosya adı; konumda "enlem,boylam" */ name: string; hasFile: boolean;
  /** Yanıtlanan mesaj */ reply: string; reaction: string; mark: "" | "edited" | "revoked"; status: "" | "pending" | "sent" | "delivered" | "read" | "played" | "failed"; code: number;
  /** Uygulamadan yazan kişi */ author: string; source: "app" | "phone";
}
export interface InboxState { rev: number; configured: boolean; chats: InboxChat[]; /** Hattın bağlantısının koptuğu an */ lostAt: number; windowMs: number; keepDays: number }

/** Yedekler (worker/src/backup.js) */
export type BackupPart = "kasa" | "kart" | "site";
export interface BackupItem { id: string; /** Verilerin alındığı an */ ts: number; /** Listeye girdiği an; dosyadan yüklenende farklıdır */ added: number; kind: "auto" | "manual" | "safety" | "upload"; by: string; orders: number; products: number; cards: number; users: number; size: number }
/** Yedekte olup bugün olmayan, "eksikleri getir"in ekleyeceği, değişmiş ve yedekten sonra eklenmiş kayıt sayısı */
export interface BackupDiff { missing: number; fill: number; changed: number; extra: number }
export interface BackupJob { type: "backup" | "compare" | "restore"; id: string; from?: string; parts?: BackupPart[]; running: boolean; error: string; stage: string; ts: number; tables: Record<string, BackupDiff> }
export interface BackupState { items: BackupItem[]; hour: number; /** 36 saattir yeni yedek yok */ late: boolean; job: BackupJob | null }

/** Facebook Sayfası (worker/src/facebook.js) */
export interface FacebookPage {
  name: string; link: string; address: string; about: string; phone: string; email: string; website: string; impressum: string;
  /** "mon_1_open": "10:00"; kapalı günün anahtarı yoktur */ hours: Record<string, string>;
}
export interface FacebookState { configured: boolean; link: string; page: FacebookPage | null }
export interface FacebookSaved { /** geri okunamadıysa null */ page: FacebookPage | null; saved: (keyof FacebookPage)[]; /** kabul edildi, henüz eski görünüyor */ waiting: (keyof FacebookPage)[]; /** alan → Meta'nın hata kodu */ failed: Record<string, number> }

/** Facebook Sayfasına gelen mesajlar (worker/src/facebook-chats.js) */
export interface FacebookFile { id: string; name: string; type: "image" | "video" | "file"; /** Meta'nın süreli adresi; verilmediyse boş */ url: string }
export interface FacebookMessage { id: string; ts: number; dir: "in" | "out"; text: string; files: FacebookFile[] }
export interface FacebookChat { id: string; /** Kişinin bu Sayfaya özel kimliği */ to: string; name: string; ts: number; /** Kişinin son mesajı */ lastIn: number; unread: number; /** Eskiden yeniye, en çok 20 */ messages: FacebookMessage[] }
export interface FacebookChats { configured: boolean; /** Meta onayı yok: müşterilerin mesajları eksik olabilir */ limited: boolean; windowMs: number; /** Meta'nın gelen kutusu */ inbox: string; chats: FacebookChat[]; /** Daha eski sohbet varsa dolu */ next: string }
