// Backend'e erişimin TEK noktası. Adres veya kimlik doğrulama değişirse yalnızca burası güncellenir.
import { pin } from "../lib/pin";
import type { BackupItem, BackupPart, BackupState, Device, DeviceReport, FacebookPage, FacebookChats, FacebookSaved, FacebookState, NotifyState, Recipient, TillEvent, TillEventFilter, GMenu, GoogleMenuState, TableCall, GReview, AuditRow, ContentRecord, Person, Role, TrashRow, User } from "./types";

/** Telefon sürümünde boştur: sunucu, sayfanın açıldığı adrestir. */
export const API_URL = (import.meta.env.VITE_API_URL as string || location.origin).replace(/\/$/, "");
/** Aynı uygulamanın telefon tarayıcısında açılan adresi */
export const PHONE_URL = `${API_URL}/yonetim/`;
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string || "").replace(/\/?$/, "/");

/** İşlem Geçmişi'nde görünen bilgisayar adı */
const DEVICE: string = (window as any).muse?.device || (navigator.userAgent.match(/iPhone|iPad|Android/)?.[0].replace("Android", "Android telefon") ?? "Tarayıcı");

const TOKEN_KEY = "muse-admin-token";
const CACHE_KEY = "muse-admin-cache:";
const QUEUE_KEY = "muse-admin-queue";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY),
  set: (token: string, remember: boolean) => {
    tokenStore.clear();
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  },
  clear: () => { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); }
};

export class ApiError extends Error {
  constructor(public code: string, public status: number, /** hatayla gelen ek bilgi */ public info: any = {}) { super(code); }
}

export const ERRORS: Record<string, string> = {
  invalid_credentials: "E-posta veya şifre hatalı.",
  locked: "Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.",
  unauthorized: "Oturumunuz sona erdi. Lütfen tekrar giriş yapın.",
  forbidden: "Bu işlem için yetkiniz yok.",
  weak_password: "Şifre en az 10 karakter olmalı.",
  invalid_token: "Bu kod geçersiz ya da kullanılmış. Yöneticiden yeni kod isteyin.",
  invalid_user: "Geçerli bir e-posta yazın. E-postası olmayan kişi için ad ve PIN gerekir.",
  email_required: "Bu kişinin e-postası yok, yalnızca PIN ile çalışabilir.",
  invalid_pin: "PIN 4 rakam olmalı.",
  pin_expired: "PIN'in süresi doldu. PIN'i yeniden girip işlemi tekrarlayın.",
  email_taken: "Bu e-posta zaten kayıtlı.",
  super_protected: "Bu hesabı yalnızca kendisi değiştirebilir.",
  super_fixed: "Süper yöneticinin yetkisi düşürülemez ve hesabı kapatılamaz.",
  super_only: "Bunu yalnızca süper yönetici yapabilir.",
  last_admin: "Son yönetici devre dışı bırakılamaz.",
  backup_not_configured: "Yedek deposu henüz kurulmadı.",
  backup_busy: "Şu an başka bir yedek işi sürüyor. Bitince yeniden deneyin.",
  backup_too_big: "Kayıtlar gecelik okuma sınırını aştı, yedek alınamıyor.",
  invalid_backup: "Bu dosya bir The Muse yedeği değil ya da bozulmuş.",
  compare_first: "Karşılaştırmanın süresi doldu. Yeniden karşılaştırın.",
  restore_too_big: "Bu kadar çok kayıt ücretsiz sunucu planında bir günde geri yazılamaz. Önce sunucu planı yükseltilmeli; yazılımcınıza haber verin.",
  storage_not_configured: "Dosya depolama henüz kurulmadı.",
  inbox_not_configured: "Kafenin WhatsApp hattı henüz bağlanmadı.",
  window_closed: "Müşterinin son mesajının üzerinden 24 saat geçti; WhatsApp buradan yazmaya izin vermiyor.",
  invalid_message: "Mesaj boş olamaz ve 4096 karakteri geçemez.",
  chat_missing: "Bu sohbet silinmiş.",
  media_missing: "Dosya alınamadı; silinmiş olabilir. Telefondaki WhatsApp'tan bakın.",
  whatsapp_not_configured: "WhatsApp bildirimi henüz kurulmadı.",
  whatsapp_failed: "WhatsApp mesajı gönderilemedi. Ayarları kontrol edin.",
  whatsapp_no_recipient: "Bu mesajı isteyen bir numara yok. Önce Site ve Bildirimler'de numara ekleyin.",
  invalid_phone: "Numara tanınmadı. 05… ile başlayan cep numarasını yazın.",
  recipient_exists: "Bu numara zaten listede.",
  recipient_limit: "En çok 5 numara eklenebilir.",
  no_device_report: "Son 24 saatte hiçbir bilgisayardan haber gelmedi.",
  admin_not_configured: "Sunucu henüz kurulmadı.",
  google_not_configured: "Google hesabı henüz bağlanmadı. Yöneticiye söyleyin.",
  google_auth_failed: "Google bağlantısı yenilenemedi. Yöneticiye söyleyin.",
  google_forbidden: "Google bu işlem için izin vermedi (Business Profile erişimi onaylanmamış olabilir).",
  google_not_found: "Bu yorum Google'da bulunamadı; silinmiş olabilir. Listeyi yenileyin.",
  invalid_comment: "Cevap boş olamaz ve 4000 karakteri geçemez.",
  google_error: "Google şu an yanıt vermedi. Biraz sonra tekrar deneyin.",
  google_rejected: "Google gönderilen bilgiyi kabul etmedi. Yazılanları kontrol edin.",
  google_menu_changed: "Google'daki menü siz açtıktan sonra değişmiş.",
  invalid_menu: "Menüde eksik ya da çok uzun bir bilgi var. Ad ve fiyatları kontrol edin.",
  menu_not_published: "Önce Site Menüsü sayfasından menüyü yayınlayın.",
  empty_menu: "Gönderilecek ürün yok.",
  facebook_not_configured: "Facebook bağlantısı henüz kurulmadı.",
  invalid_page_message: "Mesaj boş olamaz ve 2000 karakteri geçemez.",
  pos_unavailable: "Kasadaki fiyatlar okunamadı. Biraz sonra yeniden deneyin.",
  pos_not_configured: "Kasa sunucuda henüz kurulmadı.",
  order_closed: "Bu adisyon başka bir cihazda kapatılmış.",
  reason_required: "Neden seçilmedi.",
  ticket_changed: "Bu sipariş başka bir ekranda değişmiş. Güncel hâline bakıp yeniden deneyin.",
  count_empty: "En az bir tutar yazın.",
  order_changed: "Adisyon başka bir cihazda değişmiş. Güncel hâline bakıp yeniden deneyin.",
  product_missing: "Ürün kasadan silinmiş.",
  product_unavailable: "Sepetteki bir ürün tükendi olarak işaretlenmiş. Ürünü çıkarıp yeniden deneyin.",
  price_changed: "Fiyat değişmiş. Masalar'a dönüp satışı yeniden girin.",
  paid_exceeds_total: "Alınan ödeme yeni toplamı aşıyor. Önce kalanı kapatın ya da daha az değiştirin.",
  amount_exceeds_due: "Tutar kalandan fazla. Başka bir cihazda ödeme alınmış olabilir.",
  table_busy: "Bu masada açık adisyon var.",
  table_missing: "Masa bulunamadı.",
  invalid_image: "Fotoğraf okunamadı. Başka bir dosya deneyin.",
  card_not_found: "Kart bulunamadı. Numarayı kontrol edin; müşteri kartını internete bağlıyken bir kez açmış olmalı.",
  card_ambiguous: "Bu numara birden fazla karta uyuyor. QR kodu okutun ya da yedek kodu yazın.",
  card_unavailable: "Karta şu an ulaşılamıyor. Biraz sonra tekrar deneyin.",
  card_missing: "Önce müşterinin kartını ekleyin.",
  reward_not_ready: "Kartta ikram için yeterli damga yok; ikram başka yerde kullanılmış olabilir.",
  reward_line_missing: "İkram için adisyonda bir kahve olmalı.",
  merge_two_cards: "İki adisyonda da Muse Kart var. Birinden kartı kaldırıp yeniden birleştirin."
};
export const errorText = (e: unknown) =>
  e instanceof ApiError ? ERRORS[e.code] || `İşlem başarısız (${e.code}).` : "Bağlantı kurulamadı.";

/** blob: yanıt JSON değil, dosyadır */
async function raw(method: string, path: string, body?: unknown, extra: RequestInit = {}, blob = false) {
  const token = tokenStore.get();
  const res = await fetch(API_URL + path, {
    method,
    ...extra,
    headers: {
      ...(body !== undefined && !(body instanceof Blob) ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(extra.headers || {})
    },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body)
  });
  let data: any = null;
  if (res.ok && blob) return res.blob();
  try { data = await res.json(); } catch { /* boş */ }
  if (!res.ok || data?.ok === false) {
    if (res.status === 401 && token) { tokenStore.clear(); window.dispatchEvent(new Event("muse-logout")); }
    throw new ApiError(data?.error || "error", res.status, data ?? {});
  }
  return data;
}

/** Yapanı kaydedilen işlemler: PIN'i giren kişi ve bilgisayarın adı da gider. */
async function acted<T>(path: string, body: object, keepPin = false): Promise<T> {
  try { return await raw("POST", path, { pin: pin.get()?.token, device: DEVICE, ...body }); }
  catch (e) { if (e instanceof ApiError && e.code === "pin_expired" && !keepPin) pin.set(null); throw e; }
}

/** GET: çevrimdışıyken veya ağ hatasında son başarılı yanıt gösterilir. */
export async function cachedGet<T>(path: string): Promise<{ data: T; stale: boolean }> {
  try {
    const data = await raw("GET", path);
    localStorage.setItem(CACHE_KEY + path, JSON.stringify(data));
    return { data, stale: false };
  } catch (e) {
    const hit = localStorage.getItem(CACHE_KEY + path);
    if (hit && !(e instanceof ApiError)) return { data: JSON.parse(hit), stale: true };
    throw e;
  }
}

/* Çevrimdışı yazma kuyruğu: yalnızca içerik kayıtları */
type Queued = { method: string; path: string; body: unknown };
const readQueue = (): Queued[] => JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
const writeQueue = (q: Queued[]) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
export const queueSize = () => readQueue().length;

export async function flushQueue() {
  const q = readQueue();
  const rest: Queued[] = [];
  for (const job of q) {
    try { await raw(job.method, job.path, job.body); }
    catch (e) { if (!(e instanceof ApiError)) rest.push(job); }
  }
  writeQueue(rest);
  return q.length - rest.length;
}
window.addEventListener("online", () => { flushQueue().then((n) => n && window.dispatchEvent(new Event("muse-flushed"))); });

async function write(method: string, path: string, body: unknown) {
  if (!navigator.onLine) { writeQueue([...readQueue(), { method, path, body }]); return { ok: true, queued: true }; }
  return raw(method, path, body);
}

export const api = {
  login: (email: string, password: string, remember: boolean) =>
    raw("POST", "/admin/login", { email, password, remember }) as Promise<{ token: string; user: User }>,
  me: () => raw("GET", "/admin/me") as Promise<{ user: User }>,
  setPassword: (token: string, password: string) => raw("POST", "/admin/set-password", { token, password }) as Promise<{ email?: string }>,

  getContent: async <T,>(key: string) =>
    (await cachedGet<{ content: ContentRecord<T> | null }>(`/admin/content/${key}`)),
  listContent: () => cachedGet<{ items: { key: string; status: string; updated_at: number; updated_by: string }[] }>("/admin/content"),
  saveDraft: (key: string, data: unknown) => write("PUT", `/admin/content/${key}`, { data }),
  publish: (key: string, data: unknown) => write("POST", `/admin/content/${key}/publish`, { data }),

  trashAdd: (collection: string, label: string, payload: unknown) => raw("POST", "/admin/trash", { collection, label, payload }),
  trashList: () => raw("GET", "/admin/trash") as Promise<{ items: TrashRow[] }>,
  trashRestore: (id: string) => raw("POST", "/admin/trash/restore", { id }) as Promise<{ collection: string; payload: unknown }>,

  users: () => raw("GET", "/admin/users") as Promise<{ users: Person[] }>,
  /** setupToken yalnızca e-postası olana verilir */
  invite: (person: { email: string; name: string; role: string; pin?: string }) => raw("POST", "/admin/users", person) as Promise<{ setupToken?: string }>,
  /** pin boş yazıysa PIN kaldırılır */
  updateUser: (id: string, patch: { role?: Role; active?: boolean; name?: string; email?: string; pin?: string }) => raw("PATCH", `/admin/users/${id}`, patch),
  /** Bütün cihazlardaki oturumunu kapatır */
  logoutUser: (id: string) => raw("POST", `/admin/users/${id}/logout`, {}),
  resetUser: (id: string) => raw("POST", `/admin/users/${id}/reset`, {}) as Promise<{ setupToken: string }>,
  audit: (q: { from?: string; to?: string; user?: string; limit?: string }) => {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    return raw("GET", `/admin/audit?${p}`) as Promise<{ items: AuditRow[] }>;
  },

  pins: () => raw("GET", "/admin/pins") as Promise<{ users: { id: string; name: string }[] }>,
  checkPin: (id: string, code: string) => raw("POST", "/admin/pin", { id, pin: code }) as Promise<{ user: { id: string; name: string }; token: string }>,

  notify: () => raw("GET", "/admin/notify") as Promise<NotifyState>,
  notifyRecipient: (action: "add" | "set" | "remove", person: { phone: string } & Partial<Recipient>) => raw("POST", "/admin/notify/recipients", { action, ...person }) as Promise<{ recipients: Recipient[] }>,
  /** phone verilmezse bütün numaralara gider */
  notifyTest: (phone?: string) => raw("POST", "/admin/notify/test", { phone }) as Promise<{ sent: number; failed: number }>,
  sendDevice: (report: DeviceReport) => raw("POST", "/admin/device", report),
  devices: () => raw("GET", "/admin/devices") as Promise<{ devices: Device[] }>,
  askDevices: () => raw("POST", "/admin/devices/ask", {}),
  forgetDevice: (id: string) => raw("POST", "/admin/devices/forget", { id }),
  sendDeviceSummary: () => raw("POST", "/admin/devices/send", {}) as Promise<{ sent: number; failed: number }>,
  backups: () => raw("GET", "/admin/backups") as Promise<BackupState>,
  takeBackup: () => raw("POST", "/admin/backups", {}),
  backupFile: (id: string) => raw("GET", `/admin/backups/file/${id}`, undefined, {}, true) as Promise<Blob>,
  uploadBackup: (file: File) => raw("POST", "/admin/backups/upload", file) as Promise<{ item: BackupItem }>,
  compareBackup: (id: string, parts: BackupPart[]) => raw("POST", "/admin/backups/compare", { id, parts }),
  restoreBackup: (id: string, parts: BackupPart[], exact: boolean) => raw("POST", "/admin/backups/restore", { id, parts, exact }),
  calls: () => raw("GET", "/admin/calls") as Promise<{ open: TableCall[]; /** cihaz durumu isteniyor (lib/deviceReport.ts) */ report?: boolean }>,
  closeCall: (id: string) => raw("POST", "/admin/calls/close", { id }),
  reviews: () => raw("GET", "/admin/google/reviews") as Promise<{ rating: number | null; count: number | null; reviews: GReview[] }>,
  reply: (id: string, comment: string) => raw("PUT", "/admin/google/reviews/reply", { id, comment }),
  deleteReply: (id: string) => raw("DELETE", "/admin/google/reviews/reply", { id }),
  googleMenu: () => raw("GET", "/admin/google/menu") as Promise<GoogleMenuState>,
  saveGoogleMenu: (menus: GMenu[], base: string, force = false) => raw("PUT", "/admin/google/menu", { menus, base, force }) as Promise<GoogleMenuState & { items: number; unsaved?: string[] | null }>,
  syncGoogleMenu: () => raw("POST", "/admin/google/menu/sync", {}) as Promise<{ sections: number; items: number }>,

  facebook: () => raw("GET", "/admin/facebook") as Promise<FacebookState>,
  /** Yalnızca değişen alanlar gönderilir */
  saveFacebook: (patch: Partial<FacebookPage>) => raw("PUT", "/admin/facebook", patch) as Promise<FacebookSaved>,
  /** Sayfaya gelen mesajlar; kuyruğa alınmaz */
  facebookChats: (after = "") => raw("GET", `/admin/facebook/chats${after ? `?after=${encodeURIComponent(after)}` : ""}`) as Promise<FacebookChats>,
  facebookChat: <T = any,>(op: "send" | "read" | "forget", body: object) => raw("POST", `/admin/facebook/chats/${op}`, body) as Promise<T>,

  /** Kasa işlemleri (worker/src/pos.js). Çevrimdışı kuyruğa ALINMAZ: ödeme sonradan sessizce yazılmasın. */
  pos: <T = any,>(op: string, body: object = {}) => acted<T>(`/admin/pos/${op}`, body, op === "log"),
  tillEvents: (filter: TillEventFilter) => api.pos<{ items: TillEvent[]; next: { ts: number; id: number } | null }>("events", filter),

  /** WhatsApp mesajları (worker/src/inbox.js); kuyruğa alınmaz */
  inbox: <T = any,>(op: string, body: object = {}) => acted<T>(`/admin/inbox/${op}`, body),
  inboxFile: (id: string) => raw("POST", "/admin/inbox/media", { id }, {}, true) as Promise<Blob>,

  posImage: (id: string) => `${API_URL}/pos-image/${id}`,

  /** Görsel yükleme: önce WebP'ye çevrilir ve küçültülür. */
  upload: async (file: Blob) => (await raw("POST", "/admin/upload", file, { headers: { "content-type": file.type } })) as { url: string }
};

/** Site, Worker üzerinde henüz içerik yoksa yayınlanmış data/*.json dosyalarından içe aktarılır. */
export async function fetchSiteJson<T>(name: string): Promise<T> {
  const res = await fetch(`${SITE_URL}data/${name}.json`);
  if (!res.ok) throw new ApiError("import_failed", res.status);
  return res.json();
}

/** Çöp kutusundan geri alma: kaydı koleksiyonun taslağına ekler (yayınlamak için ilgili ekrandan Yayınla). */
(api as any).restoreAndMerge = async (row: TrashRow): Promise<string> => {
  const key = row.collection === "menu-category" ? "menu" : row.collection;
  const cur = (await cachedGet<{ content: ContentRecord<any> | null }>(`/admin/content/${key}`)).data.content;
  const doc = structuredClone(cur?.draft ?? cur?.published ?? (key === "menu" ? { categories: [], items: [] } : { items: [] }));
  const list: { id?: string }[] = row.collection === "menu-category" ? doc.categories : doc.items;
  const item = row.payload as { id?: string };
  const at = list.findIndex((x) => x.id === item.id);
  if (at < 0) list.push(item); else list[at] = item; // silme yayınlanmadıysa kayıt hâlâ listededir
  // Önce yazılır, sonra çöpten çıkarılır: yarıda kalırsa kayıt kaybolmaz
  await raw("PUT", `/admin/content/${key}`, { data: doc });
  await raw("POST", "/admin/trash/restore", { id: row.id });
  return `Taslağa geri alındı. Sitede görünmesi için ilgili sayfada Yayınla'ya basın.`;
};

/** Site içi yolları ("assets/…") önizleme için tam adrese çevirir. */
export const mediaSrc = (value?: string) => (!value ? undefined : /^(https?:|blob:|data:)/.test(value) ? value : SITE_URL + value);
