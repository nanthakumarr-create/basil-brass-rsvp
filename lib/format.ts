const tz = "Asia/Kolkata";

/** Server-render "now" (pages are dynamic, rendered per request). */
export function serverNow() {
  return Date.now();
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}
export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
}
export function fmtDuration(ms: number) {
  const neg = ms < 0;
  const s = Math.abs(Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const out = h ? `${h}h ${m}m` : m ? `${m}m ${sec.toString().padStart(2, "0")}s` : `${sec}s`;
  return neg ? `-${out}` : out;
}
export function fmtMinutes(n: number) {
  return Number.isInteger(n) ? `${n} min` : `${n.toFixed(1)} min`;
}
