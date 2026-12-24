/** Yüklemeden önce görseli WebP'ye çevirir ve en çok maxSide piksele küçültür. */
export async function toWebp(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file; // video vb. olduğu gibi
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("webp"))), "image/webp", quality));
}

/** Kasa fotoğrafı: hepsi aynı görünsün diye kare WebP. Zemini beyaz ürün görselleri kırpılmaz, beyaza oturtulur; diğerleri ortadan kırpılır. base64 döner. */
export async function toSquare(file: Blob, side = 400): Promise<string> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, side, side);
  g.drawImage(bmp, 0, 0, side, side); // yalnızca köşe renklerine bakmak için
  const white = [[2, 2], [side - 3, 2], [2, side - 3], [side - 3, side - 3]].filter(([x, y]) => g.getImageData(x, y, 1, 1).data.slice(0, 3).every((v) => v > 235)).length >= 3;
  const scale = (white ? Math.min : Math.max)((side * (white ? 0.94 : 1)) / bmp.width, (side * (white ? 0.94 : 1)) / bmp.height);
  g.fillRect(0, 0, side, side);
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, (side - bmp.width * scale) / 2, (side - bmp.height * scale) / 2, bmp.width * scale, bmp.height * scale);
  return canvas.toDataURL("image/webp", 0.82).split(",")[1];
}
