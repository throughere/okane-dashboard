import { EUR, USD, displayChoices, isDisplayCurrency } from "#lib/currency.ts";
import { STARTERS, chartWidth, rangeKey, type Starter } from "#lib/catalog.ts";
import { canRun, isPaired, isPeriod, sortFor } from "#lib/choices.ts";
import { parseDrill, splitDrill } from "#lib/drill.ts";
import { FIELDS, OPS } from "#lib/rules/match.ts";
import { local, minusMonths, pgStamp, ymd } from "./clock.ts";
import { converter, rateHistory } from "./fx.ts";
import { buildLedger, ruleName, type Ledger, type LedgerOptions } from "./ledger.ts";
import { isMirror } from "./mirrors.ts";
import type { Store } from "./model.ts";
import { accountDetails as detailsOf, accountFlows } from "./flows.ts";
import { accountTotals, drillIds, facets } from "./query.ts";
import { findTransactions, readFilter, type TxFilter, type TxRow } from "./search.ts";
import { listAssets, purchaseOptions } from "./assets.ts";
import { listRegular } from "./regular.ts";
import { categoryTree, listCategories } from "./categories.ts";
import { cashConnection, listTransactions, manualAccounts, MANUAL_PROVIDER } from "./transactions.ts";
import { PROVIDERS, PROVIDER_LABELS } from "./providers.ts";
import { boardCurrency, dashboardsShowing, getDashboard, getWidget, listDashboards, listLibrary, listPlacements } from "./boards.ts";
import {
  DEFAULT_CONFIG, DEFAULT_RANGE, GROUP_LABELS, METRICS, boardRange, parseConfig, parseRange, resolveRange, runReport, staticRange, windowOf,
  type RangeSpec, type ReportConfig,
} from "./widgets.ts";

export { PROVIDERS, PROVIDER_LABELS };

export type Params = {
  id?: string;
  search?: Search;
  user?: unknown;
  sidebarState?: string;
};

export class Redirect {
  constructor(public status: number, public location: string) {}
}

export type Source = Store | Ledger;

const ledgerOf = (s: Source, opts?: LedgerOptions): Ledger => ("txs" in s ? s : buildLedger(s, opts));
export type Search = Pick<URLSearchParams, "get" | "has" | "getAll" | "keys">;

const searchOf = (p: Params) => p.search ?? new URLSearchParams();

export const currencyChoices = (l: Ledger, ...also: number[]) =>
  displayChoices(l.second == null ? [l.currency] : [l.currency, l.second], [...l.accounts.map((a) => a.body.currency), ...l.assets.map((a) => a.body.currency), ...also]);

function withSecond<S extends number | null, T extends { missingRates: boolean }>(l: Ledger, show: S, page: (show: NoInfer<S> | number) => T) {
  const second = show == null || l.second == null || l.second === show ? null : page(l.second);
  return { ...page(show), second: second?.missingRates ? null : second };
}

export function layout(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  return {
    sidebarOpen: p.sidebarState === undefined ? null : p.sidebarState === "true",
    user: p.user ?? null,
    dashboards: listDashboards(l).map((b) => ({ id: b.id, name: b.body.name })),
  };
}

export function home(s: Source): never {
  const [first] = listDashboards(ledgerOf(s));
  throw new Redirect(307, `/d/${first?.id ?? ""}`);
}

function toAdd(net: number, income: number, expense: number) {
  const rest = net - income;
  return expense && rest <= 0 ? { income, expense: rest } : { income: net - expense, expense };
}

export function accounts(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const q = searchOf(p);
  const asked = Number(q.get("c"));
  const show = isDisplayCurrency(asked) ? asked : l.currency;
  const range = staticRange(q.get("from"), q.get("to")) ?? parseRange(q.get("p") || "all");
  const { from, to, label } = resolveRange(range, undefined, l.today, l.dateFormat);
  const convert = converter(l.fx);
  const sums = accountTotals(l);
  const { steps, by, until } = accountFlows(l, { from, to });
  const pageIn = (show: number) => {
    const accounts = l.accounts
      .map((a) => {
        const t = sums.get(a.id);
        const own = { net: t?.net ?? 0, income: t?.income ?? 0, expense: t?.expense ?? 0 };
        const flow = by.get(a.id)!;
        const known = Object.values(own).every((v) => v === 0) || convert(1, a.body.currency, show, null) != null;
        const inShown = (v: number) => (known && v ? convert(v, a.body.currency, show, null)! : v);
        const opening = inShown(flow.opening), net = inShown(flow.balance);
        return {
          id: a.id,
          externalId: a.body.externalId,
          title: a.body.title,
          type: a.body.type,
          currency: a.body.currency,
          provider: a.provider,
          connectionId: a.connection.id,
          connectionLabel: a.connection.body.label,
          transactions: t?.transactions ?? 0,
          ...own,
          shown: {
            currency: known ? show : a.body.currency,
            opening,
            net,
            own: { opening: flow.opening, net: flow.balance },
            lastAt: flow.lastAt == null ? null : pgStamp(flow.lastAt),
            transactions: flow.transactions,
            ...toAdd(net - opening, inShown(flow.income), inShown(flow.expense)),
            steps: flow.steps.map((x) => ({ transactions: x.transactions, income: inShown(x.income), expense: inShown(x.expense), balance: inShown(x.balance) })),
          },
          firstAt: t?.firstAt == null ? null : pgStamp(t.firstAt),
          lastAt: t?.lastAt == null ? null : pgStamp(t.lastAt),
          isCash: a.provider === MANUAL_PROVIDER,
        };
      })
      .sort((a, b) => b.transactions - a.transactions || (a.title ?? "").localeCompare(b.title ?? ""));
    return { accounts, missingRates: accounts.some((a) => a.shown.currency !== show) };
  };
  return {
    show,
    ...withSecond(l, show, pageIn),
    period: { key: rangeKey(range), from, to, until, label, steps },
    currencies: currencyChoices(l, show),
    cashConnectionId: cashConnection(l)?.id ?? null,
  };
}

export const accountDetails = (s: Source, accountId: string | null, currency: number, span: { from: string | null; to: string | null }) =>
  detailsOf(ledgerOf(s), accountId, currency, span);

export const transactionRows = (s: Source) => listTransactions(ledgerOf(s));

export function transactions(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const q = searchOf(p);
  const spec = parseDrill(q.get("d"));
  const hit = spec ? drillIds(l, splitDrill(spec).spec) : null;
  const filter = readFilter(l, q);
  const used = new Map<string, number>();
  for (const t of l.txs) used.set(t.account.id, (used.get(t.account.id) ?? 0) + 1);
  const count = (accounts: { id: string }[]) => accounts.reduce((n, a) => n + (used.get(a.id) ?? 0), 0);
  const connections = l.connections
    .map((c) => ({
      id: c.id,
      label: c.body.label,
      provider: c.body.provider,
      accounts: l.accounts
        .filter((a) => a.connection.id === c.id && used.has(a.id))
        .map((a) => ({ id: a.id, label: a.label, currency: a.body.currency }))
        .sort((a, b) => count([b]) - count([a]) || a.label.localeCompare(b.label)),
    }))
    .filter((c) => c.accounts.length)
    .sort((a, b) => count(b.accounts) - count(a.accounts));
  const fallback = l.currency;
  return {
    filter,
    fallback,
    currencies: currencyChoices(l, fallback, ...(filter.currency ? [filter.currency] : [])),
    connections,
    manualAccounts: manualAccounts(l),
    categories: listCategories(l),
    drill: spec && hit ? { label: spec.label, currency: hit.currency, ids: new Set(hit.ids), balance: spec.counted === false } : null,
  };
}

export function searchTransactions(s: Source, rows: TxRow[], page: ReturnType<typeof transactions>, filter: TxFilter = page.filter) {
  return findTransactions(ledgerOf(s), rows, filter, {
    fallback: page.fallback, currency: page.drill?.currency, only: page.drill?.ids, balance: page.drill?.balance,
  });
}

export function things(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const asked = Number(searchOf(p).get("c"));
  const show = isDisplayCurrency(asked) ? asked : l.currency;
  return { show, ...withSecond(l, show, (to) => listAssets(l, to)), purchases: purchaseOptions(l), currencies: currencyChoices(l, show) };
}

export function regular(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const asked = Number(searchOf(p).get("c"));
  const show = isDisplayCurrency(asked) ? asked : l.currency;
  return { show, ...withSecond(l, show, (to) => listRegular(l, to)), currencies: currencyChoices(l, show) };
}

export function rateUnit(rate: number | null | undefined): number {
  let unit = 1;
  while (rate != null && rate > 0 && rate * unit < 0.1 && unit < 1e6) unit *= 100;
  return unit;
}

const PERIODS = { "1m": 1, "3m": 3, "1y": 12, "5y": 60, all: 0 } as const;
type Period = keyof typeof PERIODS;
type DayRate = { day: string; rate: number };

const isWeekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

export function rates(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const q = searchOf(p);
  const asked = (key: string) => [Number(q.get(key))].find(isDisplayCurrency);
  const base = asked("to") ?? l.currency;
  const quote = [asked("c"), l.second, USD, EUR].find((c) => c && c !== base)!;
  const raw = q.get("p") ?? "";
  const period: Period = Object.hasOwn(PERIODS, raw) ? (raw as Period) : "1y";
  const months = PERIODS[period];

  const all: DayRate[] = rateHistory(l.fx, quote, base);
  const recent = all.slice(-90).filter((r) => !isWeekend(r.day));
  const latest = recent.at(-1) ?? all.at(-1) ?? null;
  const previous = recent.at(-2) ?? null;
  const unit = rateUnit(latest?.rate);

  const from = months ? new Date(minusMonths(l.now, months)).toISOString().slice(0, 10) : "0000-01-01";
  const series = all.filter((r) => r.day >= from);

  let stats: { high: DayRate; low: DayRate; average: number } | null = null;
  if (series.length) {
    let high = series[0], low = series[0], sum = 0;
    for (const r of series) {
      if (r.rate > high.rate) high = r;
      if (r.rate < low.rate) low = r;
      sum += r.rate;
    }
    stats = { high, low, average: sum / series.length };
  }

  const table = recent.map((r, i) => ({ day: r.day, rate: r.rate, before: i ? recent[i - 1].rate : null })).reverse();

  return { quote, base, currencies: currencyChoices(l), period, unit, latest, previous, series, stats, table };
}

export function rules(s: Source) {
  const l = ledgerOf(s);
  const f = facets(l);
  const byRule = new Map<string, number>();
  let none = 0;
  for (const t of l.txs) {
    for (const id of t.rule?.ruleIds ?? []) byRule.set(id, (byRule.get(id) ?? 0) + 1);
    if (t.category == null) none++;
  }
  return {
    fields: FIELDS,
    ops: OPS,
    categories: listCategories(l),
    providers: f.providers,
    rules: l.rules.map((r) => ({
      id: r.id,
      name: ruleName(r),
      typedName: r.body.name,
      priority: r.body.priority,
      enabled: r.body.enabled,
      conditions: r.body.conditions ?? [],
      match: r.body.match,
      set_category: r.body.setCategory,
      set_description: r.body.setDescription,
      set_excluded: r.body.setExcluded,
      created_at: new Date(r.body.createdAt).toISOString(),
      matched: byRule.get(r.id) ?? 0,
    })),
    unmatched: none,
  };
}

export function categories(s: Source) {
  return { tree: categoryTree(ledgerOf(s)) };
}

type Figures = {
  currency: number; transactions: number; income: number; expense: number; net: number;
  firstAt: number | null; lastAt: number | null; importedAt: string | null;
};

const newest = (a: string | null | undefined, b: string | null | undefined) => (a && b ? (a > b ? a : b) : (a ?? b ?? null));

function sumUp(list: Figures[], main: number) {
  const money = new Map<number, { currency: number; income: number; expense: number; net: number }>();
  let transactions = 0;
  let firstAt: number | null = null;
  let lastAt: number | null = null;
  let importedAt: string | null = null;
  const used = list.some((a) => a.transactions);
  for (const a of list) {
    transactions += a.transactions;
    if (a.firstAt != null && (firstAt == null || a.firstAt < firstAt)) firstAt = a.firstAt;
    if (a.lastAt != null && (lastAt == null || a.lastAt > lastAt)) lastAt = a.lastAt;
    importedAt = newest(importedAt, a.importedAt);
    if (used && !a.transactions) continue;
    const m = money.get(a.currency) ?? { currency: a.currency, income: 0, expense: 0, net: 0 };
    money.set(a.currency, { ...m, income: m.income + a.income, expense: m.expense + a.expense, net: m.net + a.net });
  }
  return {
    transactions,
    firstAt: firstAt == null ? null : pgStamp(firstAt),
    lastAt: lastAt == null ? null : pgStamp(lastAt),
    importedAt,
    money: [...money.values()].sort((a, b) => Number(b.currency === main) - Number(a.currency === main) || a.currency - b.currency),
  };
}

export const SEPARATE = "separate";

export function connections(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const asked = searchOf(p).get("c");
  const chosen = isDisplayCurrency(Number(asked)) ? Number(asked) : l.currency;
  const show = asked === SEPARATE ? null : chosen;
  const convert = converter(l.fx);
  const totals = accountTotals(l);
  const pending = new Map<string, number>();
  for (const t of l.txs) {
    if (t.status === "pending") for (const id of [t.account.id, t.account.connection.id]) pending.set(id, (pending.get(id) ?? 0) + 1);
  }
  const figuresIn = (show: number | null) => {
    let missingRates = false;
    const figures = new Map(l.accounts.map((a) => {
      const { currency, externalId, lastSyncedAt } = a.body;
      const t = totals.get(a.id) ?? { transactions: 0, income: 0, expense: 0, net: 0, firstAt: null, lastAt: null, importedAt: null };
      const known = show != null && ((!t.income && !t.expense) || convert(1, currency, show, null) != null);
      if (show != null && !known) missingRates = true;
      const inShown = (v: number) => (known && v ? convert(v, currency, show, null)! : v);
      return [a.id, {
        ...t,
        currency: known ? show : currency,
        ...toAdd(inShown(t.net), inShown(t.income), inShown(t.expense)),
        net: inShown(t.net),
        own: known && show !== currency && t.net ? { currency, net: t.net } : null,
        importedAt: isMirror(externalId) ? null : newest(lastSyncedAt, t.importedAt),
      }];
    }));
    return { figures, missingRates };
  };
  const { figures, missingRates, second } = withSecond(l, show, figuresIn);
  const list = l.connections
    .map((c) => {
      const accounts = l.accounts.filter((a) => a.connection.id === c.id);
      const sum = sumUp(accounts.map((a) => figures.get(a.id)!), l.currency);
      return {
        id: c.id,
        provider: c.body.provider,
        label: c.body.label,
        accounts: accounts
          .map((a) => ({ id: a.id, label: a.label, currency: a.body.currency, own: figures.get(a.id)!.own, pending: pending.get(a.id) ?? 0, ...sumUp([figures.get(a.id)!], l.currency) }))
          .sort((a, b) => b.transactions - a.transactions || a.label.localeCompare(b.label)),
        currencies: [...new Set(accounts.map((a) => a.body.currency))].sort((a, b) => a - b),
        ...sum,
        importedAt: newest(c.body.lastSyncedAt, sum.importedAt),
        pending: pending.get(c.id) ?? 0,
        deletable: c.body.provider !== MANUAL_PROVIDER,
      };
    })
    .filter((c) => c.deletable || c.accounts.length)
    .sort((a, b) => b.transactions - a.transactions);
  const total = sumUp([...figures.values()], l.currency);
  return {
    show,
    currencies: currencyChoices(l, chosen),
    missingRates,
    providers: PROVIDERS,
    connections: list,
    total: { ...total, second: second && sumUp([...second.figures.values()], l.currency).money[0], importedAt: list.reduce((at, c) => newest(at, c.importedAt), total.importedAt) },
  };
}

const EVERY: Partial<Record<string, string>> = { day: "daily", month: "monthly", year: "yearly" };

const describe = (c: ReportConfig) => `${whatOf(c)}${c.cumulative && canRun(c) ? ", running total" : ""}`;

function whatOf(c: ReportConfig) {
  const by = GROUP_LABELS[c.group].toLowerCase();
  const what = isPaired(c) ? "Income vs spending" : METRICS.find((m) => m.id === c.metric)!.label;
  if (c.chart === "stat") return what;
  if (c.metric === "balance" && isPeriod(c.group)) return `${what} over time`;
  if (c.chart === "heatmap" && c.group === "day") return `${what} calendar`;
  if (!c.split) return `${what} by ${by}`;
  const parts = GROUP_LABELS[c.split].toLowerCase();
  return EVERY[c.group] ? `${what} by ${parts}, ${EVERY[c.group]}` : `${what} by ${by} and ${parts}`;
}

export function widgets(s: Source) {
  const l = ledgerOf(s);
  const boards = listDashboards(l);
  return {
    rangeLabel: resolveRange({ mode: "inherit" }, undefined, l.today, l.dateFormat).label,
    groupLabels: GROUP_LABELS as Record<string, string>,
    metricLabels: metricLabels(),
    widgets: listLibrary(l).map((w) => ({
      id: w.id,
      name: w.name,
      config: w.config,
      on: w.on,
      updatedAt: new Date(w.updatedAt).toISOString(),
      summary: describe(w.config),
      data: runReport(l, w.config, undefined, boardCurrency(l, boards.find((b) => b.id === w.on[0]?.id) ?? boards[0])),
    })),
    boards: boards.map((b) => ({ id: b.id, name: b.body.name })),
  };
}

const metricLabels = () => Object.fromEntries(METRICS.map((m) => [m.id, m.label])) as Record<string, string>;

export function dashboard(s: Source, p: Params) {
  const l = ledgerOf(s);
  const q = searchOf(p);
  const boards = listDashboards(l);
  const board = getDashboard(l, p.id ?? "");
  if (!board) throw new Redirect(307, `/d/${boards[0]?.id ?? ""}`);

  const urlRange = q.get("range");
  const inherited: RangeSpec = staticRange(q.get("from"), q.get("to")) ?? (urlRange ? parseRange(urlRange) : boardRange(board.body.range));

  const currency = boardCurrency(l, board);
  const placements = listPlacements(l, board.id);
  const library = listLibrary(l);
  const on = new Map(library.map((w) => [w.id, w.on]));
  const widgets = placements.map((pl) => ({
    id: pl.id,
    widgetId: pl.widgetId,
    name: pl.name,
    w: pl.w,
    on: on.get(pl.widgetId) ?? [],
    config: pl.config,
    pinned: pl.config.range.mode !== "inherit" || !!pl.config.offset,
    data: runReport(l, pl.config, inherited, currency),
    window: windowOf(pl.config, inherited, l.today, l.dateFormat),
  }));

  const here = new Set(placements.map((pl) => pl.widgetId));
  return {
    boards: boards.map((b) => ({ id: b.id, name: b.body.name })),
    board: { id: board.id, name: board.body.name, currency },
    currencies: currencyChoices(l, currency),
    inherited,
    rangeLabel: resolveRange(inherited, undefined, l.today, l.dateFormat).label,
    widgets,
    groupLabels: GROUP_LABELS as Record<string, string>,
    metricLabels: metricLabels(),
    library: library
      .filter((w) => !here.has(w.id))
      .map((w) => ({ id: w.id, name: w.name, chart: w.config.chart })),
  };
}

export function configFromUrl(search: Search, base: ReportConfig): ReportConfig {
  const p = search;
  const has = (k: string) => p.has(k);
  const val = (k: string) => p.get(k) ?? "";
  const json = (k: string, fallback: unknown) => {
    if (!has(k)) return fallback;
    try {
      return JSON.parse(val(k) || "[]");
    } catch {
      return fallback;
    }
  };
  const shift = (start: string, end: string, fallback: ReportConfig["offset"]) =>
    has(start) || has(end) ? { start: Number(val(start)), end: Number(val(end)) } : fallback;

  let range: RangeSpec = base.range;
  if (val("from") && val("to")) range = staticRange(val("from"), val("to")) ?? base.range;
  else if (val("range") === "inherit") range = { mode: "inherit" };
  else if (val("range")) range = parseRange(val("range"));

  const config = parseConfig(
    {
      ...base,
      range,
      group: val("group") || base.group,
      split: has("split") ? val("split") || null : (base.split ?? null),
      metric: val("metric") || base.metric,
      chart: val("chart") || base.chart,
      compare: has("compare") ? val("compare") || "none" : base.compare,
      cumulative: has("cum") ? val("cum") === "1" : base.cumulative,
      offset: shift("offS", "offE", base.offset),
      monthShift: shift("mS", "mE", base.monthShift),
      limit: has("limit") ? Number(val("limit")) || null : base.limit,
      sort: { by: val("sortBy") || base.sort.by, dir: val("sortDir") || base.sort.dir },
      display: {
        ...base.display,
        currency: has("currency") ? Number(val("currency")) || null : base.display.currency,
        labels: has("labels") ? val("labels") === "1" : base.display.labels,
        single: has("single") ? val("single") === "1" : base.display.single,
      },
      filters: {
        ...base.filters,
        include: json("inc", base.filters.include),
        exclude: json("exc", base.filters.exclude),
        search: has("q") ? val("q") : base.filters.search,
      },
    },
    base,
  );
  return val("sortBy") || isPeriod(config.group) === isPeriod(base.group) ? config : { ...config, sort: sortFor(config.group) };
}

function boardOf(l: Ledger, q: Search) {
  const board = getDashboard(l, q.get("on") ?? "") ?? listDashboards(l)[0];
  return { board, inherited: boardRange(board?.body.range), currency: boardCurrency(l, board) };
}

function blank(l: Ledger, board: { id: string } | undefined): ReportConfig {
  const siblings = board ? listPlacements(l, board.id) : [];
  const exclude = siblings.map((w) => w.config.filters.exclude).find((x) => x?.length);
  return { ...DEFAULT_CONFIG, range: { mode: "inherit" }, filters: exclude ? { exclude } : {} };
}

const withoutGroups = (s: Starter): Starter => ({
  ...s,
  title: s.params.split ? "Spending by month" : s.title,
  params: Object.fromEntries(Object.entries(s.params).map(([k, v]) => [k, v === "categoryGroup" ? "category" : v])),
});

export function builder(s: Source, p: Params = {}) {
  const l = ledgerOf(s);
  const { board, currency } = boardOf(l, searchOf(p));
  const base = blank(l, board);
  const since = windowOf({ range: DEFAULT_RANGE }, undefined, l.today).from!;
  const recent = l.txs.some((t) => t.day >= since) ? "12m" : "all";
  const starters = l.groups.length ? STARTERS : STARTERS.map(withoutGroups);
  return {
    empty: !l.txs.length,
    starters: starters.map(({ title, name = title, params, preview }) => {
      const config = configFromUrl(new URLSearchParams({ range: recent, ...params, limit: "0", ...preview }), base);
      return { title, params: { ...params, name }, config, data: runReport(l, config, undefined, currency) };
    }),
  };
}

function behindNumber(l: Ledger, c: ReportConfig, window: { from: string | null; to: string | null }, currency: number) {
  const { to } = window;
  const end = to && to < l.today ? to : l.today;
  const months = (a: string, b: string) => Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7)) - Number(a.slice(0, 4)) * 12 - Number(a.slice(5, 7));
  const short = !!window.from && months(window.from, end) < 2;
  const from = short ? ymd(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 11, 1) : window.from;
  const config: ReportConfig = {
    ...c, chart: "table", group: "month", split: null, range: from && to ? { mode: "static", from, to } : { mode: "all" },
    compare: "none", sort: { by: "date", dir: "desc" }, limit: null, cumulative: false, offset: undefined, monthShift: undefined,
  };
  const data = runReport(l, config, undefined, currency);
  const rows = data.rows.slice(0, data.rows.findLastIndex((r) => r.count || r.value) + 1);
  return { config, window: { from, to }, data: { ...data, rows, totals: short ? null : data.totals } };
}

export function report(s: Source, p: Params) {
  const l = ledgerOf(s);
  const q = searchOf(p);
  const id = p.id ?? "new";
  const { board, inherited, currency: boardCurrency } = boardOf(l, q);

  const existing = id === "new" ? null : getWidget(l, id);
  if (id !== "new" && !existing) throw new Redirect(303, `/d/${board?.id ?? ""}`);

  const config = configFromUrl(q, existing?.config ?? blank(l, board));
  const window = windowOf(config, inherited, l.today, l.dateFormat);
  const data = runReport(l, config, inherited, boardCurrency);
  const first = l.txs.reduce<number | null>((m, t) => {
    const at = Date.parse(t.doc.body.date);
    return m == null || at < m ? at : m;
  }, null);
  const showing = existing ? dashboardsShowing(l, existing.id) : [];
  const placed = existing && board ? listPlacements(l, board.id).find((pl) => pl.widgetId === existing.id) : undefined;
  const configKeys = [...q.keys()].filter((k) => k !== "on");
  return {
    start: id === "new" && configKeys.length === 0,
    suggestedName: existing && (!configKeys.length || ![describe(existing.config), whatOf(existing.config)].includes(existing.name)) ? existing.name : q.get("name") || describe(config),
    isNew: id === "new",
    alsoOn: showing.filter((d) => d.id !== board?.id).map((d) => d.name),
    onThisBoard: showing.some((d) => d.id === board?.id),
    widgetId: existing?.id ?? null,
    name: existing?.name ?? "",
    saved: existing?.config ?? null,
    dashboardId: board?.id ?? null,
    dashboardName: board?.body.name ?? null,
    dashboardRangeLabel: resolveRange(inherited, undefined, l.today, l.dateFormat).label,
    dashboardDates: inherited.mode === "static",
    dashboardCurrency: boardCurrency,
    currencies: currencyChoices(l, boardCurrency, ...(config.display.currency == null ? [] : [config.display.currency])),
    today: l.today,
    firstYear: first == null ? Number(l.today.slice(0, 4)) : Number(local(first).year),
    width: placed?.w ?? (config.group === "weekday" ? 6 : chartWidth(config.chart)),
    config,
    rangeLabel: window.label,
    window: { from: window.from, to: window.to },
    groupLabels: GROUP_LABELS,
    metrics: METRICS,
    facets: facets(l),
    providerLabels: PROVIDER_LABELS,
    categories: listCategories(l),
    data,
    numbers: config.chart === "stat" ? behindNumber(l, config, window, boardCurrency) : {
      config,
      window: { from: window.from, to: window.to },
      data: config.chart === "table" && config.limit ? runReport(l, { ...config, limit: null }, inherited, boardCurrency) : data,
    },
  };
}

export function page(s: Source, name: string, p: Params = {}) {
  const l = ledgerOf(s);
  switch (name) {
    case "layout": return layout(l, p);
    case "accounts": return accounts(l, p);
    case "transactions": return transactions(l, p);
    case "things": return things(l, p);
    case "rates": return rates(l, p);
    case "rules": return rules(l);
    case "categories": return categories(l);
    case "connections": return connections(l, p);
    case "widgets": return widgets(l);
    case "d/[id]": return dashboard(l, p);
    case "r/[id]": return report(l, p);
  }
  throw new Error(`unknown page ${name}`);
}
