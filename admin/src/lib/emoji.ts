// Windows 7'de emoji yazı tipi yok: müşterilerin yazdığı emojiler ve uygulamanın ☕ simgesi boş kutu çıkar.
// Yalnızca orada Twemoji yüklenir (tailwind.config.js > MuseEmoji); yeni Windows'lar kendi emojilerini gösterir.
import twemoji from "../assets/twemoji.woff2"; // twemoji-colr-font 15.0.3; lisansı public/twemoji-LICENSE.txt

const OLD_WINDOWS = /Windows NT 6\.[01]\b/.test(navigator.userAgent);

if (OLD_WINDOWS) {
  const font = new FontFace("MuseEmoji", `url("${twemoji}") format("woff2")`);
  document.fonts.add(font);
  font.load().catch(() => { /* yüklenemezse eskisi gibi kutu görünür */ });
}

const EMOJI = /(?![©®™])[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\u200d\u20e3\ufe0f]/gu;
/** Windows 7 bildirimini sistem çizer, sayfanın yazı tipi orada geçmez: emojiler metinden çıkarılır. */
export const toastText = (text: string) => (OLD_WINDOWS && text ? text.replace(EMOJI, "").replace(/ {2,}/g, " ").trim() || "Emoji" : text);
