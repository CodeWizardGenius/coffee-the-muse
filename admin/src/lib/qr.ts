import { SITE_URL } from "../api/client";

/** public/qrcode.min.js: sitedeki assets/js/vendor/qrcode.min.js ile aynı dosya. Modül olarak çalışmadığı için index.html'den yüklenir. */
declare const QRCode: {
  new (el: HTMLElement, options: { text: string; width: number; height: number; correctLevel: number }): { _oQRCode: { getModuleCount(): number; isDark(row: number, col: number): boolean } };
  CorrectLevel: { L: number; M: number; Q: number; H: number };
};

/** Telefonların kodu bulabilmesi için çevresinde bırakılan boşluk (kare sayısı) */
const QUIET = 4;

export const menuUrl = () => `${SITE_URL}menu.html`;
/** Site 1-99 arası masa numarasını tanır (assets/js/masa.js); masa çağrıları da bu numarayla gelir. */
export const tableUrl = (n: number) => `${SITE_URL}masa.html?masa=${n}`;

/** Karekodun koyu kareleri: SVG yolu ve boşluk dahil kenar uzunluğu. */
export function qrCode(text: string, level: "L" | "Q" = "Q") {
  const { _oQRCode: code } = new QRCode(document.createElement("div"), { text, width: 1, height: 1, correctLevel: QRCode.CorrectLevel[level] });
  const n = code.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!code.isDark(y, x)) continue;
      const from = x;
      while (x + 1 < n && code.isDark(y, x + 1)) x++;
      path += `M${from + QUIET} ${y + QUIET}h${x + 1 - from}v1H${from + QUIET}z`;
    }
  }
  return { path, size: n + QUIET * 2 };
}

/** Kodu, başka tasarımlarda kullanılabilecek büyük bir PNG olarak kaydeder. */
export function saveQr(text: string, fileName: string) {
  const { path, size } = qrCode(text);
  const scale = Math.ceil(1200 / size); // tam kat: kareler bulanıklaşmaz
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * scale;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.scale(scale, scale); g.fillStyle = "#1E1410"; g.fill(new Path2D(path));
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png"); a.download = `${fileName}.png`; a.click();
}
