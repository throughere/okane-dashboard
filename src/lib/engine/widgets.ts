import { DEFAULT_DATE_FORMAT, formatDate, formatRange, shortWeekday, weekPlace, type DateFormat, type WeekStart } from "#lib/dates.ts";
import { cleanConds, fromGroups, orGroups } from "#lib/filters.ts";
import { HOLDERS, balanceGroup, bankOrAccount } from "#lib/drill.ts";
import { currencyAlpha, isDisplayCurrency } from "#lib/currency.ts";
import { CHARTS } from "#lib/catalog.ts";
import { canLimit, canRun, fit, isPeriod, type Period } from "#lib/choices.ts";
import { addDays, isDay, ymd } from "./clock.ts";
import { converter } from "./fx.ts";
import type { Ledger } from "./ledger.ts";
import { PROVIDER_LABELS } from "./providers.ts";
import { UNCATEGORISED, aggregate, aggregate2, aggregateHeld, totals, isGroupKey, shiftCut, type Filters, type GroupKey } from "./query.ts";

export type ChartKind = "bars" | "stacked" | "line" | "area" | "ranked" | "donut" | "split" | "treemap" | "table" | "stat" | "heatmap";

type Unit = "month" | "year";

export type RangeSpec =
  | { mode: "live"; unit: Unit; n: number }
  | { mode: "todate"; unit: Unit }
  | { mode: "previous"; unit: Unit }
  | { mode: "static"; from: string; to: string }
  | { mode: "month"; month: string }
  | { mode: "all" }
  | { mode: "inherit" };

export type ReportFilters = Pick<Filters, "include" | "exclude" | "direction" | "search">;

export type ReportConfig = {
  v: 1;
  range: RangeSpec;
  compare: "none" | "prev" | "yoy";
  group: GroupKey;
  split?: GroupKey | null;
  metric: "net" | "in" | "out" | "count" | "balance";
  chart: ChartKind;
  sort: { by: "value" | "label" | "date"; dir: "asc" | "desc" };
  limit: number | null;
  cumulative: boolean;
  offset?: { start: number; end: number };
  monthShift?: { start: number; end: number };
  filters: ReportFilters;
  display: { currency: number | null; showValues: boolean; labels?: boolean; single?: boolean };
};

export const GROUP_LABELS: Record<GroupKey, string> = {
  month: "Month", day: "Day", weekday: "Weekday", year: "Year",
  category: "Category", categoryGroup: "Category group", provider: "Bank", account: "Account",
  mcc: "Shop type", description: "Payee", currency: "Currency",
};

export const METRICS = [
  { id: "out", label: "Spending" },
  { id: "in", label: "Income" },
  { id: "net", label: "Net" },
  { id: "count", label: "Transactions" },
  { id: "balance", label: "Balance" },
] as const;

export const shownCurrency = (c: Pick<ReportConfig, "display">, board: number) => c.display.currency ?? board;

export const DEFAULT_RANGE: RangeSpec = { mode: "live", unit: "month", n: 12 };

export const DEFAULT_CONFIG: ReportConfig = {
  v: 1,
  range: DEFAULT_RANGE,
  compare: "none",
  group: "category",
  metric: "out",
  chart: "ranked",
  sort: { by: "value", dir: "desc" },
  limit: 12,
  cumulative: false,
  filters: {},
  display: { currency: null, showValues: true },
};

const MAX_PERIODS = 100;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseRange(v: string): RangeSpec {
  if (v === "all") return { mode: "all" };
  if (v === "ytd") return { mode: "todate", unit: "year" };
  if (v === "mtd") return { mode: "todate", unit: "month" };
  if (v === "lastmonth") return { mode: "previous", unit: "month" };
  if (v === "lastyear") return { mode: "previous", unit: "year" };
  if (v.startsWith("m:") && MONTH_KEY.test(v.slice(2))) return { mode: "month", month: v.slice(2) };
  const m = /^(\d+)(m|y)$/.exec(v);
  const n = m ? Number(m[1]) : 0;
  if (m && n >= 1 && n <= MAX_PERIODS) return { mode: "live", unit: m[2] === "y" ? "year" : "month", n };
  return DEFAULT_RANGE;
}

export function staticRange(from: unknown, to: unknown): RangeSpec | null {
  if (!isDay(from) || !isDay(to)) return null;
  return from <= to ? { mode: "static", from, to } : { mode: "static", from: to, to: from };
}

export function parseRangeSpec(raw: unknown): RangeSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const unit = r.unit === "month" || r.unit === "year" ? r.unit : null;
  switch (r.mode) {
    case "all":
    case "inherit":
      return { mode: r.mode };
    case "todate":
    case "previous":
      return unit ? { mode: r.mode, unit } : null;
    case "live":
      return unit && Number.isInteger(r.n) && (r.n as number) >= 1 && (r.n as number) <= MAX_PERIODS
        ? { mode: "live", unit, n: r.n as number }
        : null;
    case "static":
      return staticRange(r.from, r.to);
    case "month":
      return typeof r.month === "string" && MONTH_KEY.test(r.month) ? { mode: "month", month: r.month } : null;
  }
  return null;
}

export function boardRange(raw: unknown): RangeSpec {
  const r = parseRangeSpec(raw);
  return r && r.mode !== "inherit" ? r : DEFAULT_RANGE;
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

function dayShift(v: unknown) {
  const { start, end } = record(v);
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.max(-366, Math.min(366, Math.trunc(x))) : 0);
  const shift = { start: n(start), end: n(end) };
  return shift.start || shift.end ? shift : undefined;
}

function parseFilters(raw: unknown): ReportFilters {
  const f = record(raw);
  const include = cleanConds(f.include);
  const exclude = cleanConds(f.exclude);
  const out: ReportFilters = {};
  if (include?.length) out.include = include;
  if (exclude?.length) out.exclude = exclude;
  if (f.direction === "in" || f.direction === "out") out.direction = f.direction;
  if (typeof f.search === "string" && f.search.trim()) out.search = f.search;
  return out;
}

export function parseConfig(raw: unknown, base: ReportConfig = DEFAULT_CONFIG): ReportConfig {
  const c = record(raw);
  const sort = record(c.sort);
  const display = record(c.display);
  const limit = c.limit === undefined ? base.limit : Number.isInteger(c.limit) && (c.limit as number) >= 1 ? (c.limit as number) : null;
  const config: ReportConfig = {
    v: 1,
    range: parseRangeSpec(c.range) ?? base.range,
    compare: oneOf(c.compare, ["none", "prev", "yoy"], base.compare),
    group: isGroupKey(c.group) ? c.group : base.group,
    split: isGroupKey(c.split) ? c.split : null,
    metric: oneOf(c.metric, METRICS.map((m) => m.id), base.metric),
    chart: oneOf(c.chart, CHARTS.map((m) => m.id), base.chart),
    sort: {
      by: oneOf(sort.by, ["value", "label", "date"], base.sort.by),
      dir: oneOf(sort.dir, ["asc", "desc"], base.sort.dir),
    },
    limit,
    cumulative: c.cumulative === true,
    filters: parseFilters(c.filters),
    display: {
      currency: typeof display.currency === "number" && isDisplayCurrency(display.currency) ? display.currency : null,
      showValues: display.showValues !== false,
    },
  };
  const offset = dayShift(c.offset);
  if (offset) config.offset = offset;
  const monthShift = dayShift(c.monthShift);
  if (monthShift) config.monthShift = monthShift;
  if (typeof display.labels === "boolean") config.display.labels = display.labels;
  if (typeof display.single === "boolean") config.display.single = display.single;
  return fit(config);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Window = { from: string | null; to: string | null; end?: string; label: string };

export function resolveRange(r: RangeSpec, inherited: RangeSpec | undefined, today: string, format: DateFormat = DEFAULT_DATE_FORMAT): Window {
  if (r.mode === "inherit") return resolveRange(inherited && inherited.mode !== "inherit" ? inherited : DEFAULT_RANGE, undefined, today, format);
  const [y, m] = today.split("-").map(Number);

  switch (r.mode) {
    case "all":
      return { from: null, to: null, label: "All time" };
    case "month": {
      const [ry, rm] = r.month.split("-").map(Number);
      return {
        from: `${r.month}-01`,
        to: ymd(ry, rm + 1, 0),
        label: new Date(Date.UTC(ry, rm - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
      };
    }
    case "static":
      return { from: r.from, to: r.to, label: formatRange(r.from, r.to, format) };
    case "previous":
      return r.unit === "year"
        ? { from: ymd(y - 1, 1, 1), to: ymd(y - 1, 12, 31), label: "Last year" }
        : { from: ymd(y, m - 1, 1), to: ymd(y, m, 0), label: "Last month" };
    case "todate":
      return r.unit === "year"
        ? { from: ymd(y, 1, 1), to: today, end: ymd(y, 12, 31), label: "This year" }
        : { from: ymd(y, m, 1), to: today, end: ymd(y, m + 1, 0), label: "This month" };
    case "live":
      return {
        from: r.unit === "year" ? ymd(y - (r.n - 1), 1, 1) : ymd(y, m - (r.n - 1), 1),
        to: r.unit === "year" ? ymd(y, 12, 31) : ymd(y, m + 1, 0),
        label: r.n === 1 ? `This ${r.unit}` : `Last ${r.n} ${r.unit}s`,
      };
  }
}

export function windowOf(c: Pick<ReportConfig, "range" | "offset">, inherited: RangeSpec | undefined, today: string, format: DateFormat = DEFAULT_DATE_FORMAT): Window {
  const r = resolveRange(c.range, inherited, today, format);
  const s = c.offset?.start ?? 0, e = c.offset?.end ?? 0;
  if (!s && !e) return r;
  const from = r.from && s ? addDays(r.from, s) : r.from;
  const to = r.to && e ? addDays(r.to, e) : r.to;
  const label = from && to
    ? formatRange(from, to, format)
    : from ? `From ${formatDate(from, format)}` : to ? `Until ${formatDate(to, format)}` : r.label;
  return { from, to, end: r.end && addDays(r.end, e), label };
}

export function configFilters(c: ReportConfig, inherited: RangeSpec | undefined, today: string): Filters {
  const range = windowOf(c, inherited, today);
  return {
    include: c.filters.include,
    exclude: c.filters.exclude,
    search: c.filters.search,
    from: range.from,
    to: range.to,
    convertTo: c.metric === "balance" ? null : c.display.currency,
    direction: c.metric === "in" ? "in" : c.metric === "out" ? "out" : c.metric === "balance" ? "all" : (c.filters.direction ?? "all"),
  };
}

type Totals = { income: number; expense: number; net: number; count: number };

export type WidgetData = {
  rows: {
    key: string; label: string; value: number; income: number; expense: number; count: number;
    prev?: number;
  }[];
  series?: { names: string[]; values: Record<string, number[]> };
  trend?: number[];
  totals: Totals | null;
  compare: Totals | null;
  currency: number;
  second?: { currency: number; totals: Totals };
  rangeLabel: string;
  missingRates: boolean;
};

export function prettyKey(group: GroupKey, key: string, format: DateFormat): string {
  if (group === "month") {
    const [y, m] = key.split("-");
    return `${MONTHS[+m - 1]} ${y.slice(2)}`;
  }
  if (group === "day" && isDay(key)) return formatDate(key, format);
  if (group === "weekday" && /^[1-7]$/.test(key)) return shortWeekday(+key);
  if (group === "currency") return currencyAlpha(Number(key));
  if (group === "provider") return PROVIDER_LABELS[key] ?? key;
  if ((group === "category" && !key) || (group === "categoryGroup" && key === UNCATEGORISED)) return "Uncategorised";
  if (group === "categoryGroup" && !key) return "No group";
  if (group === "description" && !key) return "No payee";
  return key;
}

const AXIS = ["bars", "line", "area", "stacked", "heatmap", "stat"];

type Row = WidgetData["rows"][number];

const empty = (key: string, label: string): Row => ({ key, label, value: 0, income: 0, expense: 0, count: 0 });

const KEY_SIZE = { day: 10, month: 7, year: 4 } as const;

function everyPeriod(l: Ledger, rows: Row[], group: Period, range: Window, start = 0): Row[] {
  if (!rows.some((r) => r.value || r.income || r.expense)) return [];
  const size = KEY_SIZE[group];
  const seen = rows.map((r) => r.key).sort();
  const closed = range.to && range.to < l.today;
  const end = [closed ? range.to!.slice(0, size) : addDays(l.today, group === "day" ? 0 : -start).slice(0, size), seen.at(-1)!].sort()[1];
  let from = range.from?.slice(0, size) ?? seen[0];
  if (group === "day" && from < seen[0]) {
    const first = l.txs.reduce((a, t) => (t.day < a ? t.day : a), seen[0]);
    if (first > from) from = first;
  }
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: Row[] = [];
  for (let k = from < seen[0] ? from : seen[0]; k <= end; k = nextKey(k))
    out.push(byKey.get(k) ?? empty(k, prettyKey(group, k, l.dateFormat)));
  return out;
}

function arrange(rows: Row[], c: ReportConfig, weekStart: WeekStart): Row[] {
  const inOrder = isPeriod(c.group) || c.group === "weekday";
  if (inOrder && (AXIS.includes(c.chart) || c.sort.by === "date" || (c.cumulative && canRun(c)))) {
    const place = c.group === "weekday" ? (r: Row) => weekPlace(+r.key, weekStart) : null;
    rows.sort((a, b) => (place ? place(a) - place(b) : a.key.localeCompare(b.key)));
    if (!AXIS.includes(c.chart) && c.sort.dir === "desc" && !(c.cumulative && canRun(c))) rows.reverse();
  } else {
    if (c.sort.by === "label") rows.sort((a, b) => a.label.localeCompare(b.label));
    else rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    if (c.sort.dir === "asc") rows.reverse();
  }
  if (!c.limit || !canLimit(c) || rows.length <= c.limit + 1) return rows;
  const rest = rows.slice(c.limit);
  const sum = (pick: (r: Row) => number) => rest.reduce((a, r) => a + pick(r), 0);
  return [
    ...rows.slice(0, c.limit),
    {
      key: "__other",
      label: `Other (${rest.length})`,
      value: sum((r) => r.value),
      income: sum((r) => r.income),
      expense: sum((r) => r.expense),
      count: sum((r) => r.count),
      prev: rest.some((r) => r.prev !== undefined) ? sum((r) => r.prev ?? 0) : undefined,
    },
  ];
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const yearBefore = (y: number, m: number, d: number) => ymd(y - 1, m, Math.min(d, daysIn(y - 1, m)));

function previousWindow(from: string | null, to: string | null, mode: "prev" | "yoy", today: string) {
  const whole = previousWholeWindow(from, to, mode);
  if (!whole || !from || !to) return whole;
  if (today < from || today >= to) return whole;
  const elapsed = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  const [y, m, d] = today.split("-").map(Number);
  const cut = mode === "yoy" ? yearBefore(y, m, d) : addDays(whole.from, elapsed);
  return { from: whole.from, to: cut < whole.to ? cut : whole.to };
}

function previousWholeWindow(from: string | null, to: string | null, mode: "prev" | "yoy") {
  if (!from || !to) return null;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const wholeMonth = td === daysIn(ty, tm);
  if (mode === "prev" && fd === 1 && wholeMonth) {
    const months = ty * 12 + tm - (fy * 12 + fm) + 1;
    return { from: ymd(fy, fm - months, 1), to: ymd(fy, fm, 0) };
  }
  if (mode === "yoy") return { from: yearBefore(fy, fm, fd), to: yearBefore(ty, tm, wholeMonth ? 31 : td) };
  const span = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  const end = addDays(from, -1);
  return { from: addDays(end, -Math.round(span / 86_400_000)), to: end };
}

export function runReport(l: Ledger, saved: ReportConfig, inherited?: RangeSpec, boardCurrency: number = l.currency): WidgetData {
  const data = report(l, saved, inherited, boardCurrency), second = l.second;
  if (saved.chart !== "stat" || saved.metric === "count" || second == null || second === data.currency) return data;
  const { totals, missingRates } = report(l, { ...saved, display: { ...saved.display, currency: second } }, inherited, second);
  return totals && !missingRates ? { ...data, second: { currency: second, totals } } : data;
}

function report(l: Ledger, saved: ReportConfig, inherited: RangeSpec | undefined, boardCurrency: number): WidgetData {
  const today = l.today;
  const currency = shownCurrency(saved, boardCurrency);
  const config = { ...saved, display: { ...saved.display, currency } };
  const filters = configFilters(config, inherited, today);
  const range = windowOf(config, inherited, today, l.dateFormat);
  if (config.metric === "balance") {
    const data = runBalance(l, config, filters, range, currency);
    if (config.chart !== "stat" || data.rows.length > 2) return data;
    return { ...data, trend: runBalance(l, { ...config, group: "day", chart: "line" }, filters, range, currency).rows.map((r) => r.value) };
  }

  const shift = config.monthShift;
  const prevWindow = config.compare !== "none" ? previousWindow(range.from, range.end ?? range.to, config.compare, range.end && range.to && range.to < today ? range.to : today) : null;
  const buckets = aggregate(l, config.group, filters, shift);
  const shown = shiftCut(config.group, shift);
  const sums = totals(l, filters, shown);
  const prevBuckets = prevWindow && !isPeriod(config.group) ? aggregate(l, config.group, { ...filters, ...prevWindow }, shift) : null;
  const prevSums = prevWindow ? totals(l, { ...filters, ...prevWindow }, shown) : null;
  let missingRates = [...buckets, ...sums, ...(prevBuckets ?? []), ...(prevSums ?? [])].some((b) => b.missing);

  const metricOf = (b: { count: number; income: number; expense: number; total: number }) =>
    config.metric === "count" ? b.count
    : config.metric === "in" ? b.income
    : config.metric === "out" ? b.expense
    : b.total;

  const rowsOf = (group: GroupKey, list: typeof buckets): Row[] => list.map((b) => ({
    key: b.key,
    label: prettyKey(group, b.key, l.dateFormat),
    value: metricOf(b),
    income: b.income,
    expense: b.expense,
    count: b.count,
  }));
  let rows = rowsOf(config.group, buckets);
  if (isPeriod(config.group) && config.chart !== "heatmap") rows = everyPeriod(l, rows, config.group, range, shift?.start);
  else rows = rows.filter((r) => r.value !== 0 || (config.metric === "net" && config.chart === "bars" && !config.display.single && r.income !== 0));
  if (config.group === "weekday" && ["bars", "stacked"].includes(config.chart) && rows.length)
    rows = ["1", "2", "3", "4", "5", "6", "7"].map((key) => rows.find((r) => r.key === key) ?? empty(key, shortWeekday(+key)));

  if (prevBuckets) {
    const before = new Map(prevBuckets.map((b) => [b.key, metricOf(b)]));
    rows = rows.map((r) => ({ ...r, prev: before.get(r.key) ?? 0 }));
  }

  rows = arrange(rows, config, l.weekStart);

  const days = config.chart === "stat" && config.group === "month" && !shift && rows.length < 3;
  const trend = days ? everyPeriod(l, rowsOf("day", aggregate(l, "day", filters)), "day", range).map((r) => r.value) : undefined;

  const running = config.cumulative && canRun(config);
  if (running) {
    let run = 0;
    rows = rows.map((r) => ({ ...r, value: (run += r.value) }));
  }

  let series: WidgetData["series"];
  if (config.split && config.split !== config.group) {
    const split = config.split;
    const cells = aggregate2(l, config.group, split, filters, shift);
    missingRates ||= cells.some((c) => c.missing);
    const size = (c: (typeof cells)[number]) =>
      config.metric === "count" ? c.count
      : config.metric === "in" ? c.income
      : config.metric === "out" ? -c.expense
      : Math.abs(c.total);
    const bySub = new Map<string, number>();
    for (const c of cells) bySub.set(c.sub, (bySub.get(c.sub) ?? 0) + size(c));
    const ranked = [...bySub.entries()].filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const top = ranked.slice(0, ranked.length === 7 ? 7 : 6);
    const names = [...top.map((k) => prettyKey(split, k, l.dateFormat)), ...(ranked.length > top.length ? ["Other"] : [])];
    const values: Record<string, number[]> = {};
    for (const r of rows) values[r.key] = names.map(() => 0);
    for (const c of cells) {
      const row = values[c.key] ?? values.__other;
      if (!row || !size(c)) continue;
      const i = top.indexOf(c.sub);
      row[i === -1 ? names.length - 1 : i] += size(c);
    }
    if (running) rows.slice(1).forEach((r, i) => (values[r.key] = values[r.key].map((v, k) => v + values[rows[i].key][k])));
    series = { names, values };
  }

  const totalsIn = (list: typeof sums | null): Totals | null => {
    const t = list?.find((s) => s.currency === currency);
    return t ? { income: t.income, expense: t.expense, net: t.net, count: t.count } : null;
  };

  return {
    rows,
    series,
    trend,
    totals: totalsIn(sums),
    compare: totalsIn(prevSums),
    currency,
    rangeLabel: range.label,
    missingRates,
  };
}

export function nextKey(key: string) {
  const [y, m = 1, d = 1] = key.split("-").map(Number);
  if (key.length === 4) return String(y + 1);
  if (key.length === 7) return ymd(y, m + 1, 1).slice(0, 7);
  return ymd(y, m, d + 1);
}

export function lastDay(key: string) {
  const [y, m = 12] = key.split("-").map(Number);
  return key.length === 10 ? key : ymd(y, m + 1, 0);
}

function runBalance(l: Ledger, config: ReportConfig, filters: Filters, range: Window, target: number): WidgetData {
  const today = l.today;
  const group = balanceGroup(config.group) as GroupKey;
  const scope: Filters = {
    ...filters,
    from: null,
    include: fromGroups(orGroups(filters.include, bankOrAccount)),
    search: undefined,
    keepExcluded: true,
  };
  const convert = converter(l.fx);
  let missingRates = false;
  const inTarget = (accountId: string, amount: number, day: string) => {
    const v = convert(amount, l.accountById.get(accountId)!.body.currency, target, day);
    if (v == null) missingRates = true;
    return v ?? 0;
  };
  const limit = range.to && range.to < today ? range.to : today;
  const done = (rows: Row[], last: number, first: number | null): WidgetData => ({
    rows: arrange(rows, config, l.weekStart),
    totals: { income: 0, expense: 0, net: last, count: rows.reduce((a, r) => a + r.count, 0) },
    compare: config.compare !== "none" && first !== null ? { income: 0, expense: 0, net: first, count: 0 } : null,
    currency: target,
    rangeLabel: range.label,
    missingRates,
  });
  const cells = aggregateHeld(l, group, scope);
  const flows = aggregate(l, group, { ...scope, from: HOLDERS.includes(group) ? range.from : null, convertTo: target });
  if (flows.some((f) => f.missing)) missingRates = true;

  if (HOLDERS.includes(group)) {
    const rows = new Map<string, Row>();
    for (const c of cells) {
      const r = rows.get(c.key) ?? empty(c.key, prettyKey(group, c.key, l.dateFormat));
      r.value += inTarget(c.sub, c.total, limit);
      rows.set(c.key, r);
    }
    for (const { key, income, expense, count } of flows) Object.assign(rows.get(key)!, { income, expense, count });
    const total = [...rows.values()].reduce((a, r) => a + r.value, 0);
    return done([...rows.values()].filter((r) => r.value !== 0), total, null);
  }

  const size = KEY_SIZE[group as Period];
  const seen = [...new Set(cells.map((c) => c.key))].sort();
  const latest = [today.slice(0, size), seen.at(-1) ?? ""].sort()[1];
  const toKey = range.to?.slice(0, size);
  const endKey = toKey && toKey < latest ? toKey : latest;
  const periods: string[] = [];
  for (let k = seen[0]; k && k <= endKey; k = nextKey(k)) periods.push(k);

  const byKey = Map.groupBy(cells, (c) => c.key);
  const moved = new Map(flows.map((f) => [f.key, f]));
  const held = new Map<string, number>();
  const all = periods.map((key) => {
    const close = lastDay(key) < limit ? lastDay(key) : limit;
    const { income = 0, expense = 0, count = 0 } = moved.get(key) ?? {};
    for (const c of byKey.get(key) ?? []) held.set(c.sub, (held.get(c.sub) ?? 0) + c.total);
    const balance = [...held].reduce((a, [account, v]) => a + inTarget(account, v, close), 0);
    return { key, label: prettyKey(group, key, l.dateFormat), value: balance, income, expense, count };
  });

  const fromKey = range.from?.slice(0, size);
  const start = fromKey ? all.findIndex((r) => r.key >= fromKey) : 0;
  const last = all.at(-1)?.value ?? 0;
  return done(start === -1 ? [] : all.slice(start), last, start > 0 ? all[start - 1].value : start === 0 ? 0 : last);
}
