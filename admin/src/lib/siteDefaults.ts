// Sitedeki (index.html) mevcut içerik. Uygulamadan henüz yayın yapılmadıysa ekranlar boş değil bununla açılır.
import type { GalleryDoc, HeroDoc, SeoDoc, StoryDoc } from "../api/types";

export const HERO: HeroDoc = {
  eyebrow: "Muratlı’da kahve & tatlı · Özenle demlenmiş",
  line1: "Her fincanın",
  line2: "bir ilhamı var.",
  subtitle: "Çekirdekten fincana. Bir kahvenin hikâyesine eşlik edin.",
  video: "assets/coffee-hero.mp4",
  poster: "assets/img/hero-poster.webp",
  loadingText: "Kahve hikâyemiz demleniyor…"
};

const scene = (name: string) => `assets/img/1400/scene-${name}.webp`;
export const STORY: StoryDoc = { scenes: [
  { id: "bean", kicker: "Çekirdek", title: "Her şey bir *çekirdekle* başlar.", text: "Yüksek rakımdan gelen, sabırla toplanan çekirdekler; her şeyin başladığı o küçük, yoğun an.", media: scene("bean") },
  { id: "roast", kicker: "Kavurma", title: "Doğru ısı, *doğru zaman.*", text: "Dengeli bir gövde ve katmanlı aromalar için sıcaklığı, zamanı ve o küçük değişimleri milimetrik takip ediyoruz.", media: scene("roast") },
  { id: "brew", kicker: "Demleme", title: "Sabırla, *özenle* demlenir.", text: "Doğru öğütüm, doğru oran ve biraz sabır. Fincana düşen her damla, acele etmeden kendi hikâyesini anlatır.", media: scene("brew") },
  { id: "cup", kicker: "Fincan", title: "Latte art’tan *ilk yudumdan* önce.", text: "Sütün ipeksi dokusu fincanda bir imzaya dönüşür. İlk yudum ise tamamen size kalır.", media: scene("cup") },
  { id: "muse", kicker: "Muse", title: "Sizin ilham anınız.\n*Hoş geldiniz.*", text: "Sıcak bir köşe, iyi bir kahve ve aklınızda yeni bir fikir. Muratlı’da sizi bekliyoruz.", media: scene("muse"), ctaText: "Menüyü keşfedin", ctaLink: "#menu" }
] };

const photo = (n: number, caption: string, alt: string) => ({ id: `site-${n}`, src: `assets/img/800/gallery-${n}.webp`, alt, caption, visible: true });
export const GALLERY: GalleryDoc = { items: [
  photo(1, "Sabahın ilk demlemesi", "Barista pour-over kahve hazırlıyor"),
  photo(2, "Işığın peşinde", "Cafe tabelası ve sıcak ışıklar"),
  photo(3, "İlk yudum", "Elde sıcak kahve fincanı"),
  photo(4, "Daireler", "Farklı kahve türlerinin kuş bakışı sunumu"),
  photo(5, "Çekirdeğin hikâyesi", "Kahve çekirdekleri üzerinde latte art"),
  photo(6, "Bizden bir kare", "Coffee The Muse’da arkadaşlarla kahve molası")
] };

export const SEO: SeoDoc = {
  title: "Coffee The Muse Muratlı | Kahve & Tatlı",
  description: "Coffee The Muse, Muratlı'nın ilham veren kahve durağı. Özenle seçilmiş çekirdekler, el yapımı tatlılar ve sakin bir mola. Muratlı / Tekirdağ."
};
