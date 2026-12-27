export const TIME_ZONE = "Europe/Kyiv";

const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });

export const localDay = (d: Date | string) => dayFormat.format(new Date(d));

export const bankFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: TIME_ZONE });

const timeFormat = bankFormat({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const localTime = (d: Date | string) => timeFormat.format(new Date(d));

export function knownTime(d: Date | string): string {
  const time = localTime(d);
  return time === "00:00" && new Date(d).getTime() % 60000 === 0 ? "" : time;
}

export function deviceStamp(d: Date): string {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const deviceNow = () => deviceStamp(new Date());

export function parseLocal(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map((x) => Number(x ?? 0));
  const naive = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (naive.getUTCMonth() !== month - 1 || naive.getUTCDate() !== day || minute > 59 || second > 59) return null;
  return zonedTimeToUtc({ year, month, day, hour, minute, second }, TIME_ZONE);
}

const formats = new Map<string, Intl.DateTimeFormat>();

function offsetAt(instant: Date, timeZone: string): number {
  let fmt = formats.get(timeZone);
  if (!fmt) formats.set(timeZone, (fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })));
  const p = Object.fromEntries(fmt.formatToParts(instant).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  return asUtc - instant.getTime();
}

export function zonedTimeToUtc(
  parts: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number },
  timeZone: string,
): Date {
  const naive = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
  let instant = new Date(naive - offsetAt(new Date(naive), timeZone));
  instant = new Date(naive - offsetAt(instant, timeZone));
  return instant;
}
