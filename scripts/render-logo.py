"""Logodan (docs/logo/kaynak.jpg, siyah zeminde altın) sitenin ve yönetim uygulamasının bütün görsellerini üretir.

    python scripts/render-logo.py          (Pillow gerekir)

Elle çizilen tek dosya assets/favicon.svg'dir (fincanın çizgi hâli); uygulamaya buradan kopyalanır.
"""
import io
import shutil
import struct
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "assets/icons"
ADMIN = ROOT / "admin"
PHONE = ADMIN / "phone/yonetim"
ESPRESSO = (0x1E, 0x14, 0x10)
MARK_BOTTOM = 660  # kaynakta fincan bu satırın üstünde, yazı altında


def cut_out(src):
    """Siyah zemini saydamlaştırır; kenar pikselleri siyahla karışık olduğundan renkleri saydamlığa bölünür."""
    r, g, b = src.convert("RGB").split()
    light = ImageChops.lighter(ImageChops.lighter(r, g), b)
    alpha = light.point(lambda v: max(0, min(255, round((v - 22) * 255 / 70))))
    # Metalin içindeki koyu çizgiler delik olmasın
    alpha = ImageChops.lighter(alpha, alpha.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)))
    a = alpha.tobytes()
    bands = [Image.frombytes("L", src.size, bytes(min(255, c * 255 // k) if k else 0 for c, k in zip(ch.tobytes(), a))) for ch in (r, g, b)]
    return Image.merge("RGBA", (*bands, alpha))


def trim(img):
    return img.crop(img.getchannel("A").point(lambda v: 255 * (v > 8)).getbbox())


def scaled(img, *, width=None, height=None):
    k = width / img.width if width else height / img.height
    return img.resize((round(img.width * k), round(img.height * k)), Image.LANCZOS)


def bold(mark, grow):
    """Küçük ikonlarda metal parıltısı kaybolur: düz altın ve her yandan `grow` piksel kalın çizgi."""
    pad = grow + 2
    alpha = Image.new("L", (mark.width + 2 * pad, mark.height + 2 * pad))
    alpha.paste(mark.getchannel("A"), (pad, pad))
    alpha = alpha.filter(ImageFilter.MaxFilter(2 * grow + 1))
    top, bottom = Image.new("RGB", alpha.size, "#FFE08A"), Image.new("RGB", alpha.size, "#EFA935")
    out = Image.composite(bottom, top, Image.linear_gradient("L").resize(alpha.size))
    out.putalpha(alpha)
    return out


def icon(mark, size, *, fill, rounded):
    """Koyu zeminli kare ikon; altın hem açık hem koyu görev çubuğunda okunur."""
    big = max(size * 4, 1024) if size < 512 else size * 2
    img = Image.new("RGBA", (big, big), (*ESPRESSO, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, big - 1, big - 1), big * 0.22 if rounded else 0, fill=ESPRESSO)
    m = scaled(mark, height=big * fill)
    # Logoda fincanın gövdesi ortadadır, kulp sağa taşar; ikonda ikisinin arası ortalanır
    img.alpha_composite(m, (round((big - m.width) / 2 + m.width * 0.045), round((big - m.height) / 2)))
    img = img.resize((size, size), Image.LANCZOS)
    return img if rounded else img.convert("RGB")


def png(img):
    f = io.BytesIO()
    img.save(f, "PNG", optimize=True)
    return f.getvalue()


def ico(images):
    """Küçük boylar BMP (Windows 7 her yerde okur), 256 PNG."""
    entries, data, offset = b"", b"", 6 + 16 * len(images)
    for img in images:
        n = img.width
        if n >= 256:
            blob = png(img)
        else:
            rows = img.transpose(Image.FLIP_TOP_BOTTOM).tobytes("raw", "BGRA")
            mask = b"\0" * (((n + 31) // 32 * 4) * n)
            blob = struct.pack("<IiiHHIIiiII", 40, n, n * 2, 1, 32, 0, len(rows) + len(mask), 0, 0, 0, 0) + rows + mask
        entries += struct.pack("<BBBBHHII", n % 256, n % 256, 0, 0, 1, 32, len(blob), offset + len(data))
        data += blob
    return struct.pack("<HHH", 0, 1, len(images)) + entries + data


source = Image.open(ROOT / "docs/logo/kaynak.jpg")
cut = cut_out(source)
logo = trim(cut)
mark = trim(cut.crop((0, 0, cut.width, MARK_BOTTOM)))
tiny, small = bold(mark, 11), bold(mark, 5)

def app(n):
    drawing, fill = (tiny, 0.9) if n <= 32 else (small, 0.84) if n <= 64 else (mark, 0.78)
    return icon(drawing, n, fill=fill, rounded=True)


square = lambda n: icon(mark, n, fill=0.74, rounded=False)
maskable = icon(mark, 512, fill=0.6, rounded=False)  # Android kenarları kırpar

# Site
scaled(logo, width=560).save(ROOT / "assets/img/logo.webp", quality=82, alpha_quality=85, method=6)
scaled(mark, height=320).save(ROOT / "assets/img/logo-mark.webp", quality=90, method=6)
for n in (32, 48, 96):
    (ICONS / f"favicon-{n}.png").write_bytes(png(app(n)))
(ROOT / "favicon.ico").write_bytes(ico([app(n) for n in (16, 32, 48)]))
for folder in (ICONS, PHONE):
    (folder / "icon-192.png").write_bytes(png(app(192)))
    (folder / "icon-512.png").write_bytes(png(app(512)))
    (folder / "maskable-512.png").write_bytes(png(maskable))
    (folder / "apple-touch-icon.png").write_bytes(png(square(180)))

# Yönetim uygulaması
scaled(logo, width=1000).save(ADMIN / "public/logo.webp", quality=88, method=6)  # A4 karekod kartına da basılır
shutil.copyfile(ROOT / "assets/img/logo-mark.webp", ADMIN / "public/logo-mark.webp")
shutil.copyfile(ROOT / "assets/favicon.svg", ADMIN / "public/favicon.svg")
black = Image.new("RGBA", logo.size, (0, 0, 0, 255))
black.putalpha(logo.getchannel("A"))
scaled(black, width=640).save(ADMIN / "public/logo-print.webp", lossless=True, method=6)  # fiş yazıcısı yalnızca siyah basar
(ADMIN / "electron/icon.ico").write_bytes(ico([app(n) for n in (16, 20, 24, 32, 40, 48, 64, 128, 256)]))
for name, n in (("tray.png", 16), ("tray@2x.png", 32)):  # macOS menü çubuğu
    (ADMIN / "electron" / name).write_bytes(png(app(n)))
app(1024).save(ADMIN / "build/icon.icns", append_images=[app(n) for n in (32, 64, 128, 256, 512)])
