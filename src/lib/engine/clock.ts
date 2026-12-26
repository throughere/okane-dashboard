import { TIME_ZONE, zonedTimeToUtc } from "#lib/time.ts";

const parts = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function slowOffset(ms: number) {
  const t = Math.floor(ms / 1000) * 1000;
  const p: Record<string, string> = {};
  for (const x of parts.formatToParts(new Date(t))) p[x.type] = x.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
}

type Month = { start: number; before: number; at: number; after: number };
const months = new Map<number, Month>();

function month(y: number, m: number): Month {
  const k = y * 12 + m;
  let e = months.get(k);
  if (e) return e;
  const start = Date.UTC(y, m, 1), end = Date.UTC(y, m + 1, 1);
  const before = slowOffset(start), after = slowOffset(end);
  let at = end;
  if (before !== after) {
    let lo = start, hi = end;
    while (hi - lo > 1000) {
      const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
      if (slowOffset(mid) === before) lo = mid;
      else hi = mid;
    }
    at = hi;
  }
  e = { start, before, at, after };
  months.set(k, e);
  return e;
}

export function offset(ms: number) {
  const d = new Date(ms);
  const e = month(d.getUTCFullYear(), d.getUTCMonth());
  return ms < e.at ? e.before : e.after;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export type Local = { day: string; month: string; year: string; weekday: string };

export function local(ms: number): Local {
  const d = new Date(ms + offset(ms));
  const year = pad(d.getUTCFullYear(), 4);
  const month = `${year}-${pad(d.getUTCMonth() + 1)}`;
  return { day: `${month}-${pad(d.getUTCDate())}`, month, year, weekday: String(d.getUTCDay() || 7) };
}

export const localDay = (ms: number) => local(ms).day;

export function pgStamp(ms: number) {
  const off = offset(ms);
  const d = new Date(ms + off);
  const frac = d.getUTCMilliseconds() ? `.${pad(d.getUTCMilliseconds(), 3)}`.replace(/0+$/, "") : "";
  const a = Math.abs(off) / 60000;
  const tz = `${off < 0 ? "-" : "+"}${pad(Math.floor(a / 60))}${a % 60 ? `:${pad(a % 60)}` : ""}`;
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${frac}${tz}`;
}

export function minusMonths(ms: number, n: number) {
  const d = new Date(ms + offset(ms));
  const y = d.getUTCFullYear(), m = d.getUTCMonth() - n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const t = zonedTimeToUtc(
    {
      year: y, month: m + 1, day: Math.min(d.getUTCDate(), last),
      hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(),
    },
    TIME_ZONE,
  );
  return t.getTime() + d.getUTCMilliseconds();
}

export const ymd = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);
