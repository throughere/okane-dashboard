import { formatMoney, fromMinor } from "#lib/currency.ts";
import { formatNumber, localised } from "#lib/numbers.ts";

export const SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
] as const;

let pen: CanvasRenderingContext2D | null = null;

export function textWidth(text: string, size = 13, weight = 400): number {
  if (typeof document === "undefined") return text.length * size * 0.6;
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * size * 0.6;
  pen.font = `${weight} ${size}px "Inter Variable", sans-serif`;
  return pen.measureText(text.replace(/\d/g, "0")).width;
}

export const widest = (texts: string[], size = 13, weight = 400) => Math.max(0, ...texts.map((t) => textWidth(t, size, weight)));

export function shorten(text: string, room: number, size = 13): string {
  if (textWidth(text, size) <= room) return text;
  let n = text.length - 1;
  while (n > 1 && textWidth(`${text.slice(0, n)}…`, size) > room) n--;
  return `${text.slice(0, n).trimEnd()}…`;
}

export type AxisLabel = { i: number; x: number; text: string };

export function pickLabels(labels: string[], at: (i: number) => number, W: number, gap = 12): AxisLabel[] {
  const last = labels.length - 1;
  if (last < 0) return [];
  const spot = (i: number) => {
    const half = textWidth(labels[i]) / 2;
    return { i, half, text: labels[i], x: Math.max(half, Math.min(W - half, at(i))) };
  };
  const every = (step: number) => {
    const picks = [spot(last)];
    for (let i = last - step; i >= 0; i -= step) {
      const p = spot(i);
      if (picks[0].x - picks[0].half - p.x - p.half < gap) return null;
      picks.unshift(p);
    }
    return picks;
  };
  let step = Math.ceil(labels.length / MOST);
  while (step < last && !every(step)) step++;
  const whole = Array.from({ length: step + 1 }, (_, j) => step + j).find((s) => last % s === 0 && every(s));
  return every(whole ?? step) ?? [spot(last)];
}

const MOST = 14;
const TIME_KEY = /^\d{4}(-\d{2}){0,2}$/;

export function axisLabels(rows: { key?: string; label: string }[], at: (i: number) => number, W: number, slot: number): AxisLabel[] {
  if (rows.length && !rows.every((r) => r.key === undefined || TIME_KEY.test(r.key))) {
    const enough = Math.min(56, widest(rows.map((r) => r.label)));
    const step = rows.findIndex((_, i) => (i + 1) * slot - 12 >= enough) + 1 || rows.length;
    return rows.reduce<AxisLabel[]>((out, r, i) => {
      if (i % step) return out;
      const text = shorten(r.label, step * slot - 12);
      const half = textWidth(text) / 2;
      const x = Math.max(half, Math.min(W - half, at(i)));
      const before = out.at(-1);
      return before && x - half < before.x + textWidth(before.text) / 2 + 6 ? out : [...out, { i, x, text }];
    }, []);
  }
  const labels = rows.map((r) => r.label);
  const picked = pickLabels(labels, at, W);
  if (picked.length === rows.length || !rows[0]?.key) return picked;
  const plain = labels.map((l) => l.replace(/\d{4}|(?<=^[A-Z][a-z]{2} )\d\d$/, "").replace(/^\W+|\W+$/g, ""));
  const days = rows[0].key.length === 10;
  if (new Set(plain).size < rows.length || (days && (W >= 480 || rows[0].key.slice(0, 4) !== rows[rows.length - 1].key?.slice(0, 4)))) return picked;
  const bare = pickLabels(plain, at, W, 6);
  return days || bare.length === rows.length ? bare : picked;
}

export type Scale = { lo: number; hi: number; step: number; ticks: number[] };

export function niceScale(min: number, max: number, includeZero = true, count = 4): Scale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) min = max = 0;
  if (includeZero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (includeZero && min === max) return { lo: 0, hi: 1, step: 1, ticks: [0] };
  if (min === max) {
    const room = Math.max(1, Math.round(Math.abs(max) * 0.05));
    min -= room;
    max += room;
  }
  const span = Math.max(max - min, 1);
  const mag = 10 ** Math.floor(Math.log10(span / count));
  const size = (s: number) => (Math.ceil(max / s) - Math.floor(min / s)) * s;
  const fits = (s: number) => size(s) <= (count + 1) * s;
  const round = [1, 2, 2.5, 5, 10].map((m) => m * mag).find(fits) ?? mag * 20;
  const closer = [7.5, 4, 3, 1.5].map((m) => m * mag).filter((s) => fits(s) && size(s) < size(round));
  const best = size(round) > span * 1.35 && closer.length ? closer.reduce((a, s) => (size(s) < size(a) ? s : a)) : round;
  const step = Math.max(1, Math.ceil(best));
  const lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi <= lo) hi = lo + step;
  const n = Math.round((hi - lo) / step);
  return { lo, hi, step, ticks: Array.from({ length: n + 1 }, (_, i) => lo + i * step) };
}

export const tickCount = (plotH: number) => Math.max(2, Math.min(8, Math.round(plotH / 54)));

const UNITS = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "k"], [1, ""]] as const;

function compact(value: number, digits: (n: number, unit: string) => number): string {
  const v = Math.abs(value);
  let i = UNITS.findIndex(([by]) => v >= by);
  if (i === -1) i = UNITS.length - 1;
  const at = () => (v / UNITS[i][0]).toFixed(digits(v / UNITS[i][0], UNITS[i][1]));
  let n = at();
  if (Number(n) >= 1000 && i > 0) {
    i--;
    n = at();
  }
  return localised(`${value < 0 && Number(n) ? "−" : ""}${UNITS[i][1] || !Number(n) ? Number(n) : n}${UNITS[i][1]}`);
}

function withSymbol(text: string, currency: number): string {
  const money = formatMoney(0, currency, true).replace("0", text.replace("−", ""));
  return text.startsWith("−") ? `−${money}` : money;
}

export const compactCount = (n: number) => compact(n, (v, unit) => (unit && v < 100 ? 1 : 0));

export const compactMoney = (minor: number, currency: number, digits = 1) =>
  withSymbol(compact(fromMinor(minor, currency), (n, unit) => (unit ? (n < 100 ? digits : digits - 1) : n < 10 && n % 1 ? 2 : 0)), currency);

export function moneyText(currency: number, isCount = false, minus = false, plain = false) {
  const real = (v: number) => (minus && v ? -v : v);
  const full = (v: number) => (isCount ? formatNumber(v) : formatMoney(real(v), currency));
  const short = (v: number) => (isCount ? compactCount(v) : compactMoney(real(v), currency));
  const ink = (v: number) => (isCount || plain || !v ? undefined : real(v) > 0 ? "var(--viz-income)" : "var(--viz-expense)");
  return { full, short, figure: (v: number) => ({ value: full(v), short: short(v), ink: ink(v) }) };
}

export function axisText(ticks: number[], currency: number, isCount = false): string[] {
  const values = ticks.map((t) => (isCount ? t : fromMinor(t, currency)));
  const exact = (d: number) =>
    values.every((v) => {
      const n = Math.abs(v) / (UNITS.find(([by]) => Math.abs(v) >= by)?.[0] ?? 1);
      return Math.abs(Number(n.toFixed(d)) - n) < 1e-7;
    });
  const d = [0, 1, 2, 3].find(exact) ?? 3;
  const cents = values.some((v) => Math.abs(v) < 1000 && Math.abs(v - Math.round(v)) > 1e-7);
  return values.map((v) => (isCount ? compact(v, () => d) : withSymbol(compact(v, (_, unit) => (unit ? d : cents ? Math.max(d, 2) : 0)), currency)));
}

export const percent = (share: number) => {
  const n = Math.round(share * 100);
  return n === 0 && share > 0 ? "<1%" : n === 100 && share < 1 ? ">99%" : `${n}%`;
};

export const sliceColour = (slices: Slice[], s: Slice) => (s.key === "__rest" || !s.size ? "var(--viz-neutral)" : SERIES[slices.indexOf(s) % SERIES.length]);

export const seriesColour = (names: string[], i: number) => (names[i] === "Other" ? "var(--viz-neutral)" : (SERIES[i] ?? "var(--viz-neutral)"));

export function barWidth(slot: number, count: number, paired = false): number {
  const room = paired ? slot / 2 - Math.min(6, slot * 0.15) : slot * (slot < 6 ? 0.75 : 0.6);
  return Math.max(0.5, Math.min(room, Math.max(24, 72 - 8 * count, Math.min(48, slot * (paired ? 0.3 : 0.4)))));
}

export function valueLabels(texts: string[], slot: number): { texts: string[]; size: number } | null {
  const bare = texts.map((t) => t.replace(/[^\d.,kMBT−]/g, ""));
  for (const [list, size] of [[texts, 13], [texts, 12], [bare, 12]] as const) if (widest([...list], size) + 4 <= slot) return { texts: [...list], size };
  return null;
}

export function stackLines(names: string[], values: number[], total: number, figure: (v: number) => TipLine): TipLine[] {
  return [
    ...names.flatMap((n, i) => (values[i] ? [{ ...figure(values[i]), label: n, colour: seriesColour(names, i) }] : [])),
    { ...figure(total), label: "Total", total: true },
  ];
}

type Sliceable = { key: string; label: string; value: number };

export function topSlices<R extends Sliceable>(rows: R[], n: number, size = (r: Sliceable) => Math.abs(r.value)): { top: R[]; rest: R[] } {
  const ranked = rows.filter((r) => r.key !== "__other").toSorted((a, b) => size(b) - size(a));
  const keep = new Set(ranked.slice(0, n));
  return { top: rows.filter((r) => keep.has(r)), rest: rows.filter((r) => !keep.has(r)) };
}

export type Slice = { key: string; label: string; value: number; size: number; drill?: string };

export function pieSlices(rows: Sliceable[], n = 6, balance = false): Slice[] {
  const size = (r: Sliceable) => (balance ? Math.max(0, r.value) : Math.abs(r.value));
  const { top, rest } = topSlices(rows.filter((r) => r.value !== 0), n, size);
  const slices: Slice[] = top.map((r) => ({ key: r.key, label: r.label, value: r.value, size: size(r), drill: r.key }));
  if (balance) slices.sort((a, b) => Number(!a.size) - Number(!b.size));
  if (!rest.length) return slices;
  const lone = rest.length === 1 && rest[0].key !== "__other" ? rest[0] : null;
  const held = rest.reduce((a, r) => a + (r.key === "__other" ? Number(/\((\d+)\)$/.exec(r.label)?.[1] ?? 1) : 1), 0);
  const label = lone ? lone.label : rest.length > 1 ? `Other (${held})` : rest[0].label;
  return [
    ...slices,
    {
      key: "__rest",
      label,
      value: rest.reduce((a, r) => a + r.value, 0),
      size: rest.reduce((a, r) => a + size(r), 0),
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

const INK_EDGE: Record<string, number> = { "var(--viz-income)": 0.555, "var(--viz-expense)": 0.585 };

export const inkOn = (fill: string, hue = "") =>
  `oklch(from ${fill} clamp(0.12, (${INK_EDGE[hue] ?? 0.572} - l) * 1000, 1) 0 0)`;

export type Box = { x0: number; x1: number; y0: number; y1: number };

export type TipLine = { label?: string; value: string; short?: string; ink?: string; colour?: string; strong?: boolean; total?: boolean };

export type Tip = {
  title: string;
  note?: string;
  lines: TipLine[];
  mark: Box;
  near?: boolean;
  floor?: number;
  busy?: (x0: number, x1: number) => { y0: number; y1: number };
};

export const TIP_GAP = 8;

export function place(tip: Pick<Tip, "mark" | "near" | "busy" | "floor">, size: { w: number; h: number }, W: number, H: number, spill = 0) {
  const { mark, near, busy, floor = H } = tip;
  const keepX = (x: number) => Math.max(0, Math.min(W - size.w, x));
  const keepY = (y: number) => Math.max(0, Math.min(H - size.h, y));
  const middle = keepY((mark.y0 + mark.y1 - size.h) / 2);
  const sides = [mark.x1 + TIP_GAP, mark.x0 - TIP_GAP - size.w].filter((x) => x >= -spill - 1 && x + size.w <= W + spill + 1);
  if (sides.length) {
    if (!busy) return { x: sides[0], y: near ? middle : 0 };
    const spots = sides.flatMap((x) => [0, keepY(floor - size.h)].map((y) => {
      const line = busy(x, x + size.w);
      return { x, y, over: Math.max(0, Math.min(y + size.h, line.y1 + 4) - Math.max(y, line.y0 - 4)) };
    }));
    return spots.find((s) => !s.over) ?? spots.toSorted((a, b) => a.over - b.over)[0];
  }
  const x = keepX((mark.x0 + mark.x1 - size.w) / 2);
  if (mark.y0 - TIP_GAP - size.h >= 0) return { x, y: mark.y0 - TIP_GAP - size.h };
  if (mark.y1 + TIP_GAP + size.h <= H) return { x, y: mark.y1 + TIP_GAP };
  return { x, y: near ? middle : 0 };
}
