// Cihaz bilgilerinin okunur hâli: Cihazlar sayfasındaki kartlar ve indirilen rapor aynı listeyi kullanır.
import type { Device } from "../api/types";
import { roleName, type WithRole } from "../components/nav";
import { clock, fmtDay } from "./pos";

export const KINDS = { desktop: "Masaüstü bilgisayar", laptop: "Dizüstü bilgisayar", tablet: "Tablet", phone: "Telefon" };
const NETS = { wifi: "Wi-Fi", ethernet: "Ethernet (kablo)", cellular: "Mobil veri" };
export const gb = (mb: number) => `${(mb / 1024).toLocaleString("tr-TR", { maximumFractionDigits: mb < 10240 ? 1 : 0 })} GB`;
const pct = (n: number | null | undefined) => (typeof n === "number" ? `%${n}` : null);
const span = (min: number) => { const h = Math.floor(min / 60); return h >= 48 ? `${Math.floor(h / 24)} gün ${h % 24} saat` : h ? `${h} saat ${min % 60} dakika` : `${min} dakika`; };
export const when = (ts: number) => `${fmtDay(ts)} ${clock(ts)}`;
/** İndirilen rapor sonradan da okunur: "bugün" yerine tarih yazar */
const fullDate = (ts: number) => new Date(ts).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

export const usedRam = (d: Device) => (d.ram && typeof d.info?.ramFree === "number" ? d.ram - d.info.ramFree : null);

/** Cihazı kullanan kişinin o andaki rolü; eski sürümler göndermez. */
export const userRole = (d: Device): WithRole => { const role = d.info?.role; return role === "super" ? { role: "admin", super: true } : { role }; };

/** null: cihaz bu bilgiyi vermedi; nedeni missing() söyler. */
export type Field = [label: string, value: string | null];
export type FieldGroup = "Donanım" | "Ağ" | "Sistem";
export function deviceFields(d: Device, date = when): Record<FieldGroup, Field[]> {
  const i = d.info, used = usedRam(d), join = (...x: (string | null | false | undefined)[]) => x.filter(Boolean).join(", ") || null;
  return {
    Donanım: [
      ["Tür", i?.kind ? KINDS[i.kind] : null], ["Model", i?.model ?? null],
      ["Toplam bellek", d.ram ? `${i?.ramAbout ? "yaklaşık " : ""}${gb(d.ram)}` : null], ["Kullanılan bellek", used === null ? null : join(gb(used), pct(Math.round((used / d.ram!) * 100)))], ["Boş bellek", used === null ? null : gb(i!.ramFree!)],
      ["İşlemci", d.cpu || null], ["Çekirdek", i?.realCores ? join(`${i.realCores} çekirdek`, d.cores !== i.realCores && `${d.cores} iş parçacığı`) : d.cores ? String(d.cores) : null], ["İşlemci kullanımı", pct(i?.cpuNow)],
      ["Toplam disk", d.disk_total ? gb(d.disk_total) : null], ["Boş disk", d.disk_free !== null ? gb(d.disk_free) : null],
      ["Pil", i?.battery === "none" ? "Pili yok" : join(pct(i?.battery), typeof i?.battery === "number" && i.charging !== null && (i.charging ? "şarjda" : "şarjda değil"))]
    ],
    Ağ: [
      ["Bağlantı", i?.net ? join(NETS[i.net], i.speed !== null && `${i.speed.toLocaleString("tr-TR")} Mbit/sn`) : null], ["Yerel IP", i?.localIp ?? null], ["Genel IP", d.ip || null],
      ["Cihazın ağdaki adı", i?.source === "web" ? null : d.name], ["Gecikme", typeof i?.latency === "number" ? `${i.latency} ms` : null], ["MAC adresi", i?.mac ?? null], ["Ağ kartı", i?.adapter ?? null]
    ],
    Sistem: [
      ["İşletim sistemi", d.os || null], ["Mimari", i?.arch ?? (d.bits ? `${d.bits} bit` : null)], ["Ekran", i?.screen ?? null],
      ["Uygulama", join(`sürüm ${d.version}`, i?.source === "web" && "telefon sürümü", d.app_mb !== null && `${d.app_mb} MB bellek`)], ...(i?.source === "web" ? [["Tarayıcı", i.browser] as Field] : []),
      ["Uygulama açılışı", join(date(d.started_at), d.start_ms !== null && `${(d.start_ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} saniyede`)],
      ["Cihaz açık kalma süresi", typeof i?.upMin === "number" ? span(i.upMin) : d.pc_hours !== null ? `${d.pc_hours} saat` : null],
      ["Kullanıcı", join(d.user_name, roleName(userRole(d)))], ["Son aktif", date(d.last_seen)], ["Cihaz kimliği", d.id]
    ]
  };
}
export const missing = (d: Device) => (!d.info ? "Eski sürüm göndermiyor" : d.info.source === "web" ? "Desteklenmiyor" : "Okunamadı");

/** Aramada bakılan her şey */
export const deviceText = (d: Device) => [d.name, ...Object.values(deviceFields(d)).flat().map(([, v]) => v), ...d.problems.map((p) => p.text)].join(" ");

/** Excel'de açılan rapor: her cihaz bir satır. Türkçe Excel sütunları noktalı virgülle ayırır, harfleri baştaki işaretten tanır. */
export function devicesCsv(devices: Device[]) {
  const cell = (v: string) => `"${v.replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`; // = ile başlayan metni Excel formül sanmasın
  const rows = devices.map((d) => [["Cihaz", d.name] as Field, ["Durum", d.live ? "Açık" : "Kapalı"] as Field, ...Object.values(deviceFields(d, fullDate)).flat().filter(([k]) => k !== "Tarayıcı"),
    ["Tarayıcı", d.info?.source === "web" ? d.info.browser : "Uygulama"] as Field, ["Uyarılar", d.problems.map((p) => p.text).join(" / ") || "Yok"] as Field, ["Kayıtlı hata", String(d.errors.length)] as Field, ["İlk görülme", fullDate(d.first_seen)] as Field]
    .map(([k, v]) => [k, v ?? missing(d)]));
  return "\uFEFF" + [rows[0]?.map(([k]) => k) ?? [], ...rows.map((r) => r.map(([, v]) => v))].map((r) => r.map(cell).join(";")).join("\r\n");
}
