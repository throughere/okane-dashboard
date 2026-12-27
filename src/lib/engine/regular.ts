import { fold } from "#lib/fold.ts";
import { addDays, ymd } from "./clock.ts";
import { collate } from "./collate.ts";
import { converter, type Convert } from "./fx.ts";
import type { Ledger, Tx } from "./ledger.ts";
import { isOwnTransfer } from "./mirrors.ts";
import type { Bodies, Doc } from "./model.ts";

export const EVERY = ["week", "2weeks", "4weeks", "month", "2months", "3months", "6months", "year"] as const;

export type Every = (typeof EVERY)[number];

export const isEvery = (v: unknown): v is Every => EVERY.includes(v as Every);

type Rhythm = { label: string; months: number; days: number; from: number; to: number; least: number; late: number };

const RHYTHM: Record<Every, Rhythm> = {
  week: { label: "Every week", months: 0, days: 7, from: 6, to: 8, least: 6, late: 5 },
  "2weeks": { label: "Every 2 weeks", months: 0, days: 14, from: 12, to: 16, least: 5, late: 7 },
  "4weeks": { label: "Every 4 weeks", months: 0, days: 28, from: 27, to: 29, least: 5, late: 10 },
  month: { label: "Every month", months: 1, days: 30.44, from: 25, to: 36, least: 3, late: 12 },
  "2months": { label: "Every 2 months", months: 2, days: 60.9, from: 54, to: 68, least: 3, late: 20 },
  "3months": { label: "Every 3 months", months: 3, days: 91.3, from: 83, to: 100, least: 3, late: 25 },
  "6months": { label: "Every 6 months", months: 6, days: 182.6, from: 170, to: 196, least: 3, late: 30 },
  year: { label: "Every year", months: 12, days: 365.25, from: 350, to: 381, least: 2, late: 45 },
};

export const EVERY_LABEL = Object.fromEntries(EVERY.map((e) => [e, RHYTHM[e].label])) as Record<Every, string>;

const perYear = (e: Every) => (RHYTHM[e].months ? 12 / RHYTHM[e].months : 365.25 / RHYTHM[e].days);

type Paid = { tx: Tx; day: number; price: number; priceCurrency: number; value: number };
type Series = { every: Every; list: Paid[]; whole: boolean };
type Decision = Doc<Bodies["regular"]>;

export type RegularState = "active" | "stopped";

export type Regular = {
  id: string;
  payee: string;
  target: { payee: string; amount: number | null; currency: number | null };
  every: Every;
  found: boolean;
  state: RegularState;
  next: string | null;
  late: boolean;
  first: string;
  last: string;
  account: { id: string; label: string; provider: string };
  category: string | null;
  icon: string | null;
  color: string | null;
  amount: number;
  currency: number;
  shown: number;
  change: { day: string; from: number; to: number; currency: number } | null;
  perMonth: number;
  perYear: number;
  paid: number;
  payments: { id: string; day: string; payee: string; category: string | null; account: string; provider: string; amount: number; currency: number; shown: number }[];
};

export type Ignored = { id: string; payee: string; amount: number | null; currency: number | null };

const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 864e5;

export function payeeKey(description: string | null) {
  const all = fold(description ?? "").trim();
  const words = all.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/^\d{3,}$/.test(w) && !(w.length > 5 && /\d/.test(w)));
  return words.join(" ") || all;
}

function paid(t: Tx): Omit<Paid, "value"> {
  const { originalAmount, originalCurrency, edit } = t.doc.body;
  const own = edit?.amount == null && originalAmount && originalCurrency;
  return { tx: t, day: dayNumber(t.day), price: Math.abs(own ? originalAmount : t.amount), priceCurrency: own ? originalCurrency : t.currency };
}

const near = (a: number, b: number, by: number) => Math.max(a, b) <= Math.min(a, b) * by;

const share = (list: boolean[]) => list.filter(Boolean).length / list.length;

const pairs = <T, R>(list: T[], of: (a: T, b: T) => R) => list.slice(1).map((b, i) => of(list[i], b));

function steady(list: Paid[]) {
  const jumps = pairs(list, (a, b) => [a.value, b.value]).filter(([a, b]) => !near(a, b, 1.15));
  return jumps.length <= (list.length - 1) * 0.3 || (list.length > 2 && jumps.length === 1 && near(jumps[0][0], jumps[0][1], 1.5));
}

const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 30 - Math.abs(a - b));

const dayOfMonth = (p: Paid) => Number(p.tx.day.slice(8));

function sameDay(list: Paid[]) {
  const days = list.map(dayOfMonth);
  return days.some((d) => share(days.map((x) => apart(x, d) <= 4)) >= 0.8);
}

function rhythmOf(all: Paid[], whole: boolean): Every | null {
  const list = all.slice(-13);
  const gaps = pairs(list, (a, b) => b.day - a.day);
  const even = steady(list);
  return EVERY.find((every) => {
    const r = RHYTHM[every];
    if (list.length < r.least + (whole ? 0 : r.months === 1 ? 1 : 2)) return false;
    if (!even && (!r.months || r.months > 3 || list.length < 5 || !sameDay(list))) return false;
    if (list.length === 2) return gaps[0] >= 361 && gaps[0] <= 370 && near(list[0].value, list[1].value, 1.1);
    const on = share(gaps.map((g) => g >= r.from && g <= r.to));
    const missed = share(gaps.map((g) => g > r.to && [2, 3].some((k) => g >= r.from * k && g <= r.to * k)));
    return on >= (r.months ? 0.6 : 0.8) && on + missed >= 0.85;
  }) ?? null;
}

function byPrice(list: Paid[], by = 1.03) {
  const out: Paid[][] = [];
  for (const p of list.slice().sort((a, b) => a.value - b.value)) {
    const last = out.at(-1);
    if (last && near(last.at(-1)!.value, p.value, by)) last.push(p);
    else out.push([p]);
  }
  return out.map((g) => g.sort((a, b) => a.tx.at - b.tx.at));
}

function joined(series: Series[], rest: Paid[][]): Series[] {
  const out: Series[] = [];
  const later = [...series, ...rest.filter((g) => g.length < 4).map((list) => ({ every: null, list, whole: false }))].sort((a, b) => a.list[0].day - b.list[0].day);
  for (const s of later) {
    const before = out.find((o) => {
      const r = RHYTHM[o.every], a = o.list.at(-1)!, b = s.list[0], gap = b.day - a.day;
      return (s.every ?? o.every) === o.every && gap >= r.from && gap <= r.to && near(a.value, b.value, 1.7);
    });
    if (before) before.list = [...before.list, ...s.list];
    else if (s.every) out.push(s as Series);
  }
  return out;
}

function filled(s: Series, rest: Paid[]): Series {
  const { days } = RHYTHM[s.every];
  const more = pairs(s.list, (a, b) =>
    Array.from({ length: Math.round((b.day - a.day) / days) - 1 }, (_, k) =>
      rest.find((p) => near(p.value, a.value, 1.5) && Math.abs(p.day - a.day - days * (k + 1)) <= days * 0.2),
    ),
  ).flat().filter((p) => !!p);
  return more.length ? { ...s, list: [...new Set([...s.list, ...more])].sort((a, b) => a.tx.at - b.tx.at) } : s;
}

function withoutExtras(list: Paid[], every: Every): Paid[] {
  if (!steady(list.slice(-13))) return list;
  const usual = list.map((p, i) => {
    const around = list.slice(Math.max(0, i - 6), i + 7).map((x) => x.value).sort((a, b) => a - b);
    return near(p.value, around[around.length >> 1], 2);
  });
  const kept = list.filter((p, i) => usual[i] || !list.some((x, k) => usual[k] && Math.abs(x.day - p.day) < RHYTHM[every].days * 0.6));
  return kept.length < list.length ? withoutExtras(kept, every) : kept;
}

function seriesOf(list: Paid[]): Series[] {
  const every = rhythmOf(list, true);
  if (every) {
    const start = Math.max(0, list.findLastIndex((p, i) => i > 0 && p.day - list[i - 1].day > RHYTHM[every].to * 3));
    return [{ every, list: withoutExtras(withEarlier(list.slice(start), list.slice(0, start)), every), whole: true }];
  }
  if (list.length < 4) return [];
  const series: Series[] = [], rest: Paid[][] = [];
  for (const group of byPrice(list)) {
    const e = rhythmOf(group, false);
    if (e) series.push({ every: e, list: group, whole: false });
    else rest.push(group);
  }
  const out = joined(series, rest), taken = new Set(out.flatMap((s) => s.list));
  return out.map((s) => filled(s, list.filter((p) => !taken.has(p))));
}

function begun(list: Paid[]): Series | null {
  const [a, b] = list;
  if (list.length !== 2 || b.day - a.day < 28 || b.day - a.day > 32 || !near(a.price, b.price, 1.01) || a.priceCurrency !== b.priceCurrency) return null;
  return { every: "month", list, whole: true };
}

function mostMonths(list: Paid[]): Series | null {
  const recent = list.slice(-13), now = recent.at(-1)!;
  const months = recent.map((p) => Number(p.tx.day.slice(0, 4)) * 12 + Number(p.tx.day.slice(5, 7)));
  const span = months.at(-1)! - months[0] + 1, hit = new Set(months).size;
  if (recent.length < 4 || hit < 3 || hit < span * 0.75 || recent.length > span + 1) return null;
  return share(recent.map((p) => near(p.price, now.price, 1.01) && p.priceCurrency === now.priceCurrency)) < 0.9 ? null : { every: "month", list, whole: true };
}

const INSTALMENT = /^(?:щомісячний платіж|погашення наступного платежу|платіж|(повне погашення))\s+(\S.*)$/iu;

const instalment = (t: Tx) => (t.provider === "monobank" && t.doc.body.mcc === 4829 ? INSTALMENT.exec((t.doc.body.description ?? "").trim()) : null);

const nameOf = (t: Tx) => instalment(t)?.[2] ?? t.description!;

function together(l: Ledger, list: Paid[], days: Set<number>[]): Series | null {
  const recent = list.slice(-13), since = dayNumber(l.today) - 400;
  if (recent.length < 4 || !days.some((d) => share(recent.map((p) => d.has(p.day))) >= 0.75)) return null;
  const lately = list.filter((p) => p.day > since), of = lately.length > 2 ? lately : list.slice(-4);
  const pace = (of.at(-1)!.day - of[0].day) / (of.length - 1), far = (e: Every) => Math.abs(Math.log(pace / RHYTHM[e].days));
  return { every: (["month", "2months", "3months", "6months"] as const).toSorted((a, b) => far(a) - far(b))[0], list, whole: true };
}

function beats(list: Paid[], days: number) {
  const at = [0];
  for (const gap of pairs(list, (a, b) => b.day - a.day)) at.push(at.at(-1)! + Math.max(1, Math.floor(gap / days + 0.45)));
  return at;
}

function onBeat(list: Paid[], { days }: Rhythm) {
  const n = list.length, at = beats(list, days);
  if (at[n - 1] - (n - 1) > Math.floor(n / 6)) return false;
  const middle = at.reduce((sum, x) => sum + x, 0) / n, mean = list.reduce((sum, p) => sum + p.day, 0) / n;
  const pace = list.reduce((sum, p, i) => sum + (at[i] - middle) * (p.day - mean), 0) / at.reduce((sum, x) => sum + (x - middle) ** 2, 0);
  const off = Math.sqrt(list.reduce((sum, p, i) => sum + (p.day - mean - pace * (at[i] - middle)) ** 2, 0) / n);
  const exact = off <= days * 0.1, prices = list.map((p) => p.value).sort((a, b) => a - b);
  if (!exact && share(prices.map((v) => near(v, prices[n >> 1], 1.3))) < 0.75) return false;
  return pace > days * 0.9 && pace < days * 1.12 && off <= days * Math.min(0.25, 0.1 + (n - 5) * 0.025);
}

function withEarlier(run: Paid[], before: Paid[]) {
  const list = run.slice();
  for (const p of before.toReversed()) if (near(p.value, list[0].value, 1.7)) list.unshift(p);
  return list;
}

function loose(all: Paid[], by: number): Series | null {
  const recent = all.slice(-13), middle = recent.map((p) => p.value).sort((a, b) => a - b)[recent.length >> 1];
  const alike = recent.filter((p) => near(p.value, middle, by));
  if (alike.length < recent.length * 0.75) return null;
  for (const every of ["month", "2months", "3months"] as const) {
    const r = RHYTHM[every], from = alike.findLastIndex((p, i) => i > 0 && p.day - alike[i - 1].day > r.to * 2);
    const run = alike.slice(Math.max(from, 0));
    if (run.length < 5) continue;
    if (onBeat(run, r) || (run.length > 7 && run.some((_, i) => onBeat(run.toSpliced(i, 1), r))))
      return { every, list: withEarlier(run, all.slice(0, all.indexOf(run[0]))), whole: true };
  }
  return null;
}

function strong({ every, list }: Series) {
  const { months } = RHYTHM[every], recent = list.slice(-13);
  return recent.length >= (months ? 6 : 8) && share(pairs(recent, (a, b) => near(a.value, b.value, 1.03))) >= 0.8 && (!months || sameDay(recent));
}

const isTarget = (p: Paid, b: Decision["body"]) => p.price === b.amount && p.priceCurrency === b.currency;

type Decided = Series & { found: boolean; ignored: boolean; by: Decision["body"] | null };

function decided(found: Series[], list: Paid[], decisions: Decision[]): Decided[] {
  const whole = decisions.find((d) => d.body.amount == null)?.body ?? null;
  if (whole?.every) return [{ every: whole.every, list, whole: true, found: found.some((s) => s.whole), ignored: whole.ignored, by: whole }];
  const out = found.map((s): Decided => {
    const by = decisions.find((d) => d.body.amount != null && s.list.some((p) => isTarget(p, d.body)))?.body ?? whole;
    return { ...s, every: by?.every ?? s.every, found: true, ignored: by?.ignored ?? false, by };
  });
  for (const { body } of decisions) {
    if (body.amount == null || !body.every || found.some((s) => s.list.some((p) => isTarget(p, body)))) continue;
    const group = byPrice(list).find((g) => g.some((p) => isTarget(p, body)));
    if (group) out.push({ every: body.every, list: group, whole: false, found: false, ignored: body.ignored, by: body });
  }
  return out;
}

const lastOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function usualDay(list: Paid[]) {
  const seen = new Map<number, number>();
  for (const p of list.slice(-6)) seen.set(dayOfMonth(p), (seen.get(dayOfMonth(p)) ?? 0) + 1);
  const most = Math.max(...seen.values());
  return list.map(dayOfMonth).findLast((d) => seen.get(d) === most)!;
}

function early(list: Paid[], days: number) {
  const recent = list.slice(-8), at = beats(recent, days), off = recent.map((p, i) => p.day - at[i] * days);
  return Math.min(Math.max(off.toSorted((a, b) => a - b)[off.length >> 1] - off.at(-1)!, 0), days * 0.7);
}

function after(day: string, every: Every, usual: number, shift = 0) {
  const r = RHYTHM[every];
  if (!r.months) return addDays(day, r.days);
  const [y, m] = day.split("-").map(Number), aim = dayNumber(day) + r.days + shift;
  return [-1, 0, 1]
    .map((k) => {
      const at = new Date(Date.UTC(y, m - 1 + r.months + k, 1)), year = at.getUTCFullYear(), month = at.getUTCMonth() + 1;
      return ymd(year, month, Math.min(usual, lastOf(year, month)));
    })
    .filter((d) => d > day)
    .sort((a, b) => Math.abs(dayNumber(a) - aim) - Math.abs(dayNumber(b) - aim))[0];
}

function upcoming(l: Ledger, { every, list }: Series, seen: string) {
  const r = RHYTHM[every], last = list.at(-1)!.tx.day, usual = usualDay(list), today = dayNumber(l.today);
  let next = after(last, every, usual, apart(dayOfMonth(list.at(-1)!), usual) > 4 ? early(list, r.days) : 0);
  const longest = Math.max(...pairs(list.slice(-13), (a, b) => b.day - a.day).filter((gap) => gap <= r.days * 2.5), 0);
  const late = Math.max(r.late, longest * 1.05 - r.days);
  if (dayNumber(seen) > dayNumber(next) + late || today > dayNumber(last) + Math.max(100, r.days * 2.5)) return null;
  while (next < l.today && seen < next) next = after(next, every, usual);
  return next;
}

function priceChange(l: Ledger, list: Paid[]): Regular["change"] {
  const now = list.at(-1)!, year = addDays(l.today, -365);
  for (let i = list.length - 1; i > 0; i--) {
    const a = list[i - 1], b = list[i];
    if (a.priceCurrency !== now.priceCurrency || b.tx.day < year) return null;
    if (near(a.price, b.price, 1.05)) continue;
    const usual = i > 1 ? near(list[i - 2].price, a.price, 1.05) : list.length === 2;
    return !usual || near(a.price, now.price, 1.05) ? null : { day: b.tx.day, from: a.price, to: now.price, currency: now.priceCurrency };
  }
  return null;
}

function spentInYear(list: Paid[], payments: Regular["payments"], every: Every) {
  const last = list.at(-1)!.day, days = Math.min(365.25, last - list[0].day + RHYTHM[every].days);
  return (payments.reduce((sum, p, i) => sum + (list[i].day > last - 365.25 ? p.shown : 0), 0) / days) * 365.25;
}

function describe(l: Ledger, s: Decided, show: number, convert: Convert, seen: Map<string, string>, lost: () => void): Regular {
  const { list, every } = s, now = list.at(-1)!, t = now.tx, even = steady(list.slice(-13)) || (list.length > 3 && pairs(list.slice(-3), (a, b) => near(a.value, b.value, 1.05)).every(Boolean));
  const inShown = (v: number, from: number, day: string | null) => {
    const to = convert(v, from, show, day);
    if (to == null) lost();
    return to ?? 0;
  };
  const next = upcoming(l, s, seen.get(t.account.connection.id) ?? t.day);
  const shown = inShown(t.amount, t.currency, null);
  const look = l.categoryByName.get(t.categoryKey)?.body;
  const payments = list.map(({ tx }) => ({
    id: tx.id, day: tx.day, payee: tx.description!, category: tx.category, account: tx.account.label, provider: tx.provider,
    amount: tx.amount, currency: tx.currency, shown: inShown(tx.amount, tx.currency, tx.day),
  }));
  const year = even ? shown * perYear(every) : spentInYear(list, payments, every);
  const payee = nameOf(t);
  return {
    id: list[0].tx.id,
    payee,
    target: s.by ? { payee: s.by.payee, amount: s.by.amount, currency: s.by.currency } : { payee, amount: s.whole ? null : now.price, currency: s.whole ? null : now.priceCurrency },
    every,
    found: s.found,
    state: next ? "active" : "stopped",
    next,
    late: !!next && next < l.today,
    first: list[0].tx.day,
    last: t.day,
    account: { id: t.account.id, label: t.account.label, provider: t.provider },
    category: t.category,
    icon: look?.icon ?? null,
    color: look?.color ?? null,
    amount: t.amount,
    currency: t.currency,
    shown,
    change: even && next ? priceChange(l, list) : null,
    perMonth: Math.round(year / 12),
    perYear: Math.round(year),
    paid: payments.reduce((n, p) => n + p.shown, 0),
    payments,
  };
}

const counted = (t: Tx) => t.counts && t.amount < 0 && !!t.description && t.groupKind !== "transfer" && !isOwnTransfer(t.category);

function refunded(l: Ledger) {
  const out = new Set<string>(), spent = Map.groupBy(l.txs.filter((t) => t.amount < 0 && t.description), (t) => `${t.account.id} ${-t.amount}`);
  for (const back of l.txs) {
    const same = back.amount > 0 && back.description && spent.get(`${back.account.id} ${back.amount}`);
    if (!same) continue;
    const words = ` ${payeeKey(back.description)} `, until = dayNumber(back.day);
    const of = same.filter((t) => t.at <= back.at && until - dayNumber(t.day) <= 120 && !out.has(t.id) && words.includes(` ${payeeKey(nameOf(t))} `));
    if (of.length) out.add(of.reduce((a, b) => (a.at > b.at ? a : b)).id);
  }
  return out;
}

function byPayee(l: Ledger) {
  const back = refunded(l), all = Map.groupBy(l.txs.filter((t) => counted(t) && !back.has(t.id)), (t) => payeeKey(nameOf(t)));
  const out = new Map<string, Tx[]>();
  for (const [key, txs] of all) {
    const payoffs = txs.filter((t) => instalment(t)?.[1]);
    const over = (t: Tx) => payoffs.some((p) => t === p || (t.at <= p.at && Math.abs(p.amount / t.amount - Math.round(p.amount / t.amount)) < 0.02));
    const list = txs.filter((t) => !over(t)).sort((a, b) => a.at - b.at);
    if (list.length) out.set(key, list);
  }
  return out;
}

function lastSeen(l: Ledger) {
  const seen = new Map<string, string>();
  for (const t of l.txs) {
    const { id } = t.account.connection;
    if (t.day > (seen.get(id) ?? "")) seen.set(id, t.day);
  }
  return seen;
}

const kindOf = (t: Tx) => t.categoryKey || (t.doc.body.mcc ? `mcc ${t.doc.body.mcc}` : "");

function everydayKinds(l: Ledger, payees: Map<string, Tx[]>, found: Map<string, Series[]>) {
  const from = addDays(l.today, -365), regular = new Set([...found.values()].flat().flatMap((s) => s.list.map((p) => p.tx.id)));
  const kinds = Map.groupBy([...payees.values()].flat().filter((t) => t.day >= from), kindOf);
  return new Set([...kinds].filter(([kind, txs]) => {
    const days = txs.map((t) => dayNumber(t.day)), months = Math.max(1, (Math.max(...days) - Math.min(...days)) / 30.44);
    return kind && txs.length / months > 3 && share(txs.map((t) => regular.has(t.id))) < 0.3;
  }).map(([kind]) => kind));
}

function following({ every, list: own }: Series, all: Paid[], before: Paid[]): Series | null {
  const ids = new Set(own.map((p) => p.tx.id)), run = all.filter((p) => ids.has(p.tx.id)), earlier = before.filter((p) => p.tx.at < own[0].tx.at);
  if (run.length < own.length) return null;
  const { from, to } = RHYTHM[every];
  const follows = pairs([...earlier.slice(-3), run[0]], (a, b) => near(a.value, b.value, 1.7) && b.day - a.day >= from * 0.8 && b.day - a.day <= to * 1.2);
  return follows.length === 3 && follows.every(Boolean) ? { every, list: withEarlier(run, earlier), whole: true } : null;
}

function billsOf(all: Paid[], exact: Series[], wide: Series[], payeeOf: (p: Paid) => string) {
  const out: Series[] = [];
  const without = (series: Series[]) => {
    const ids = new Set(series.flatMap((s) => s.list.map((p) => p.tx.id)));
    return all.filter((p) => !ids.has(p.tx.id));
  };
  const add = (s: Series | null) => !!s && new Set(s.list.map(payeeOf)).size > 1 && !!out.push(s);
  const mixed = add(loose(without(exact), 2.5));
  const going = mixed ? exact : [...exact, ...wide];
  for (const s of going) add(following(s, all, without([...going, ...out])));
  if (!mixed && wide.length) add(loose(without([...going, ...out]), 2.5));
  return out;
}

const cache = new WeakMap<Ledger, ReturnType<typeof find>>();

function find(l: Ledger) {
  const convert = converter(l.fx), seen = lastSeen(l), payees = byPayee(l);
  const decisions = Map.groupBy(l.regulars, (d) => payeeKey(d.body.payee));
  const valued = (txs: Tx[]): Paid[] => {
    const base = paid(txs.at(-1)!).priceCurrency;
    return txs.map((t) => {
      const p = paid(t);
      return { ...p, value: convert(p.price, p.priceCurrency, base, t.day) ?? p.price };
    });
  };
  const lists = new Map([...payees].map(([key, txs]) => [key, valued(txs)]));
  const wide = new Set<Series>();
  const found = new Map([...lists].map(([key, list]) => {
    const exact = seriesOf(list), other = exact.length || !kindOf(list.at(-1)!.tx) ? null : (loose(list, 4) ?? begun(list) ?? mostMonths(list));
    if (other) wide.add(other);
    return [key, other ? [other] : exact];
  }));
  const everyday = everydayKinds(l, payees, found);
  for (const [key, own] of found) found.set(key, own.filter((s) => !everyday.has(kindOf(s.list.at(-1)!.tx)) || strong(s)));

  const keyOf = new Map([...payees].flatMap(([key, txs]) => txs.map((t) => [t.id, key] as const)));
  const goes = (s: Series) => upcoming(l, s, seen.get(s.list.at(-1)!.tx.account.connection.id)!) !== null;
  const series: Decided[] = [], used = new Set<Decision>();
  for (const [kind, txs] of Map.groupBy([...payees.values()].flat(), kindOf)) {
    const keys = new Set(txs.map((t) => keyOf.get(t.id)!));
    if (!txs[0].categoryKey || everyday.has(kind) || keys.size < 2) continue;
    const going = [...keys].flatMap((key) => found.get(key)!).filter(goes);
    const payeeOf = (p: Paid) => keyOf.get(p.tx.id)!;
    for (const bill of billsOf(valued(txs.sort((a, b) => a.at - b.at)), going.filter((s) => !wide.has(s)), going.filter((s) => wide.has(s)), payeeOf)) {
      const ids = new Set(bill.list.map((p) => p.tx.id)), names = [...new Set(bill.list.toReversed().map(payeeOf))];
      const own = names.flatMap((key) => decisions.get(key) ?? []).filter((d) => d.body.amount == null || bill.list.some((p) => isTarget(p, d.body)));
      for (const key of names) found.set(key, found.get(key)!.filter((s) => !s.list.some((p) => ids.has(p.tx.id))));
      for (const d of own) used.add(d);
      series.push(...decided([bill], bill.list, own));
    }
  }

  const days = [...found.values(), series].flat().filter((s) => s.every === "month" && s.list.length > 5 && goes(s)).map((s) => new Set(s.list.map((p) => p.day)));
  const billed = new Set(series.flatMap((s) => s.list.map((p) => keyOf.get(p.tx.id)!)));
  for (const [key, list] of lists) {
    const alone = found.get(key)!.length || billed.has(key) || everyday.has(kindOf(list.at(-1)!.tx)) ? null : together(l, list, days);
    series.push(...decided(alone ? [alone] : found.get(key)!, list, (decisions.get(key) ?? []).filter((d) => !used.has(d))));
  }

  const oldest = dayNumber(l.today) - 365;
  const kept = series.filter((s) => !s.ignored && (s.by || s.list.at(-1)!.day > oldest - (s.every === "year" ? 365 : 0)));
  const names = new Set(kept.flatMap((s) => s.list.map((p) => keyOf.get(p.tx.id))));
  const free = [...lists].filter(([key]) => !names.has(key)).map(([, list]) => nameOf(list.at(-1)!.tx));
  return { series: kept, free: free.sort(collate), seen };
}

const all = (l: Ledger) => {
  let found = cache.get(l);
  if (!found) cache.set(l, (found = find(l)));
  return found;
};

export const regularIds = (l: Ledger, id: string) => all(l).series.find((s) => s.list[0].tx.id === id)?.list.map((p) => p.tx.id) ?? [];

export function listRegular(l: Ledger, show: number) {
  const { series, free, seen } = all(l), convert = converter(l.fx);
  let missingRates = false;
  const items = series
    .map((s) => describe(l, s, show, convert, seen, () => (missingRates = true)))
    .sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999") || b.last.localeCompare(a.last) || collate(a.payee, b.payee));
  const ignored = l.regulars
    .filter((d) => d.body.ignored)
    .map((d): Ignored => ({ id: d.id, payee: d.body.payee, amount: d.body.amount, currency: d.body.currency }))
    .sort((a, b) => collate(a.payee, b.payee));
  return { items, free, ignored, missingRates };
}
