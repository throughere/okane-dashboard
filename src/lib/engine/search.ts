import { rangeKey } from "#lib/catalog.ts";
import { currencyAlpha, currencyExponent, fromMinor, toMinor } from "#lib/currency.ts";
import { formatDate } from "#lib/dates.ts";
import { localTime } from "#lib/time.ts";
import { isDay } from "./clock.ts";
import { valueIn, type Ledger } from "./ledger.ts";
import type { listTransactions } from "./transactions.ts";
import { parseRange, resolveRange, staticRange, type Window } from "./widgets.ts";

export const MARKS = [
  { value: "note", label: "With a note" },
  { value: "edited", label: "Edited by hand" },
  { value: "excluded", label: "Left out of totals" },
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

function periodOf(l: Ledger, q: Search): TxFilter["period"] {
  const from = q.get("from"), to = q.get("to"), month = q.get("month");
  const fixed = staticRange(from, to);
  if (!fixed && (isDay(from) || isDay(to))) {
    const day = (isDay(from) ? from : to)!;
    return { key: "custom", from: isDay(from) ? from : null, to: isDay(to) ? to : null, label: `${isDay(from) ? "From" : "Until"} ${formatDate(day, l.dateFormat)}` };
  }
  const range = fixed ?? parseRange(month ? `m:${month}` : q.get("p") || "all");
  const window = { key: rangeKey(range), ...resolveRange(range, undefined, l.today, l.dateFormat) };
  return from && from === to ? { ...window, label: formatDate(from, l.dateFormat) } : window;
}

export function readFilter(l: Ledger, q: Search): TxFilter {
  const connection = q.get("connection"), provider = q.get("provider");
  const accounts = l.accounts.filter(
    (a) => q.getAll("account").includes(a.id) || a.connection.id === connection || (provider && a.provider === provider),
  );
  const dir = q.get("dir");
  const [by, way] = (q.get("sort") ?? "").split(":");
  const sortBy = SORTS.find((s) => s === by);
  const currency = Number(q.get("c"));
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
    currency: currency || null,
  };
}

const flat = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const TEXT: Record<Exclude<Column, "amount">, (r: TxRow, l: Ledger) => string> = {
  date: (r, l) => `${formatDate(r.day, l.dateFormat)} ${localTime(r.date)} ${r.day} ${MONTHS[Number(r.day.slice(5, 7)) - 1]}`,
  description: (r) => `${r.description ?? ""} ${r.importedDescription ?? ""} ${r.note ?? ""}`,
  category: (r) => r.category ?? "Uncategorised",
  account: (r) => `${r.account} ${r.connection}`,
};

function amountTest(text: string): (r: TxRow) => boolean {
  const code = text.toUpperCase();
  if (/^[A-Z]+$/.test(code)) return (r) => currencyAlpha(r.currency).startsWith(code);
  const sign = /^[-−]/.test(text) ? -1 : text.startsWith("+") ? 1 : 0;
  const figure = text.replace(/[^\d.,]/g, "");
  const starts = [figure.replace(/,/g, ""), figure.replace(/,(\d{0,2})$/, ".$1").replace(/,/g, "")];
  return (r) => {
    const own = Math.abs(fromMinor(r.amount, r.currency)).toFixed(currencyExponent(r.currency));
    return (!sign || Math.sign(r.amount) === sign) && starts.some((s) => own.startsWith(s));
  };
}

function findTest(l: Ledger, find: TxFilter["find"]): (r: TxRow) => boolean {
  const tests = SORTS.filter((c) => find[c]).map((c) => {
    if (c === "amount") return amountTest(find[c]);
    const words = flat(find[c]).split(" ").filter(Boolean);
    return (r: TxRow) => {
      const text = flat(TEXT[c](r, l));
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

export function findTransactions(
  l: Ledger,
  rows: TxRow[],
  f: TxFilter,
  scope: { fallback: number; currency?: number | null; only?: ReadonlySet<string> | null; keepExcluded?: boolean },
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

  const show = f.currency ?? scope.currency ?? (used.size === 1 ? [...used][0] : scope.fallback);
  const edge = (v: number | null) => (v == null ? null : Number(toMinor(v.toFixed(currencyExponent(show)), show)));
  const min = edge(f.min), max = edge(f.max);

  const found: FoundRow[] = [];
  const counts = { accounts: new Map<string, number>(), categories: new Map<string, number>(), marks: new Map<Mark, number>() };
  const count = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  const totals = { transactions: 0, skipped: 0, missing: 0, income: 0, expense: 0, own: new Map<number, Sum>() };
  for (const { row, miss } of near) {
    const value = valueIn(l, l.txById.get(row.id)!, show);
    const size = Math.abs(value ?? row.amount);
    if ((min != null && size < min) || (max != null && size > max)) continue;
    if (!miss || miss === "account") count(counts.accounts, row.accountId);
    if (!miss || miss === "category") count(counts.categories, row.category ?? NO_CATEGORY);
    if (!miss || miss === "mark") for (const m of MARKS) if (HAS[m.value](row)) count(counts.marks, m.value);
    if (miss) continue;

    found.push({ ...row, value });
    totals.transactions++;
    if (!row.moved || (row.excluded && !scope.keepExcluded)) {
      totals.skipped++;
      continue;
    }
    const own = totals.own.get(row.currency) ?? { income: 0, expense: 0 };
    add(own, row.amount);
    totals.own.set(row.currency, own);
    if (value == null) {
      totals.missing++;
      continue;
    }
    add(totals, value);
  }

  const key = (r: FoundRow): string | number =>
    f.sort.by === "date" ? r.date : f.sort.by === "amount" ? (r.value ?? r.amount) : (r[f.sort.by] ?? "").toLowerCase();
  const way = f.sort.dir === "asc" ? 1 : -1;
  found.sort((a, b) => {
    const x = key(a), y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * way || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  });
  return { show, rows: found, counts, totals: { ...totals, own: [...totals.own].map(([currency, s]) => ({ currency, ...s })) } };
}
