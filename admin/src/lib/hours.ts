import type { DayHours, SiteDoc } from "../api/types";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const minutes = (t?: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** O günün saatleri; özel günler haftalık saatlerin önüne geçer. Kapalıysa null. */
function hoursOn(site: SiteDoc, date: Date): DayHours | null {
  const special = site.specialDays?.find((d) => d.date === date.toLocaleDateString("en-CA"));
  if (special) return special.closed ? null : { open: special.open || "10:00", close: special.close || "18:00" };
  const day = site.hours?.[DAYS[date.getDay()]];
  return day && !day.closed ? day : null;
}

export function openState(site: SiteDoc, now = new Date()) {
  const today = hoursOn(site, now), before = hoursOn(site, new Date(now.getTime() - 86400000));
  const t = now.getHours() * 60 + now.getMinutes();
  const within = (h: DayHours | null, at: number) => { const o = minutes(h?.open), c = minutes(h?.close); return o !== null && c !== null && at >= o && at < (c <= o ? c + 1440 : c); };
  // Gece yarısını geçen saatlerde önceki günün mesaisi sürüyor olabilir
  return { open: within(today, t) || within(before, t + 1440), label: today ? `${today.open} – ${today.close === "24:00" ? "00:00" : today.close}` : "Bugün kapalı" };
}
