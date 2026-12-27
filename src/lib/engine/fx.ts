import { UAH, currencyExponent } from "#lib/currency.ts";
import type { Rate } from "./model.ts";

const SCALE = 10;

type Series = { days: string[]; rates: number[]; exact: (bigint | undefined)[] };

export type Fx = { series: Map<number, Series> };

const TEN = (n: number) => 10n ** BigInt(n);

function exactOf(rate: number): bigint {
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(rate));
  if (!m) throw new Error(`bad rate ${rate}`);
  const digits = m[1] + (m[2] ?? "");
  const scale = (m[2]?.length ?? 0) - Number(m[3] ?? 0);
  const n = BigInt(digits);
  if (scale <= SCALE) return n * TEN(SCALE - scale);
  return halfAway(n, TEN(scale - SCALE));
}

const built = new WeakMap<Rate[], Fx>();

export function buildFx(rates: Rate[]): Fx {
  let fx = built.get(rates);
  if (!fx) built.set(rates, (fx = build(rates)));
  return fx;
}

function build(rates: Rate[]): Fx {
  const rows = rates.slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.quote - b.quote));
  const series = new Map<number, Series>();
  for (const r of rows) {
    let s = series.get(r.quote);
    if (!s) series.set(r.quote, (s = { days: [], rates: [], exact: [] }));
    s.days.push(r.day);
    s.rates.push(r.rate);
  }
  return { series };
}

function slot(s: Series, day: string | null) {
  if (!day) return s.days.length - 1;
  let lo = 0, hi = s.days.length - 1, hit = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.days[mid] <= day) { hit = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return hit;
}

export type Convert = (amount: number, from: number, to: number, day: string | null) => number | null;

export const minorShift = (from: number, to: number) => currencyExponent(to) - currencyExponent(from);

export const shifted = (n: number, by: number) => (by < 0 ? n / 10 ** -by : n * 10 ** by);

function rateOn(fx: Fx, currency: number, day: string | null) {
  if (currency === UAH) return 1;
  const s = fx.series.get(currency);
  if (!s?.days.length) return null;
  return s.rates[slot(s, day)];
}

export function crossRate(fx: Fx, from: number, to: number, day: string | null): number | null {
  if (from === to) return 1;
  const a = rateOn(fx, from, day), b = rateOn(fx, to, day);
  return a == null || b == null ? null : a / b;
}

export function rateHistory(fx: Fx, from: number, to: number): { day: string; rate: number }[] {
  const own = [from, to].filter((c) => c !== UAH).map((c) => fx.series.get(c)?.days ?? []);
  if (from === to || own.some((days) => !days.length)) return [];
  const start = own.map((days) => days[0]).sort().at(-1)!;
  return [...new Set(own.flat())].filter((day) => day >= start).sort().map((day) => ({ day, rate: crossRate(fx, from, to, day)! }));
}

export function converter(fx: Fx): Convert {
  return (amount, from, to, day) => {
    if (from === to) return amount;
    const a = rateOn(fx, from, day), b = rateOn(fx, to, day);
    return a == null || b == null ? null : Math.round(shifted((amount * a) / b, minorShift(from, to)));
  };
}

type Num = { n: bigint; scale: number };

function exactRate(fx: Fx, currency: number, day: string): Num | null {
  if (currency === UAH) return { n: 1n, scale: 0 };
  const s = fx.series.get(currency);
  if (!s?.days.length) return null;
  const i = slot(s, day);
  return { n: (s.exact[i] ??= exactOf(s.rates[i])), scale: SCALE };
}

function halfAway(n: bigint, d: bigint): bigint {
  const neg = (n < 0n) !== (d < 0n);
  const a = n < 0n ? -n : n, b = d < 0n ? -d : d;
  const q = (a * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

function digitCount(n: bigint) {
  return n.toString().length;
}

function head(x: Num): [number, bigint] {
  const n = x.n < 0n ? -x.n : x.n;
  if (n === 0n) return [0, 0n];
  const p = digitCount(n) - x.scale - 1;
  const w = Math.floor(p / 4);
  const shift = x.scale + 4 * w;
  return [w, shift >= 0 ? n / TEN(shift) : n * TEN(-shift)];
}

function divScale(a: Num, b: Num) {
  const [w1, f1] = head(a), [w2, f2] = head(b);
  let q = w1 - w2;
  if (f1 <= f2) q--;
  return Math.min(1000, Math.max(16 - q * 4, a.scale, b.scale, 0));
}

export function sqlConvert(fx: Fx, amount: number, from: number, to: number, day: string): number | null {
  if (from === to) return amount;
  const ra = exactRate(fx, from, day), rb = exactRate(fx, to, day);
  if (!ra || !rb) return null;
  const shift = minorShift(from, to);
  const top: Num = { n: BigInt(amount) * ra.n * TEN(Math.max(0, shift)), scale: ra.scale + Math.max(0, -shift) };
  const rscale = divScale(top, rb);
  const q = halfAway(top.n * TEN(rb.scale + rscale), rb.n * TEN(top.scale));
  return Number(halfAway(q, TEN(rscale)));
}
