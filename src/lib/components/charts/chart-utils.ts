import { currencyAlpha, fromMinor } from "#lib/currency.ts";

export const SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
] as const;

export const endLabelRoom = (text: string, least = 60) => Math.max(least, Math.ceil(text.length * 8.4 + 12));

export function labelStep(rows: { label: string }[], width: number): number {
  const longest = Math.max(0, ...rows.map((r) => r.label.length));
  const room = Math.min(90, Math.max(66, longest * 7.3 + 16));
  return Math.max(1, Math.ceil((rows.length * room) / Math.max(width, 1)));
}

export type Scale = { lo: number; hi: number; step: number; ticks: number[] };

export function niceScale(min: number, max: number, includeZero = true, count = 4): Scale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) min = max = 0;
  if (includeZero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  const span = Math.max(max - min, 1);
  const mag = 10 ** Math.floor(Math.log10(span / count));
  const fits = (s: number) => Math.ceil(max / s) - Math.floor(min / s) <= count + 1;
  const step = Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * mag).find(fits) ?? mag * 20));
  const lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi <= lo) hi = lo + step;
  const n = Math.round((hi - lo) / step);
  return { lo, hi, step, ticks: Array.from({ length: n + 1 }, (_, i) => lo + i * step) };
}

const compactNumber = (value: number) => {
  const v = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (v >= 1_000_000) return `${sign}${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (v >= 1_000) return `${sign}${Math.round(v / 1_000)}k`;
  return `${sign}${Math.round(v)}`;
};

export function shortNumber(minor: number, currency: number) {
  const value = fromMinor(minor, currency), v = Math.abs(value);
  const [unit, by] = v >= 1_000_000 ? ["M", 1_000_000] : v >= 1_000 ? ["k", 1_000] : ["", 1];
  return `${value < 0 ? "−" : ""}${Number((v / Number(by)).toFixed(2))}${unit}`;
}

export function compactMoney(minor: number, currency: number): string {
  const value = fromMinor(minor, currency);
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currencyAlpha(currency),
      currencyDisplay: "narrowSymbol",
      notation: "compact",
      maximumFractionDigits: Math.abs(value) >= 1_000 ? 1 : 0,
    })
      .format(value)
      .replace("-", "−");
  } catch {
    return `${compactNumber(value)} ${currencyAlpha(currency)}`;
  }
}

type Sliceable = { key: string; label: string; value: number };

export function topSlices<R extends Sliceable>(rows: R[], n: number): { top: R[]; rest: R[] } {
  const ranked = rows.filter((r) => r.key !== "__other").toSorted((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const keep = new Set(ranked.slice(0, n));
  return { top: rows.filter((r) => keep.has(r)), rest: rows.filter((r) => !keep.has(r)) };
}

export type Slice = { key: string; label: string; value: number; size: number; drill?: string };

export function pieSlices(rows: Sliceable[], n = 6): Slice[] {
  const { top, rest } = topSlices(rows.filter((r) => r.value !== 0), n);
  const slices: Slice[] = top.map((r) => ({ key: r.key, label: r.label, value: r.value, size: Math.abs(r.value), drill: r.key }));
  if (!rest.length) return slices;
  const lone = rest.length === 1 && rest[0].key !== "__other" ? rest[0] : null;
  const label = lone ? lone.label : rest.length > 1 ? `Other (${rest.length})` : rest[0].label;
  return [
    ...slices,
    {
      key: "__rest",
      label,
      value: rest.reduce((a, r) => a + r.value, 0),
      size: rest.reduce((a, r) => a + Math.abs(r.value), 0),
      drill: lone?.key,
    },
  ];
}

export function colPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0 || w <= 0) return "";
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

export function colPathDown(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0 || w <= 0) return "";
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y} V${y + h - rr} Q${x},${y + h} ${x + rr},${y + h} H${x + w - rr} Q${x + w},${y + h} ${x + w},${y + h - rr} V${y} Z`;
}

export function heat(hue: string, t: number): string {
  const pct = Math.round(12 + Math.max(0, Math.min(1, t)) * 88);
  return `color-mix(in oklab, ${hue} ${pct}%, var(--card))`;
}

export const inkOn = (t: number) => (t > 0.55 ? "#fff" : "var(--foreground)");
