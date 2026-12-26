import { cleanConds, orGroups, type FilterCond } from "#lib/filters.ts";
import { UAH, isDisplayCurrency } from "#lib/currency.ts";
import type { DrillSpec } from "#lib/drill.ts";
import { addDays, isDay } from "./clock.ts";
import { collate } from "./collate.ts";
import { valueIn, type Ledger, type Tx } from "./ledger.ts";

export type Filters = {
  from?: string | null;
  to?: string | null;
  include?: FilterCond[];
  exclude?: FilterCond[];
  direction?: "all" | "in" | "out";
  search?: string | null;
  convertTo?: number | null;
  keepExcluded?: boolean;
};

type Key = (t: Tx) => string;

export const UNCATEGORISED = "__none";

export const GROUPS = {
  month: (t) => t.month,
  day: (t) => t.day,
  weekday: (t) => t.weekday,
  year: (t) => t.year,
  category: (t) => t.categoryKey,
  categoryGroup: (t) => (t.categoryKey ? t.groupKey : UNCATEGORISED),
  provider: (t) => t.provider,
  account: (t) => t.account.label,
  mcc: (t) => (t.doc.body.mcc == null ? "—" : String(t.doc.body.mcc)),
  description: (t) => t.description ?? "",
  currency: (t) => String(t.currency),
} satisfies Record<string, Key>;

export type GroupKey = keyof typeof GROUPS;

export const isGroupKey = (g: unknown): g is GroupKey => typeof g === "string" && Object.hasOwn(GROUPS, g);

export type PeriodShift = { start: number; end: number };

const isPeriod = (g: GroupKey) => g === "month" || g === "year";

function movedKey(group: GroupKey, n: number): Key {
  const back = Math.trunc(-n);
  const size = group === "month" ? 7 : 4;
  return (t) => addDays(t.day, back).slice(0, size);
}

export function groupExpr(group: GroupKey, shift?: PeriodShift): Key {
  if (!shift?.start || !isPeriod(group)) return GROUPS[group];
  return movedKey(group, shift.start);
}

export function shiftCut(group: GroupKey, shift?: PeriodShift): ((t: Tx) => boolean) | undefined {
  if (!shift || !isPeriod(group) || shift.end >= shift.start) return undefined;
  const end = movedKey(group, shift.end), key = groupExpr(group, shift);
  return (t) => end(t) <= key(t);
}

function condTest(c: FilterCond): (t: Tx) => boolean {
  const values = new Set(c.values);
  switch (c.field) {
    case "category": return (t) => values.has(t.categoryKey);
    case "categoryGroup": return (t) => values.has(t.groupKey);
    case "provider": return (t) => values.has(t.provider);
    case "account": return (t) => values.has(t.account.id);
  }
}

function condsTest(conds?: FilterCond[]) {
  const groups = orGroups(conds).map((g) => g.map(condTest));
  if (!groups.length) return undefined;
  return (t: Tx) => groups.some((g) => g.every((test) => test(t)));
}

export function likeRegex(pattern: string) {
  let src = "";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\" && i + 1 < pattern.length) src += escape(pattern[++i]);
    else if (ch === "%") src += "[\\s\\S]*";
    else if (ch === "_") src += "[\\s\\S]";
    else src += escape(ch);
  }
  return new RegExp(`^${src}$`, "u");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

export function where(f: Filters = {}): (t: Tx) => boolean {
  const tests: ((t: Tx) => boolean)[] = [];
  if (isDay(f.from)) { const from = f.from; tests.push((t) => t.day >= from); }
  if (isDay(f.to)) { const to = f.to; tests.push((t) => t.day <= to); }
  const inc = condsTest(f.include);
  if (inc) tests.push(inc);
  const exc = condsTest(f.exclude);
  if (exc) tests.push((t) => !exc(t));
  if (f.direction === "in") tests.push((t) => t.amount > 0);
  if (f.direction === "out") tests.push((t) => t.amount < 0);
  if (f.search) {
    const re = likeRegex(`%${f.search.toLowerCase()}%`);
    tests.push((t) => re.test((t.description ?? "").toLowerCase()));
  }
  return (t) => tests.every((test) => test(t));
}

export type Sum = { key: string; sub: string; total: number; income: number; expense: number; count: number; missing: boolean };

function sums(l: Ledger, filters: Filters, dims: { key?: Key; sub?: Key }, scope?: (t: Tx) => boolean): Sum[] {
  const ok = where(filters);
  const keep = !!filters.keepExcluded;
  const groups = new Map<string, Sum>();
  for (const t of l.txs) {
    if (!ok(t) || (scope && !scope(t))) continue;
    const key = dims.key ? dims.key(t) : "", sub = dims.sub ? dims.sub(t) : "";
    const id = `${key}\u0000${sub}`;
    let s = groups.get(id);
    if (!s) groups.set(id, (s = { key, sub, total: 0, income: 0, expense: 0, count: 0, missing: false }));
    const counted = keep ? t.moved : t.counts;
    if (!counted) continue;
    s.count++;
    const v = valueIn(l, t, filters.convertTo);
    if (v == null) { s.missing = true; continue; }
    s.total += v;
    if (t.amount > 0) s.income += v;
    else if (t.amount < 0) s.expense += v;
  }
  return [...groups.values()].sort((a, b) => collate(a.key, b.key) || collate(a.sub, b.sub));
}

const both = (a?: (t: Tx) => boolean, b?: (t: Tx) => boolean) => (a && b ? (t: Tx) => a(t) && b(t) : (a ?? b));

export function aggregate(l: Ledger, group: GroupKey, filters: Filters = {}, shift?: PeriodShift) {
  return sums(l, filters, { key: groupExpr(group, shift) }, shiftCut(group, shift)).map(({ sub: _, ...r }) => r);
}

export function aggregate2(l: Ledger, group: GroupKey, split: GroupKey, filters: Filters = {}, shift?: PeriodShift) {
  return sums(l, filters, { key: groupExpr(group, shift), sub: groupExpr(split, shift) }, both(shiftCut(group, shift), shiftCut(split, shift)));
}

export function totals(l: Ledger, filters: Filters = {}, scope?: (t: Tx) => boolean) {
  const to = filters.convertTo;
  const key: Key = to ? () => String(Math.trunc(to)) : (t) => String(t.currency);
  return sums(l, filters, { key }, scope).map((r) => ({
    currency: Number(r.key),
    income: r.income,
    expense: r.expense,
    net: r.income + r.expense,
    count: r.count,
    missing: r.missing,
  }));
}

export function facets(l: Ledger) {
  const providers = new Set<string>(), categories = new Set<string>(), currencies = new Set<number>(), used = new Set<string>();
  for (const t of l.txs) {
    providers.add(t.provider);
    categories.add(t.categoryKey);
    currencies.add(t.currency);
    used.add(t.account.id);
  }
  return {
    providers: [...providers].sort(),
    accounts: l.accounts
      .filter((a) => used.has(a.id))
      .map((a) => ({ id: a.id, label: a.label, provider: a.provider, currency: a.body.currency }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    categories: [...categories].sort(),
    currencies: [...currencies].sort((a, b) => a - b),
  };
}

export type AccountTotals = {
  id: string; transactions: number; net: number; income: number; expense: number;
  firstAt: number | null; lastAt: number | null; importedAt: string | null;
};

const byHand = (t: Tx) => t.doc.body.externalId.startsWith("manual:");

export function accountTotals(l: Ledger) {
  const out = new Map<string, AccountTotals>();
  for (const t of l.txs) {
    let s = out.get(t.account.id);
    if (!s) out.set(t.account.id, (s = { id: t.account.id, transactions: 0, net: 0, income: 0, expense: 0, firstAt: null, lastAt: null, importedAt: null }));
    s.transactions++;
    if (s.firstAt == null || t.at < s.firstAt) s.firstAt = t.at;
    if (s.lastAt == null || t.at > s.lastAt) s.lastAt = t.at;
    const importedAt = byHand(t) ? null : (t.doc.body.importedAt ?? t.doc.createdAt);
    if (importedAt && (s.importedAt == null || importedAt > s.importedAt)) s.importedAt = importedAt;
    if (!t.moved) continue;
    s.net += t.amount;
    if (t.amount > 0) s.income += t.amount;
    else if (t.amount < 0) s.expense += t.amount;
  }
  return out;
}

export function drillIds(l: Ledger, d: DrillSpec) {
  if (d.rule) return { ids: l.txs.filter((t) => t.rule?.ruleIds.includes(d.rule!)).map((t) => t.id), currency: null };
  const group = isGroupKey(d.group) ? d.group : null;
  const shift = d.shift && Number.isFinite(d.shift.start) && Number.isFinite(d.shift.end) ? d.shift : undefined;
  const currency = isDisplayCurrency(Number(d.currency)) ? Number(d.currency) : UAH;
  const filters: Filters = {
    from: d.from,
    to: d.to,
    direction: d.direction === "in" || d.direction === "out" ? d.direction : "all",
    include: cleanConds(d.include),
    exclude: cleanConds(d.exclude),
    search: typeof d.search === "string" ? d.search : null,
  };
  let scope: ((t: Tx) => boolean) | undefined;
  if (group) {
    const key = groupExpr(group, shift), want = d.key;
    scope = both(typeof want === "string" ? (t: Tx) => key(t) === want : undefined, shiftCut(group, shift));
  }
  const ok = where(filters);
  const ids = l.txs
    .filter((t) => ok(t) && (d.counted === false ? t.moved : t.counts) && (!scope || scope(t)))
    .map((t) => t.id);
  return { ids, currency };
}
