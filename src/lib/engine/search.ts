import { RANGE_PRESETS, rangeKey } from "#lib/catalog.ts";
import { currencyAlpha, currencyExponent, formatMoney, fromMinor, isDisplayCurrency, toMinor } from "#lib/currency.ts";
import { formatDate, formatRange } from "#lib/dates.ts";
import { parseDrill, splitDrill } from "#lib/drill.ts";
import { fold } from "#lib/fold.ts";
import { swapPoint } from "#lib/numbers.ts";
import { localTime } from "#lib/time.ts";
import { isDay } from "./clock.ts";
import { converter, minorShift, shifted } from "./fx.ts";
import { valueIn, type Ledger } from "./ledger.ts";
import type { listTransactions } from "./transactions.ts";
import { parseRange, resolveRange, type Window } from "./widgets.ts";

export const MARKS = [
  { value: "note", label: "With a note" },
  { value: "edited", label: "Edited" },
  { value: "excluded", label: "Left out" },
  { value: "pending", label: "Pending" },
  { value: "information", label: "Info only" },
] as const;

export const SORTS = ["date", "description", "category", "account", "amount"] as const;

export const NO_CATEGORY = "__none";

export type Mark = (typeof MARKS)[number]["value"];
export type Column = (typeof SORTS)[number];
export type Sort = { by: Column; dir: "asc" | "desc" };
export type TxRow = ReturnType<typeof listTransactions>[number];
export type FoundRow = TxRow & { value: number | null };
export type TxFilter = {
  find: Record<Column, string>;
  period: Window & { key: string };
  accounts: string[];
  categories: string[];
  dir: "all" | "in" | "out";
  min: number | null;
  max: number | null;
  marks: Mark[];
  sort: Sort;
  currency: number | null;
};
type Search = Pick<URLSearchParams, "get" | "getAll">;

export const FIND_KEYS: Record<Column, string> = { date: "qd", description: "q", category: "qc", account: "qa", amount: "qm" };

const number = (v: string | null) => {
  const n = v == null || v.trim() === "" ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const PRESETS = RANGE_PRESETS.filter((p) => p.value !== "all");

function named(l: Ledger, from: string | null, to: string | null): TxFilter["period"] {
  const month = `m:${from?.slice(0, 7)}`;
  for (const key of [month, ...PRESETS.map((p) => p.value)]) {
    const w = resolveRange(parseRange(key), undefined, l.today, l.dateFormat);
    if (from && w.from === from && w.to === to) return { key, ...w };
  }
  return between(l, from, to);
}

function between(l: Ledger, from: string | null, to: string | null): TxFilter["period"] {
  const say = (day: string) => formatDate(day, l.dateFormat);
  if (from && to) return { key: "custom", from, to, label: formatRange(from, to, l.dateFormat) };
  if (from || to) return { key: "custom", from, to, label: from ? `From ${say(from)}` : `Until ${say(to!)}` };
  return { key: "all", from, to, label: "All time" };
}

function periodOf(l: Ledger, q: Search): TxFilter["period"] {
  const from = q.get("from"), to = q.get("to"), month = q.get("month"), preset = q.get("p");
  if (isDay(from) && isDay(to)) return from <= to ? between(l, from, to) : between(l, to, from);
  if (isDay(from) || isDay(to)) return between(l, isDay(from) ? from : null, isDay(to) ? to : null);
  const drill = month || preset ? null : parseDrill(q.get("d"));
  if (drill) {
    const { from, to } = splitDrill(drill);
    return named(l, from, to);
  }
  const range = parseRange(month ? `m:${month}` : preset || "all");
  return { key: rangeKey(range), ...resolveRange(range, undefined, l.today, l.dateFormat) };
}

export function readFilter(l: Ledger, q: Search): TxFilter {
  const connection = q.get("connection"), provider = q.get("provider");
  const accounts = l.accounts.filter(
    (a) => q.getAll("account").includes(a.id) || a.connection.id === connection || (provider && a.provider === provider),
  );
  const dir = q.get("dir");
  const [by, way] = (q.get("sort") ?? "").split(":");
  const sortBy = SORTS.find((s) => s === by);
  const currency = Number(q.get("c") ?? (q.get("min") || q.get("max") ? q.get("mc") : null));
  return {
    find: Object.fromEntries(SORTS.map((c) => [c, (q.get(FIND_KEYS[c]) ?? "").trim()])) as TxFilter["find"],
    period: periodOf(l, q),
    accounts: accounts.map((a) => a.id),
    categories: [...new Set(q.getAll("category").filter(Boolean))],
    dir: dir === "in" || dir === "out" ? dir : "all",
    min: number(q.get("min")),
    max: number(q.get("max")),
    marks: MARKS.map((m) => m.value).filter((m) => q.getAll("only").includes(m)),
    sort: sortBy ? { by: sortBy, dir: way === "asc" ? "asc" : "desc" } : { by: "date", dir: "desc" },
    currency: isDisplayCurrency(currency) ? currency : null,
  };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const TEXT: Record<Exclude<Column, "amount">, (r: TxRow, l: Ledger) => string> = {
  date: (r, l) => `${formatDate(r.day, l.dateFormat)} ${localTime(r.date)} ${r.day} ${formatDate(r.day, "DD.MM.YYYY")} ${MONTHS[Number(r.day.slice(5, 7)) - 1]}`,
  description: (r) => `${r.description ?? ""} ${r.importedDescription ?? ""} ${r.note ?? ""}`,
  category: (r) => r.category ?? "Uncategorised",
  account: (r) => `${r.account} ${r.connection}`,
};

const symbol = (code: number) => formatMoney(0, code).replace(/[\d.,\s]/g, "");

function amountTest(text: string): (r: TxRow) => boolean {
  const figure = /\d[\d\s.,'’]*/.exec(text)?.[0] ?? "";
  const rest = fold(text.replace(figure, "")).replace(/\s/g, "");
  const sign = /^[-−]/.test(rest) ? -1 : rest.startsWith("+") ? 1 : 0;
  const money = rest.replace(/^[-−+]/, "");
  const inCurrency = new Map<number, boolean>();
  const digits = swapPoint(figure.replace(/[\s'’]/g, ""));
  const starts = [digits.replace(/,/g, ""), digits.replace(/,(\d{0,2})$/, ".$1").replace(/,/g, ""), digits.replace(/\.(?=.*,)/g, "").replace(",", ".")];
  return (r) => {
    if (sign && Math.sign(r.amount) !== sign) return false;
    if (!inCurrency.has(r.currency)) inCurrency.set(r.currency, [currencyAlpha(r.currency), symbol(r.currency)].some((c) => fold(c).startsWith(money)));
    if (!inCurrency.get(r.currency)) return false;
    const own = Math.abs(fromMinor(r.amount, r.currency)).toFixed(currencyExponent(r.currency));
    return starts.some((s) => own.startsWith(s));
  };
}

function findTest(l: Ledger, find: TxFilter["find"]): (r: TxRow) => boolean {
  const tests = SORTS.filter((c) => find[c]).map((c) => {
    if (c === "amount") return amountTest(find[c]);
    const words = fold(find[c]).split(" ").filter(Boolean);
    return (r: TxRow) => {
      const text = fold(TEXT[c](r, l));
      return words.every((w) => text.includes(w));
    };
  });
  return (r) => tests.every((t) => t(r));
}

const HAS: Record<Mark, (r: TxRow) => boolean> = {
  note: (r) => !!r.note,
  edited: (r) => r.edited,
  excluded: (r) => r.excluded,
  pending: (r) => r.status === "pending",
  information: (r) => r.status === "information",
};

type Sum = { income: number; expense: number };

const add = (s: Sum, v: number) => {
  if (v > 0) s.income += v;
  else s.expense += v;
};

export function byColumn({ by, dir }: Sort) {
  const key = (r: FoundRow): string | number =>
    by === "date" ? r.date : by === "amount" ? (r.value ?? r.amount) : (r[by] ?? "").toLowerCase();
  const way = dir === "asc" ? 1 : -1;
  return (a: FoundRow, b: FoundRow) => {
    const x = key(a), y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * way || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  };
}

export function findTransactions(
  l: Ledger,
  rows: TxRow[],
  f: TxFilter,
  scope: { fallback: number; currency?: number | null; only?: ReadonlySet<string> | null; balance?: boolean },
) {
  const { from, to } = f.period;
  const accounts = new Set(f.accounts), categories = new Set(f.categories), matches = findTest(l, f.find);
  const near: { row: TxRow; miss: "account" | "category" | "mark" | null }[] = [];
  const used = new Set<number>();
  for (const row of rows) {
    if (scope.only && !scope.only.has(row.id)) continue;
    if ((from && row.day < from) || (to && row.day > to)) continue;
    if (f.dir !== "all" && (f.dir === "in" ? row.amount <= 0 : row.amount >= 0)) continue;
    if (!matches(row)) continue;
    const misses: ("account" | "category" | "mark")[] = [];
    if (accounts.size && !accounts.has(row.accountId)) misses.push("account");
    if (categories.size && !categories.has(row.category ?? NO_CATEGORY)) misses.push("category");
    if (f.marks.length && !f.marks.some((m) => HAS[m](row))) misses.push("mark");
    if (misses.length > 1) continue;
    near.push({ row, miss: misses[0] ?? null });
    if (!misses.length) used.add(row.currency);
  }

  const show = f.currency ?? scope.currency ?? (used.size === 1 && f.min == null && f.max == null ? [...used][0] : scope.fallback);
  const convert = converter(l.fx), lastDay = to && to < l.today ? to : l.today;
  const atEnd = (amount: number, currency: number, cur = show) => convert(amount, currency, cur, lastDay);
  const edge = (v: number | null) => (v == null ? null : Number(toMinor(v.toFixed(currencyExponent(show)), show)));
  const [low, high] = f.min != null && f.max != null && f.min > f.max ? [f.max, f.min] : [f.min, f.max];
  const min = edge(low), max = edge(high);

  const found: FoundRow[] = [];
  const counts = { accounts: new Map<string, number>(), categories: new Map<string, number>(), marks: new Map<Mark, number>() };
  const count = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  const totals = { transactions: 0, skipped: 0, missing: 0, income: 0, expense: 0, own: new Map<number, Sum>() };
  const held = new Map<string, Sum & { currency: number }>(), counted: TxRow[] = [];
  for (const { row, miss } of near) {
    const value = scope.balance ? atEnd(row.amount, row.currency) : valueIn(l, l.txById.get(row.id)!, show);
    const size = value == null ? shifted(Math.abs(row.amount), minorShift(row.currency, show)) : Math.abs(value);
    if ((min != null && size < min) || (max != null && size > max)) continue;
    if (!miss || miss === "account") count(counts.accounts, row.accountId);
    if (!miss || miss === "category") count(counts.categories, row.category ?? NO_CATEGORY);
    if (!miss || miss === "mark") for (const m of MARKS) if (HAS[m.value](row)) count(counts.marks, m.value);
    if (miss) continue;

    found.push({ ...row, value });
    totals.transactions++;
    if (!row.moved || (row.excluded && !scope.balance)) {
      totals.skipped++;
      continue;
    }
    counted.push(row);
    const own = totals.own.get(row.currency) ?? { income: 0, expense: 0 };
    add(own, row.amount);
    totals.own.set(row.currency, own);
    const kept = held.get(row.accountId) ?? { currency: row.currency, income: 0, expense: 0 };
    add(kept, row.amount);
    held.set(row.accountId, kept);
    if (value == null) {
      totals.missing++;
      continue;
    }
    add(totals, value);
  }
  const heldIn = (cur: number) => {
    const sum = { income: 0, expense: 0 };
    for (const { currency, income, expense } of held.values()) {
      const received = atEnd(income, currency, cur) ?? 0;
      sum.income += received;
      sum.expense += (atEnd(income + expense, currency, cur) ?? 0) - received;
    }
    return sum;
  };
  const movedIn = (cur: number) => {
    const sum = { income: 0, expense: 0 };
    for (const row of counted) add(sum, valueIn(l, l.txById.get(row.id)!, cur) ?? 0);
    return sum;
  };
  if (scope.balance) Object.assign(totals, heldIn(show));
  const other = l.second === show ? null : l.second;
  const known = other != null && [...totals.own.keys()].every((c) => atEnd(1, c, other) != null);
  const second = known ? { currency: other, ...(scope.balance ? heldIn : movedIn)(other) } : null;

  found.sort(byColumn(f.sort));
  return { show, rows: found, counts, totals: { ...totals, second, own: [...totals.own].map(([currency, s]) => ({ currency, ...s })) } };
}
