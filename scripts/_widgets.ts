import { CHARTS, WIDTHS, rangeKey } from "#lib/catalog.ts";
import { canCompare, canDraw, canLimit, canRun, canSort, canSplit, groupsFor, isPaired, splitsFor } from "#lib/choices.ts";
import { currencyAlpha } from "#lib/currency.ts";
import { GROUPS, METRICS, pages, parseRange, staticRange, type GroupKey, type RangeSpec, type ReportConfig } from "#lib/engine/index.ts";
import { fromGroups, orGroups, type FilterCond, type FilterField } from "#lib/filters.ts";
import { UsageError } from "./_cli.ts";

type Words = Record<string, string>;
type Values = Record<string, any>;

const CHART: Words = Object.fromEntries(CHARTS.map((c) => [c.label.toLowerCase(), c.id]));
const SHOW: Words = Object.fromEntries(METRICS.map((m) => [m.label.toLowerCase(), m.id]));
const COMPARE: Words = { none: "none", previous: "prev", year: "yoy" };
const SORT: Words = { biggest: "value:desc", smallest: "value:asc", "a-z": "label:desc", "z-a": "label:asc", oldest: "date:asc", newest: "date:desc" };
const PERIOD: Words = { dashboard: "inherit", "this-month": "1m", "last-month": "lastmonth", "this-year": "ytd", "last-year": "lastyear", all: "all" };
const FIELD: Record<string, FilterField> = { category: "category", group: "categoryGroup", bank: "provider", account: "account" };
const NAMES: Words = { description: "payee", provider: "bank", categoryGroup: "group" };
const GROUP: Words = Object.fromEntries(Object.keys(GROUPS).map((k) => [NAMES[k] ?? k, k]));
const WIDTH: Words = Object.fromEntries(WIDTHS.map((x) => [x.label.toLowerCase().replace(" ", "-"), String(x.w)]));

export const CHART_WORDS = Object.keys(CHART);
export const SHOW_WORDS = Object.keys(SHOW);
export const SORT_WORDS = Object.keys(SORT);
export const WIDTH_WORDS = Object.keys(WIDTH);

const text = { type: "string" } as const;
const PERIOD_OPTIONS = { period: text, from: text, to: text };

export const BOARD_OPTIONS = { ...PERIOD_OPTIONS, currency: text };

export const WIDGET_OPTIONS = {
  ...BOARD_OPTIONS, chart: text, show: text, by: text, split: text, compare: text, sort: text, limit: text,
  "running-total": text, amounts: text, columns: text, shift: text, "month-shift": text, search: text,
  only: { type: "string", multiple: true }, except: { type: "string", multiple: true },
} as const;

const wordOf = (words: Words, value: string) => Object.keys(words).find((k) => words[k] === value) ?? value;

function read(words: Words, value: string, option: string) {
  const key = value.trim().toLowerCase();
  if (!Object.hasOwn(words, key)) throw new UsageError(`--${option} can be ${Object.keys(words).join(", ")}`);
  return words[key];
}

export const widthFrom = (v: string | undefined) => (v === undefined ? undefined : Number(read(WIDTH, v, "width")));
export const widthWord = (w: number) => wordOf(WIDTH, String(w));

export function periodOf(v: Values, board = false): RangeSpec | undefined {
  if (v.from !== undefined || v.to !== undefined) {
    if (v.period !== undefined) throw new UsageError("Choose --period or --from and --to, not both");
    return staticRange(v.from, v.to) ?? (() => { throw new UsageError("--from and --to need dates like 2026-12-01"); })();
  }
  if (v.period === undefined) return undefined;
  const typed = v.period.trim().toLowerCase();
  if (typed === "dashboard" && !board) return { mode: "inherit" };
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(typed)) return { mode: "month", month: typed };
  const n = /^(\d+)[my]$/.exec(typed)?.[1];
  if (typed !== "dashboard" && (Object.hasOwn(PERIOD, typed) || (n && +n >= 1 && +n <= 100))) return parseRange(PERIOD[typed] ?? typed);
  throw new UsageError(`--period can be ${Object.keys(PERIOD).filter((p) => !board || p !== "dashboard").join(", ")}, 12m, 2y or 2026-11`);
}

export function periodWord(r: RangeSpec): string {
  if (r.mode === "static") return `${r.from} – ${r.to}`;
  return r.mode === "month" ? r.month : wordOf(PERIOD, rangeKey(r));
}

const shiftText = (s: { start: number; end: number } | undefined) => (s ? `${s.start},${s.end}` : null);

function shiftOf(v: string, option: string): [string, string] {
  const [, start, end] = /^\s*([+-]?\d{1,3})\s*,\s*([+-]?\d{1,3})\s*$/.exec(v.replaceAll("−", "-")) ?? [];
  if (!start || Math.abs(+start) > 366 || Math.abs(+end) > 366) throw new UsageError(`--${option} needs days for the start and the end, like -5,-5`);
  return [String(+start), String(+end)];
}

function filterOf(list: string[], option: "only" | "except", valuesOf: (field: FilterField, name: string) => string[]) {
  const groups: FilterCond[][] = [];
  for (const one of list.filter((x) => x.trim())) {
    const [, join, word = "", name = ""] = /^\s*(?:(and|or)\s+)?(\S+)\s+(.+?)\s*$/i.exec(one) ?? [];
    const field = Object.hasOwn(FIELD, word.toLowerCase()) ? FIELD[word.toLowerCase()] : null;
    if (!field) throw new UsageError(`--${option} needs category, group, bank or account and a name. For example: --${option} "category Groceries"`);
    const values = valuesOf(field, name), last = groups.at(-1), or = join?.toLowerCase() === "or";
    const alone = option === "except" && !join ? groups.find((g) => g.length === 1 && g[0].field === field)?.[0] : undefined;
    const same = or ? undefined : option === "only" || join ? last?.find((c) => c.field === field) : last?.at(-1)?.field === field ? last.at(-1) : alone;
    if (same) same.values = [...new Set([...same.values, ...values])];
    else if (last && !or && (join || option === "only")) last.push({ field, values });
    else groups.push([{ field, values }]);
  }
  return JSON.stringify(fromGroups(groups));
}

export function widgetConfig(
  v: Values,
  base: ReportConfig,
  o: { valuesOf: (field: FilterField, name: string) => string[]; currency: (alpha: string) => number; yesNo: (v: string, name: string) => boolean },
): ReportConfig {
  const q = new URLSearchParams();
  const flag = (option: string, key: string) => v[option] !== undefined && q.set(key, o.yesNo(v[option], option) ? "1" : "0");
  if (v.chart !== undefined) q.set("chart", read(CHART, v.chart, "chart"));
  if (v.show !== undefined) q.set("metric", read(SHOW, v.show, "show"));
  if (v.by !== undefined) q.set("group", read(GROUP, v.by, "by"));
  if (v.split !== undefined) q.set("split", v.split === "" || v.split === "none" ? "" : read(GROUP, v.split, "split"));
  if (v.compare !== undefined) q.set("compare", read(COMPARE, v.compare, "compare"));
  if (v.currency !== undefined) q.set("currency", v.currency === "dashboard" ? "" : String(o.currency(v.currency)));
  if (v.search !== undefined) q.set("q", v.search);
  if (v.limit !== undefined) {
    if (v.limit !== "all" && !/^[1-9]\d{0,3}$/.test(v.limit)) throw new UsageError("--limit needs a whole number from 1, or all");
    q.set("limit", v.limit === "all" ? "" : v.limit);
  }
  if (v.sort !== undefined) {
    const [by, dir] = read(SORT, v.sort, "sort").split(":");
    q.set("sortBy", by);
    q.set("sortDir", dir);
  }
  if (v.columns !== undefined) q.set("single", read({ both: "0", net: "1" }, v.columns, "columns"));
  flag("running-total", "cum");
  flag("amounts", "labels");
  for (const [option, start, end] of [["shift", "offS", "offE"], ["month-shift", "mS", "mE"]]) {
    if (v[option] === undefined) continue;
    const [s, e] = shiftOf(v[option], option);
    q.set(start, s);
    q.set(end, e);
  }
  if (v.only) q.set("inc", filterOf(v.only, "only", o.valuesOf));
  if (v.except) q.set("exc", filterOf(v.except, "except", o.valuesOf));

  const c = pages.configFromUrl(q, { ...base, range: periodOf(v) ?? base.range });
  check(v, q, c);
  return c;
}

function check(v: Values, q: URLSearchParams, c: ReportConfig) {
  const chart = wordOf(CHART, c.chart), shown = wordOf(SHOW, c.metric);
  const no = (option: string, hint = "") => { throw new UsageError(`--${option} ${v[option]} doesn’t work with ${shown} as ${chart}${hint}`); };
  const words = (keys: readonly string[]) => `. Choose from ${keys.map((k) => wordOf(GROUP, k)).join(", ")}`;
  const lost = (key: string, now: string | null | undefined) => q.has(key) && q.get(key) !== (now ?? "");
  if (lost("chart", c.chart))
    throw new UsageError(`${shown} can’t be shown as ${v.chart}. Choose from ${CHARTS.filter((x) => canDraw(c.metric, x.id)).map((x) => x.label.toLowerCase()).join(", ")}`);
  if (lost("group", c.group)) no("by", c.split === q.get("group") ? `. Use --by month --split ${v.by}` : words(groupsFor(c.metric, c.chart)));
  if (q.get("split") ? lost("split", c.split) : lost("split", c.split) && c.chart !== "area") no("split", canSplit(c) ? words(splitsFor(c.group)) : "");
  if (lost("compare", c.compare) || (q.get("compare") === "yoy" && c.metric === "balance")) no("compare");
  if (lost("sortBy", c.sort.by) || lost("sortDir", c.sort.dir) || (q.has("sortBy") && !canSort(c))) no("sort");
  if (q.get("limit") && !canLimit(c)) no("limit");
  if (q.get("cum") === "1" && !canRun(c)) no("running-total");
  if (q.get("single") === "1" && !(c.chart === "bars" && c.metric === "net")) no("columns");
  if (q.get("labels") === "1" && !(c.chart === "stacked" || (c.chart === "bars" && !isPaired(c)))) no("amounts");
  if (q.has("mS") && c.monthShift && (c.metric === "balance" || c.chart === "stat" || (c.group !== "month" && c.group !== "year"))) no("month-shift");
  if (c.metric === "balance") {
    const other = orGroups(q.has("inc") ? c.filters.include : []).flat().some((x) => x.field !== "provider" && x.field !== "account");
    if (other || q.get("q")) throw new UsageError("A balance can only be narrowed by bank or account");
  }
}

export function widgetWords(c: ReportConfig, nameOf: (field: FilterField, value: string) => string) {
  const filters = (conds: FilterCond[] | undefined, usual: "and" | "or") =>
    orGroups(conds).flatMap((group, g) => group.flatMap((x, i) => x.values.map((value, n) => {
      const join = n || (!g && !i) ? null : i ? "and" : "or";
      return `${join && (join !== usual || usual === "or") ? `${join} ` : ""}${wordOf(FIELD, x.field)} ${nameOf(x.field, value)}`;
    })));
  return {
    chart: wordOf(CHART, c.chart),
    show: wordOf(SHOW, c.metric),
    by: c.chart === "stat" ? null : wordOf(GROUP, c.group),
    split: c.split ? wordOf(GROUP, c.split as GroupKey) : null,
    period: periodWord(c.range),
    compare: canCompare(c) && c.compare !== "none" ? wordOf(COMPARE, c.compare) : null,
    sort: canSort(c) ? wordOf(SORT, `${c.sort.by}:${c.sort.dir}`) : null,
    limit: canLimit(c) ? c.limit : null,
    "running-total": c.cumulative || null,
    columns: isPaired(c) ? "both" : c.chart === "bars" && c.metric === "net" ? "net" : null,
    amounts: c.display.labels || null,
    shift: shiftText(c.offset),
    "month-shift": shiftText(c.monthShift),
    currency: c.display.currency ? currencyAlpha(c.display.currency) : "dashboard",
    search: c.filters.search ?? null,
    only: filters(c.filters.include, "and"),
    except: filters(c.filters.exclude, "or"),
  };
}
