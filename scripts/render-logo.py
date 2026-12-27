"""Ana logodan (assets/brand/logo.*) sitenin, telefon sürümünün ve masaüstü uygulamasının bütün logo ve ikonlarını üretir.

    npm run update-logo        (bu betiği çalıştırır; Python ve Pillow gerekir)

Ana logo SVG, PNG, WebP ya da JPG olabilir. Zemini saydam değilse köşelerdeki düz renk silinir. Simge (fincan), logonun
üst bölümünden kendiliğinden ayrılır; istenen gibi ayrılmazsa simge assets/brand/logo-mark.png (ya da .svg) olarak verilir.
"""
import base64
import colorsys
import io
import re
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "assets/brand"
ADMIN = ROOT / "admin"
PHONE = ADMIN / "phone/yonetim"
KINDS = (".svg", ".png", ".webp", ".jpg", ".jpeg")
ESPRESSO, CREAM = (0x1E, 0x14, 0x10), (0xF3, 0xEB, 0xDD)
OG_BOX = (66, 44, 334, 314)  # paylaşım görselinde logonun yeri


def stop(text):
    sys.exit(f"HATA: {text}")


# ---------- Ana logoyu okuma ----------
def find(name):
    files = [p for p in sorted(BRAND.glob(f"{name}.*")) if p.suffix.lower() in KINDS]
    if len(files) > 1:
        stop(f"assets/brand içinde birden fazla {name} dosyası var: {', '.join(p.name for p in files)}. Yalnızca birini bırakın.")
    return files[0] if files else None


def draw_svg(path):
    """Pillow SVG okuyamaz: bilgisayardaki Edge ya da Chrome saydam zeminde çizer."""
    browsers = [Path(p) for p in (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                                  r"C:\Program Files\Google\Chrome\Application\chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome")]
    browser = next((b for b in browsers if b.exists()), None)
    if not browser:
        stop("SVG logoyu çizmek için Edge ya da Chrome bulunamadı. Logoyu PNG olarak kaydedip yeniden deneyin.")
    head = re.search(r"<svg\b[^>]*>", path.read_text(encoding="utf-8"), re.S)
    if not head:
        stop(f"{path.name} bir SVG dosyası değil.")
    box = re.search(r'viewBox\s*=\s*["\']([^"\']+)', head[0])
    size = [float(v) for v in re.split(r"[\s,]+", box[1].strip())[2:4]] if box else [float(m[1]) for m in (re.search(rf'\b{k}\s*=\s*["\']([\d.]+)', head[0]) for k in ("width", "height")) if m]
    if len(size) != 2 or min(size) <= 0:
        stop(f"{path.name} dosyasında boyut bilgisi (viewBox) yok.")
    k = 1600 / max(size)
    w, h = (max(1, round(v * k)) for v in size)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        page, shot = Path(tmp) / "logo.html", Path(tmp) / "logo.png"
        page.write_text(f'<body style="margin:0"><img src="{path.as_uri()}" style="display:block;width:{w}px;height:{h}px">', encoding="utf-8")
        subprocess.run([str(browser), "--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=1",
                        "--default-background-color=00000000", f"--user-data-dir={tmp}/profil", f"--window-size={w},{h}", f"--screenshot={shot}", page.as_uri()],
                       capture_output=True, timeout=60)
        if not shot.exists():
            stop("SVG logo çizilemedi. Logoyu PNG olarak kaydedip yeniden deneyin.")
        with Image.open(shot) as img:
            return img.convert("RGBA").crop((0, 0, w, h))


def read(path):
    try:
        img = draw_svg(path) if path.suffix.lower() == ".svg" else Image.open(path).convert("RGBA")
    except OSError:
        stop(f"{path.name} okunamadı. Dosya bozuk ya da resim değil.")
    if max(img.size) < 500:
        print(f"UYARI: {path.name} küçük ({img.width}x{img.height}). Büyük ikonlar bulanık çıkar; en az 1000 piksel önerilir.")
    clear = img.getchannel("A").histogram()
    img = img if sum(clear[:16]) > img.width * img.height * 0.02 else cut_out(img)
    img = trim(img)
    if not img:
        stop(f"{path.name} boş görünüyor.")
    return img


def cut_out(img):
    """Düz zemini saydamlaştırır; kenar pikselleri zeminle karışık olduğundan zeminin payı renklerinden çıkarılır."""
    src = img.convert("RGB")
    corners = [src.getpixel(p) for p in ((0, 0), (src.width - 1, 0), (0, src.height - 1), (src.width - 1, src.height - 1))]
    if any(max(c[i] for c in corners) - min(c[i] for c in corners) > 24 for i in range(3)):
        stop("Logonun zemini düz bir renk değil. Zemini saydam bir PNG ya da SVG kullanın.")
    ground = [sorted(c[i] for c in corners)[1] for i in range(3)]
    ground = (0, 0, 0) if max(ground) < 12 else tuple(ground)
    diff = [ImageChops.difference(band, Image.new("L", src.size, g)) for band, g in zip(src.split(), ground)]
    far = ImageChops.lighter(ImageChops.lighter(diff[0], diff[1]), diff[2])
    alpha = far.point(lambda v: max(0, min(255, round((v - 22) * 255 / 70))))
    # Metalin içindeki koyu çizgiler delik olmasın
    alpha = ImageChops.lighter(alpha, alpha.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)))
    a = alpha.tobytes()
    bands = [Image.frombytes("L", src.size, bytes(max(0, min(255, (c * 255 - g * (255 - k)) // k)) if k else 0 for c, k in zip(ch.tobytes(), a)))
             for ch, g in zip(src.split(), ground)]
    return Image.merge("RGBA", (*bands, alpha))


def trim(img):
    box = img.getchannel("A").point(lambda v: 255 * (v > 8)).getbbox()
    return img.crop(box) if box else None


def symbol(logo):
    """Simge üstte, yazı altta: üstten %35'i geçtikten sonraki ilk boş şeritten bölünür. Yatay logoda simge soldadır ve ilk
    boş sütundan bölünür. Boşluk yoksa logonun tamamı simgedir."""
    a, need, empty = logo.getchannel("A"), max(3, logo.height // 100), 0
    if logo.width > logo.height * 1.6:
        need = max(3, round(logo.height * 0.08))
        for x in range(round(logo.height * 0.4), round(logo.width * 0.6)):
            empty = empty + 1 if a.crop((x, 0, x + 1, a.height)).getextrema()[1] <= 8 else 0
            if empty >= need:
                return trim(logo.crop((0, 0, x, logo.height)))
        return logo
    for y in range(round(logo.height * 0.35), round(logo.height * 0.85)):
        empty = empty + 1 if a.crop((0, y, a.width, y + 1)).getextrema()[1] <= 8 else 0
        if empty >= need:
            return trim(logo.crop((0, 0, logo.width, y)))
    return logo


# ---------- Çizim ----------
def scaled(img, *, width=None, height=None):
    k = width / img.width if width else height / img.height
    return img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)


def tones(img):
    """Logonun açık ve koyu tonu: küçük ikonlar bu iki renkle düz boyanır."""
    small = scaled(img, height=160)
    px = sorted((p for p in (small.getpixel((x, y)) for y in range(small.height) for x in range(small.width)) if p[3] > 200),
                key=lambda p: 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]) or [(255, 255, 255, 255)]

    def tone(lo, hi):
        part = px[int(len(px) * lo):max(int(len(px) * hi), int(len(px) * lo) + 1)]
        h, s, v = colorsys.rgb_to_hsv(*(sum(p[i] for p in part) / len(part) / 255 for i in range(3)))
        return tuple(round(c * 255) for c in colorsys.hsv_to_rgb(h, min(1, s * 1.155), min(1, v * 1.04)))
    return tone(0.7, 0.95), tone(0.4, 0.7)


def bold(mark, grow):
    """Küçük ikonlarda parıltı ve ince çizgi kaybolur: iki tonlu düz boya ve her yandan `grow` piksel kalın çizgi."""
    pad = grow + 2
    alpha = Image.new("L", (mark.width + 2 * pad, mark.height + 2 * pad))
    alpha.paste(mark.getchannel("A"), (pad, pad))
    alpha = alpha.filter(ImageFilter.MaxFilter(2 * grow + 1))
    top, bottom = (Image.new("RGB", alpha.size, c) for c in TONES)
    out = Image.composite(bottom, top, Image.linear_gradient("L").resize(alpha.size))
    out.putalpha(alpha)
    return out


def balance(img):
    """Kulp gibi bir yana taşan parçalar simgeyi kaydırmasın: ağırlık merkezi ortaya yaklaştırılır."""
    a = img.getchannel("A").resize((img.width, 1), Image.BOX).tobytes()
    return (0.5 - sum(x * v for x, v in enumerate(a)) / max(1, sum(a)) / img.width) * 1.2


def icon(mark, size, *, fill, rounded):
    big = max(size * 4, 1024) if size < 512 else size * 2
    img = Image.new("RGBA", (big, big), (*GROUND, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, big - 1, big - 1), big * 0.22 if rounded else 0, fill=GROUND)
    m = scaled(mark, height=big * fill)
    if m.width > big * min(0.9, fill * 1.1):  # yatay logolar kenara dayanmasın
        m = scaled(mark, width=big * min(0.9, fill * 1.1))
    room = (big - m.width) / 2
    shift = max(-room * 0.6, min(room * 0.6, m.width * balance(mark)))
    img.alpha_composite(m, (round(room + shift), round((big - m.height) / 2)))
    img = img.resize((size, size), Image.LANCZOS)
    return img if rounded else img.convert("RGB")


# ---------- Dosya biçimleri ----------
def packed(img, kind, **options):
    f = io.BytesIO()
    img.save(f, kind, **options)
    return f.getvalue()


png = lambda img: packed(img, "PNG", optimize=True)
webp = lambda img, **options: packed(img, "WEBP", method=6, **options)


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


changed = []


def put(path, data):
    """Aynı çıktı yeniden yazılmaz: gereksiz commit ve önbellek yenilemesi olmaz."""
    path = ROOT / path
    old = path.read_bytes() if path.exists() else None
    if old == data or (old and path.suffix == ".svg" and old.replace(b"\r\n", b"\n") == data):  # Git, Windows'ta satır sonunu değiştirir
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    changed.append(path.relative_to(ROOT).as_posix())


def edit(path, change):
    old = (ROOT / path).read_bytes().decode("utf-8")
    new = change(old)
    if new != old:
        put(path, new.encode("utf-8"))


master = find("logo") or stop("Ana logo yok. Logoyu assets/brand/logo.svg, logo.png ya da logo.jpg olarak koyun.")
own = find("logo-mark")
logo = read(master)
mark = read(own) if own else symbol(logo)
kind = own.name if own else "logonun tamamı" if mark is logo else "logodan ayrıldı"
if mark.height != 634:  # kalınlıklar bu yüksekliğe göre
    mark = scaled(mark, height=634)
TONES = tones(mark)
light = ImageStat.Stat(mark.convert("L"), mark.getchannel("A").point(lambda v: 255 * (v > 200))).mean[0]
GROUND = ESPRESSO if light > 95 else CREAM
if light <= 95:
    print("UYARI: Logo koyu renkli. İkonlar açık zeminle üretildi, ama sitenin ve uygulamanın logo alanları koyu zeminlidir: açık renkli bir logo daha iyi görünür.")
tiny, small = bold(mark, 11), bold(mark, 5)


def app(n):
    drawing, fill = (tiny, 0.9) if n <= 32 else (small, 0.84) if n <= 64 else (mark, 0.78)
    return icon(drawing, n, fill=fill, rounded=True)


square = png(icon(mark, 180, fill=0.74, rounded=False))
maskable = png(icon(mark, 512, fill=0.6, rounded=False))  # Android kenarları kırpar
picture = base64.b64encode(png(icon(tiny, 192, fill=0.9, rounded=True))).decode()  # tarayıcı sekmesinde 16 piksel görünür
favicon = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><title>Coffee The Muse</title><image width="192" height="192" href="data:image/png;base64,{picture}"/></svg>\n'.encode()
badge = webp(scaled(mark, height=320), quality=90)

# Site
put("assets/img/logo.webp", webp(scaled(logo, width=560), quality=82, alpha_quality=85))
put("assets/img/logo-mark.webp", badge)
put("assets/favicon.svg", favicon)
for n in (32, 48, 96):
    put(f"assets/icons/favicon-{n}.png", png(app(n)))
put("favicon.ico", ico([app(n) for n in (16, 32, 48)]))
for folder in (ROOT / "assets/icons", PHONE):  # site ve telefon sürümü
    put(folder / "icon-192.png", png(app(192)))
    put(folder / "icon-512.png", png(app(512)))
    put(folder / "maskable-512.png", maskable)
    put(folder / "apple-touch-icon.png", square)

# WhatsApp ve sosyal medyada bağlantı paylaşılınca çıkan görsel
og = Image.open(BRAND / "paylasim-zemini.jpg").convert("RGBA")
w, h = OG_BOX[2] - OG_BOX[0], OG_BOX[3] - OG_BOX[1]
seal = scaled(logo, height=h) if logo.width / logo.height < w / h else scaled(logo, width=w)
og.alpha_composite(seal, (OG_BOX[0], OG_BOX[1] + (h - seal.height) // 2))
put("assets/img/og-image.jpg", packed(og.convert("RGB"), "JPEG", quality=88, optimize=True, progressive=True))

# Yönetim uygulaması
put("admin/public/logo.webp", webp(scaled(logo, width=1000), quality=88))  # A4 karekod kartına da basılır
put("admin/public/logo-mark.webp", webp(scaled(small, height=192), quality=92))  # başlık çubuğunda 26, yan menüde 48 piksel: ince çizgi orada kopar
put("admin/public/favicon.svg", favicon)
black = Image.new("RGBA", logo.size, (0, 0, 0, 255))
black.putalpha(logo.getchannel("A"))
put("admin/public/logo-print.webp", webp(scaled(black, width=640), lossless=True))  # fiş yazıcısı yalnızca siyah basar
put("admin/electron/icon.ico", ico([app(n) for n in (16, 20, 24, 32, 40, 48, 64, 128, 256)]))
for name, n in (("tray.png", 16), ("tray@2x.png", 32)):  # macOS menü çubuğu
    put(f"admin/electron/{name}", png(app(n)))
put("admin/build/icon.icns", packed(app(1024), "ICNS", append_images=[app(n) for n in (32, 64, 128, 256, 512)]))

# Sayfalardaki en-boy bilgisi: logonun oranı değiştiyse yer kayması olmasın
RATIO = {"logo": logo.width / logo.height, "logo-mark": mark.width / mark.height}


def sizes(text):
    def fix(tag):
        name = re.search(r"/(logo(?:-mark)?)\.webp", tag[0])
        w, h = (re.search(rf'\b{k}="(\d+)"', tag[0]) for k in ("width", "height"))
        if not name or not w or not h or abs(int(w[1]) / int(h[1]) / RATIO[name[1]] - 1) < 0.04:
            return tag[0]
        wide = name[1] == "logo"
        nw, nh = (int(w[1]), round(int(w[1]) / RATIO["logo"])) if wide else (round(int(h[1]) * RATIO["logo-mark"]), int(h[1]))
        return re.sub(r'\bheight="\d+"', f'height="{nh}"', re.sub(r'\bwidth="\d+"', f'width="{nw}"', tag[0]))
    return re.sub(r"<img\b[^>]*>", fix, text)


for path in [*ROOT.glob("*.html"), ROOT / "tools/qr.html", ROOT / "yorum/index.html", ROOT / "assets/js/content.js", ROOT / "assets/js/qr.js"]:
    edit(path, sizes)

# Siteyi daha önce açan telefonlar görselleri önbellekten gösterir: sürüm artınca yenisini alırlar
if any(not p.startswith("admin/") for p in changed):
    edit("sw.js", lambda t: re.sub(r'(const VERSION = "muse-v)(\d+)(")', lambda m: f"{m[1]}{int(m[2]) + 1}{m[3]}", t, count=1))

print(f"Ana logo: {master.relative_to(ROOT).as_posix()} · simge: {kind}")
print(f"{len(changed)} dosya güncellendi:" if changed else "Bütün logo dosyaları zaten güncel.")
for p in changed:
    print("  " + p)
