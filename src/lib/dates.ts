export const DATE_FORMATS = ["YYYY.MM.DD", "YYYY-MM-DD", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "D MMM YYYY"] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

export const DEFAULT_DATE_FORMAT: DateFormat = "YYYY.MM.DD";

export const isDateFormat = (v: unknown): v is DateFormat => DATE_FORMATS.includes(v as DateFormat);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(day: string, format: DateFormat): string {
  const [y, m, d] = day.slice(0, 10).split("-");
  const parts: Record<string, string> = { YYYY: y, MMM: MONTHS[+m - 1], MM: m, DD: d, D: String(+d) };
  return format.replace(/YYYY|MMM|MM|DD|D/g, (p) => parts[p]);
}
