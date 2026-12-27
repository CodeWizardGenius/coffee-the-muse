// Meta'nın hata kodlarının karşılığı: https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const REASONS: Record<number, string> = {
  [-1]: "Sunucu Meta'ya bağlanamadı.",
  3: "Anahtarın mesaj gönderme izni yok.", 10: "Anahtarın mesaj gönderme izni yok.", 131005: "Anahtarın mesaj gönderme izni yok.",
  190: "Meta anahtarı geçersiz ya da süresi dolmuş. Yeni anahtar girilmeli.",
  33: "Gönderen numara Meta'da silinmiş.", 133010: "Gönderen numara Meta'da kayıtlı değil.", 131045: "Gönderen numara Meta'da kayıtlı değil.",
  131037: "Gönderen numaranın adı Meta'da onaylanmamış.",
  368: "Meta bu hesabı kısıtlamış.", 131031: "Meta bu hesabı kısıtlamış.", 131042: "Meta hesabında ödeme sorunu var.",
  4: "Kısa sürede çok fazla mesaj gönderildi.", 80007: "Kısa sürede çok fazla mesaj gönderildi.", 130429: "Kısa sürede çok fazla mesaj gönderildi.",
  131048: "Çok fazla mesaj engellendiği için Meta gönderimi sınırladı.", 131056: "Bu numaraya kısa sürede çok fazla mesaj gönderildi.",
  131021: "Gönderen ve alıcı aynı numara.", 131026: "Bu numarada WhatsApp yok ya da mesaj alamıyor.",
  131030: "Bu numara Meta'da kodla doğrulanmamış. Test numarası yalnızca doğrulanmış numaralara gönderir.",
  131047: "Bu telefon son 24 saatte gönderen numaraya yazmamış.", 131049: "Meta bu mesajı tanıtım sayıp göndermedi.", 131050: "Bu telefon tanıtım mesajlarını kapatmış.",
  132000: "Onaylı mesaj metni ile gönderilen bilgi uyuşmuyor.", 132001: "Mesaj metni Meta'da henüz onaylanmamış.", 132007: "Meta mesaj metnini kurallarına aykırı buldu.",
  132015: "Meta mesaj metnini durdurmuş.", 132016: "Meta mesaj metnini kapatmış. Yeni metin gerekiyor."
};
const TEMPORARY = [1, 2, 131000, 131016, 131057];
/** Yönetici ne yapacağını anlasın; tanınmayan kod araştırılabilsin diye yanında durur. */
export const failReason = (code: number) => REASONS[code] ?? (TEMPORARY.includes(code) || (code >= 500 && code < 600) ? `Meta'da geçici bir sorun var (${code}).` : code >= 200 && code < 300 ? REASONS[10] : `Meta kabul etmedi (hata ${code}).`);

const LABELS: Record<string, string> = { image: "Fotoğraf", video: "Video", audio: "Ses kaydı", document: "Belge", sticker: "Çıkartma", location: "Konum", contacts: "Kişi kartı", order: "Sipariş", revoked: "Mesaj silindi", media_placeholder: "Eski dosya", unsupported: "Yalnızca telefonda görünen mesaj" };
/** Sohbet listesi ve bildirimde tek satır */
export const messageLabel = (type: string, text: string) => [LABELS[type], text].filter(Boolean).join(": ") || "Mesaj";

/** "905XXXXXXXXX" → "05XX XXX XX XX" */
export const phoneText = (phone: string) => (/^90\d{10}$/.test(phone) ? `0${phone.slice(2, 5)} ${phone.slice(5, 8)} ${phone.slice(8, 10)} ${phone.slice(10)}` : `+${phone}`);
