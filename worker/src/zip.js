/* =========================================================
   Coffee The Muse — ZIP dosyası yazar ve okur
   Yedekler R2'de zaten sıkıştırılmış (deflate-raw) durur; indirirken yeniden sıkıştırılmadan ZIP'e konur.
   Windows 7 dahil her bilgisayarda çift tıklayınca açılır. 4 GB'tan büyük dosya desteklenmez.
   ========================================================= */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k += 1) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const through = async (bytes, transform) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
export const deflate = (bytes) => through(bytes, new CompressionStream("deflate-raw"));
export const inflate = (bytes) => through(bytes, new DecompressionStream("deflate-raw"));

/** entries: [{ name, method: 0 | 8, crc, size, raw, open: () => ReadableStream | Uint8Array }] */
export function zip(entries, stamp) {
  const enc = new TextEncoder();
  const [y, mo, d, h, mi] = stamp; // yerel saat
  const time = (h << 11) | (mi << 5), date = ((y - 1980) << 9) | (mo << 5) | d;
  const parts = entries.map((e) => ({ ...e, bytes: enc.encode(e.name) }));
  let at = 0;
  const heads = parts.map((e) => {
    const local = new DataView(new ArrayBuffer(30)), central = new DataView(new ArrayBuffer(46));
    local.setUint32(0, 0x04034b50, true); central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true);
    for (const [v, o] of [[local, 4], [central, 6]]) {
      v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 4, e.method, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, e.crc, true); v.setUint32(o + 14, e.size, true); v.setUint32(o + 18, e.raw, true); v.setUint16(o + 22, e.bytes.length, true);
    }
    central.setUint32(42, at, true);
    at += 30 + e.bytes.length + e.size;
    return { local: new Uint8Array(local.buffer), central: new Uint8Array(central.buffer) };
  });
  const size = parts.reduce((n, e) => n + 46 + e.bytes.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, parts.length, true); end.setUint16(10, parts.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);

  return {
    length: at + size + 22,
    async write(writable) {
      const put = async (...chunks) => { const w = writable.getWriter(); for (const c of chunks) await w.write(c); w.releaseLock(); };
      for (const [i, e] of parts.entries()) {
        await put(heads[i].local, e.bytes);
        const body = await e.open();
        if (body instanceof Uint8Array) await put(body); else await body.pipeTo(writable, { preventClose: true });
      }
      await put(...parts.flatMap((e, i) => [heads[i].central, e.bytes]), new Uint8Array(end.buffer));
      await writable.close();
    }
  };
}

/** Dosyaları tek tek açar: [ad, içeriği okuyan işlev]. Bozuk dosyada "invalid_backup" hatası verir. */
export function unzip(buffer) {
  const bad = () => Object.assign(new Error("invalid_backup"), { code: "invalid_backup", status: 400 });
  try {
    const view = new DataView(buffer), dec = new TextDecoder();
    let end = buffer.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
    const files = [];
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
      if (view.getUint32(at, true) !== 0x02014b50) throw bad();
      const [method, crc, size, local] = [view.getUint16(at + 10, true), view.getUint32(at + 16, true), view.getUint32(at + 20, true), view.getUint32(at + 42, true)];
      const name = dec.decode(new Uint8Array(buffer, at + 46, view.getUint16(at + 28, true)));
      files.push([name, async () => {
        const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), data = new Uint8Array(buffer, start, size);
        let raw;
        try { raw = method === 8 ? await inflate(data) : data; } catch { throw bad(); }
        if (crc32(raw) !== crc) throw bad();
        return raw;
      }]);
      at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return files;
  } catch { throw bad(); }
}
