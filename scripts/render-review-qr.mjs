// Coffee The Muse — Google yorum QR kodunu statik SVG olarak üretir.
// Kullanım: node scripts/render-review-qr.mjs
// Kaynak: data/site.json → googleReviewUrl. Çıktı: assets/img/google-review-qr.svg
// Sitenin kendi QR kütüphanesi (assets/js/vendor/qrcode.min.js) kullanılır; harici servis yoktur.
// Çıktı repoya commit'lenir; site çalışırken bu betiğe ihtiyaç duyulmaz.
import { readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const site = JSON.parse(await readFile(new URL("data/site.json", root), "utf8"));
const text = String(site.googleReviewUrl || "").trim();
if (!text) {
  console.error("data/site.json içinde googleReviewUrl boş.");
  process.exit(1);
}

// Kütüphane tarayıcı için yazılmış; çizim yapmadan modül matrisini almak için
// en küçük DOM taklidi yeterli (SVG modu seçilir, çizim sonucu kullanılmaz).
const fakeNode = () => ({
  setAttribute() {},
  setAttributeNS() {},
  appendChild() {},
  hasChildNodes: () => false
});
const sandbox = {
  document: { documentElement: { tagName: "svg" }, createElementNS: fakeNode },
  navigator: { userAgent: "node" }
};
vm.createContext(sandbox);
vm.runInContext(await readFile(new URL("assets/js/vendor/qrcode.min.js", root), "utf8"), sandbox);

const qr = new sandbox.QRCode(fakeNode(), {
  text,
  correctLevel: sandbox.QRCode.CorrectLevel.M
});
const modules = qr._oQRCode.modules;
const count = modules.length;
const quiet = 4;
const size = count + quiet * 2;

// Koyu modülleri satır satır birleştirerek tek bir path üret.
let path = "";
for (let row = 0; row < count; row += 1) {
  let col = 0;
  while (col < count) {
    if (!modules[row][col]) {
      col += 1;
      continue;
    }
    const start = col;
    while (col < count && modules[row][col]) col += 1;
    path += `M${start + quiet} ${row + quiet}h${col - start}v1h-${col - start}z`;
  }
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-labelledby="t">
  <title id="t">Coffee The Muse Google yorum sayfası QR kodu</title>
  <rect width="${size}" height="${size}" fill="#FFFFFF"/>
  <path fill="#1E1410" d="${path}"/>
</svg>
`;

const out = new URL("assets/img/google-review-qr.svg", root);
await writeFile(out, svg, "utf8");
console.log(`QR yazıldı: assets/img/google-review-qr.svg (${count}×${count} modül)\n→ ${text}`);
