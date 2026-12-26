import { expect, test } from "bun:test";
import { put } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { CHARTS } from "#lib/catalog.ts";
import { canDraw, canSplit, groupsFor, isPeriod, sortsFor, splitsFor } from "#lib/choices.ts";
import { drillHref, drillSpec } from "#lib/drill.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs, Rate } from "./model.ts";
import { searchTransactions, transactionRows, transactions } from "./pages.ts";
import { DEFAULT_CONFIG, METRICS, parseConfig, runReport, windowOf, type RangeSpec, type ReportConfig } from "./widgets.ts";

const TODAY = "2026-06-15";
const RATES: Rate[] = [{ quote: 840, day: "2025-01-01", rate: 40 }, { quote: 840, day: "2026-05-31", rate: 50 }];

const bank = put("connection", { provider: "otp", label: "Salary", lastSyncedAt: null });
const cash = put("connection", { provider: "manual", label: "Cash", lastSyncedAt: null });
const account = (parentId: string, title: string, currency: number) => put("account", { title, type: "CARD", currency, externalId: title }, { parentId });
const card = account(bank.id, "Card", 980), dollars = account(bank.id, "Dollars", 840), wallet = account(cash.id, "Wallet", 980);

let n = 0;
const tx = (on: Put, day: string, amount: number, category: string | null = null, o: { edit?: unknown } = {}) =>
  put("transaction", {
    externalId: `w${++n}`, date: `${day}T10:00:00.000Z`, amount, currency: (on.body as { currency: number }).currency, originalAmount: null, originalCurrency: null,
    description: "x", mcc: null, category, status: "booked", commission: null, edit: null, ...o,
  } as never, { parentId: on.id });

const ledgerOf = (txs: Put[], rates = RATES) => {
  const docs: Docs = {};
  for (const p of [bank, cash, card, dollars, wallet, ...txs]) ((docs[p.kind] ??= []) as Put[]).push(p);
  return buildLedger({ docs, rates, today: TODAY });
};

const TWELVE: RangeSpec = { mode: "live", unit: "month", n: 12 };
const config = (c: Partial<ReportConfig>): ReportConfig => ({ ...DEFAULT_CONFIG, range: { mode: "all" }, limit: null, ...c });
const run = (txs: Put[], c: Partial<ReportConfig>, currency?: number) => runReport(ledgerOf(txs), config(c), undefined, currency);
const pairs = (r: ReturnType<typeof run>) => r.rows.map((x) => [x.label, x.value]);
const listOf = (txs: Put[], c: Partial<ReportConfig>, key: string | null, currency = 980) => {
  const l = ledgerOf(txs), made = config(c);
  const search = new URLSearchParams(drillHref(drillSpec(made, windowOf(made, undefined, TODAY), "Widget", key, undefined, currency)).split("#")[1]);
  const page = transactions(l, { search });
  const { rows, totals } = searchTransactions(l, transactionRows(l), page);
  return { period: page.filter.period, days: rows.map((r) => r.day), sum: totals.income + totals.expense };
};

test("banks are shown by name", () => {
  const r = run([tx(card, "2026-01-05", -500), tx(wallet, "2026-01-06", -200)], { group: "provider" });
  expect(pairs(r)).toEqual([["OTP bank", -500], ["Cash", -200]]);
});

test("in charts by group a transaction without a category is uncategorised, a category outside every group has no group", () => {
  const food = put("group", { name: "Food", kind: "expense", sort: 0 });
  const lunch = put("category", { name: "Lunch", groupId: food.id, color: null, icon: null, sort: 0 });
  const gifts = put("category", { name: "Gifts", groupId: null, color: null, icon: null, sort: 1 });
  const txs = [tx(card, "2026-01-05", -500, "Lunch"), tx(card, "2026-01-06", -200, "Gifts"), tx(card, "2026-01-07", -30)];
  const c = { group: "categoryGroup", metric: "out" } as const;
  const r = run([food, lunch, gifts, ...txs], c);
  expect(pairs(r)).toEqual([["Food", -500], ["No group", -200], ["Uncategorised", -30]]);
  for (const row of r.rows) expect(listOf([food, lunch, gifts, ...txs], c, row.key).sum).toBe(row.value);
  const stacked = run([food, lunch, gifts, ...txs], { metric: "out", chart: "stacked", group: "month", split: "categoryGroup" });
  expect(stacked.series!.names).toEqual(["Food", "No group", "Uncategorised"]);
});

test("months without transactions stay in the list as zeros, up to this month", () => {
  const txs = [tx(card, "2026-02-10", -300), tx(card, "2026-04-10", -500), tx(card, "2026-04-11", 900)];
  const all = run(txs, { group: "month", metric: "out", chart: "line" });
  expect(pairs(all)).toEqual([["Feb 26", -300], ["Mar 26", 0], ["Apr 26", -500], ["May 26", 0], ["Jun 26", 0]]);
  const year = run(txs, { group: "month", metric: "out", chart: "bars", range: TWELVE });
  expect(year.rows).toHaveLength(12);
  expect([year.rows[0].key, year.rows.at(-1)!.key]).toEqual(["2025-07", "2026-06"]);
  expect(year.rows.reduce((a, r) => a + r.value, 0)).toBe(year.totals!.expense);
  const past = run(txs, { group: "month", metric: "out", chart: "bars", range: { mode: "static", from: "2026-01-01", to: "2026-05-20" } });
  expect(past.rows.map((r) => r.key)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]);
  const none = run(txs, { group: "month", metric: "out", chart: "bars", range: { mode: "static", from: "2020-01-01", to: "2020-12-31" } });
  expect(none.rows).toEqual([]);
});

test("a month that nets to zero keeps its money in and out", () => {
  const r = run([tx(card, "2026-05-01", 700), tx(card, "2026-05-02", -700), tx(card, "2026-06-02", 5)], { group: "month", metric: "net", chart: "bars" });
  expect(r.rows.map((x) => [x.value, x.income, x.expense])).toEqual([[0, 700, -700], [5, 5, 0]]);
});

test("days start with the first transaction, the calendar marks only days that have one", () => {
  const txs = [tx(card, "2026-06-10", -100), tx(card, "2026-06-13", -300)];
  expect(run(txs, { group: "day", metric: "out", chart: "line", range: TWELVE }).rows.map((r) => r.value)).toEqual([-100, 0, 0, -300, 0, 0]);
  expect(run(txs, { group: "day", metric: "out", chart: "heatmap", range: TWELVE }).rows.map((r) => r.key)).toEqual(["2026-06-10", "2026-06-13"]);
});

test("the small line of a number for one month goes by day", () => {
  const txs = [tx(card, "2026-01-10", -50), tx(card, "2026-06-10", -100), tx(card, "2026-06-13", -300)];
  const c = { group: "month", metric: "out", chart: "stat" } as const;
  const month = run(txs, { ...c, range: { mode: "todate", unit: "month" } });
  expect(month.trend).toHaveLength(15);
  expect([month.trend![0], month.trend![9], month.trend![12]]).toEqual([0, -100, -300]);
  expect(month.rows).toHaveLength(1);
  expect(run(txs, c).trend).toBeUndefined();
});

test("months that start on another day end with the current one", () => {
  const txs = [tx(card, "2026-04-20", -100), tx(card, "2026-06-15", -300)];
  const late = run(txs, { group: "month", metric: "out", chart: "bars", monthShift: { start: 20, end: 20 } });
  expect(late.rows.map((r) => [r.key, r.value])).toEqual([["2026-03", -100], ["2026-04", 0], ["2026-05", -300]]);
  const early = run(txs, { group: "month", metric: "out", chart: "bars", monthShift: { start: -20, end: -20 } });
  expect(early.rows.map((r) => [r.key, r.value])).toEqual([["2026-05", -100], ["2026-06", 0], ["2026-07", -300]]);
});

test("days that no month shows are not in the total, nor in what it opens", () => {
  const txs = [tx(card, "2026-04-02", -100), tx(card, "2026-04-20", -200), tx(card, "2026-05-03", -30), tx(card, "2026-05-28", -400), tx(card, "2026-06-08", -7)];
  const c = { group: "month", metric: "out", chart: "bars", monthShift: { start: 0, end: -10 } } as const;
  const r = run(txs, c);
  expect(r.rows.map((x) => [x.key, x.value, x.count])).toEqual([["2026-04", -300, 2], ["2026-05", -30, 1], ["2026-06", -7, 1]]);
  expect(r.totals).toMatchObject({ expense: -337, count: 4 });
  expect(r.rows.map((x) => listOf(txs, c, x.key).sum)).toEqual([-300, -30, -7]);
  expect(listOf(txs, c, null).sum).toBe(-337);
  expect(run(txs, { ...c, chart: "stat" }).totals!.expense).toBe(-337);
  expect(run(txs, { ...c, group: "category", chart: "ranked" }).totals!.expense).toBe(-737);
});

test("a limit never cuts months and keeps every total", () => {
  const months = Array.from({ length: 6 }, (_, i) => tx(card, `2026-0${i + 1}-03`, -100 * (i + 1), `C${i}`));
  expect(run(months, { group: "month", metric: "out", chart: "bars", limit: 2 }).rows.map((r) => r.key)).toHaveLength(6);
  const some = run(months, { group: "category", metric: "out", chart: "ranked", limit: 2 });
  expect(pairs(some)).toEqual([["C5", -600], ["C4", -500], ["Other (4)", -1000]]);
  expect(run(months, { group: "category", metric: "out", chart: "donut", limit: 2 }).rows).toHaveLength(6);
  const split = run(months, { group: "category", split: "account", metric: "out", chart: "stacked", limit: 2 });
  expect(split.series!.values.__other).toEqual([1000]);
});

test("a running total only adds up over time, oldest first", () => {
  const txs = [tx(card, "2026-04-02", -100, "Food"), tx(card, "2026-05-02", -200, "Home"), tx(card, "2026-06-02", -400, "Food")];
  const on = { metric: "out", cumulative: true } as const;
  expect(run(txs, { ...on, group: "month", chart: "line" }).rows.map((r) => r.value)).toEqual([-100, -300, -700]);
  expect(run(txs, { ...on, group: "month", chart: "table", sort: { by: "value", dir: "desc" } }).rows.map((r) => r.value)).toEqual([-100, -300, -700]);
  expect(run(txs, { ...on, group: "category", chart: "ranked" }).rows.map((r) => r.value)).toEqual([-500, -200]);
  const area = run(txs, { ...on, group: "month", split: "category", chart: "area" });
  expect(Object.values(area.series!.values)).toEqual([[100, 0], [100, 200], [500, 200]]);
});

test("weekdays keep their order on an axis and go by size in a list", () => {
  const txs = [tx(card, "2026-06-14", -100), tx(card, "2026-06-15", -300), tx(card, "2026-06-10", -200)];
  expect(run(txs, { group: "weekday", metric: "out", chart: "bars" }).rows.map((r) => r.label)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  expect(run(txs, { group: "weekday", metric: "out", chart: "ranked" }).rows.map((r) => r.value)).toEqual([-300, -200, -100]);
});

test("the balance by account, bank and currency is what each held at the end of the period", () => {
  const txs = [
    tx(card, "2026-01-05", 10_000), tx(card, "2026-05-10", -2_500), tx(card, "2026-06-10", -400),
    tx(dollars, "2026-02-05", 300), tx(dollars, "2026-06-02", -100),
    tx(wallet, "2026-03-05", 700), tx(wallet, "2026-05-20", -700),
  ];
  const of = (group: ReportConfig["group"], range: RangeSpec, currency?: number) => run(txs, { metric: "balance", chart: "ranked", group, range }, currency);
  const now: RangeSpec = { mode: "all" }, may: RangeSpec = { mode: "month", month: "2026-05" };

  expect(pairs(of("account", now))).toEqual([["Dollars", 10_000], ["Card", 7_100]]);
  expect(pairs(of("provider", now))).toEqual([["OTP bank", 17_100]]);
  expect(pairs(of("currency", now))).toEqual([["USD", 10_000], ["UAH", 7_100]]);
  expect(pairs(of("account", may))).toEqual([["Dollars", 15_000], ["Card", 7_500]]);
  expect(pairs(of("account", now, 840))).toEqual([["Dollars", 200], ["Card", 142]]);
  expect(of("account", may).rows.find((r) => r.key === "Card")).toMatchObject({ income: 0, expense: -2_500, count: 1 });

  for (const range of [now, may]) for (const currency of [980, 840]) {
    const byMonth = run(txs, { metric: "balance", chart: "line", group: "month", range }, currency);
    for (const group of ["account", "provider", "currency"] as const) {
      const r = of(group, range, currency);
      expect(r.totals!.net).toBe(byMonth.rows.at(-1)!.value);
      expect(Math.abs(r.rows.reduce((a, x) => a + x.value, 0) - r.totals!.net)).toBeLessThanOrEqual(1);
    }
  }
});

test("a pressed balance opens every transaction that made it, and their total is the balance", () => {
  const txs = [
    tx(card, "2026-01-05", 10_001), tx(card, "2026-05-10", -2_503), tx(card, "2026-06-10", -407), tx(wallet, "2026-05-20", 705),
    tx(dollars, "2026-02-05", 333), tx(dollars, "2026-02-07", 71), tx(dollars, "2026-06-02", -100), tx(dollars, "2026-06-20", 11),
  ];
  const ranges: RangeSpec[] = [{ mode: "all" }, TWELVE, { mode: "month", month: "2026-05" }, { mode: "static", from: "2026-02-01", to: "2026-04-10" }];
  for (const range of ranges) for (const currency of [980, 840]) for (const group of ["account", "provider", "currency", "day", "month", "year"] as const) {
    const c = { metric: "balance", chart: isPeriod(group) ? "line" : "ranked", group, range } as const;
    const r = run(txs, c, currency);
    for (const row of r.rows) expect([row.key, listOf(txs, c, row.key, currency).sum]).toEqual([row.key, row.value]);
    expect(listOf(txs, c, null, currency).sum).toBe(r.totals!.net);
  }
  const march = listOf(txs, { metric: "balance", chart: "line", group: "month" }, "2026-03");
  expect(march.period).toMatchObject({ from: null, to: "2026-03-31" });
  expect(march.days).toEqual(["2026-02-07", "2026-02-05", "2026-01-05"]);
  const spent = listOf(txs, { metric: "in", chart: "bars", group: "month" }, "2026-02");
  expect([spent.period.from, spent.sum]).toEqual(["2026-02-01", (333 + 71) * 40]);
});

test("the balance keeps only the asked accounts, and says when a rate is missing", () => {
  const txs = [tx(card, "2026-01-05", 1_000), tx(dollars, "2026-01-05", 200)];
  const some = run(txs, { metric: "balance", chart: "donut", group: "account", filters: { include: [{ field: "account", values: [card.id] }] } });
  expect([pairs(some), some.missingRates]).toEqual([[["Card", 1_000]], false]);
  const lost = runReport(ledgerOf(txs, []), config({ metric: "balance", group: "account" }));
  expect([pairs(lost), lost.missingRates]).toEqual([[["Card", 1_000]], true]);
});

test("choices that make no sense together turn into the nearest ones that do", () => {
  const seen = (c: Partial<ReportConfig>) => {
    const { chart, group, split } = parseConfig(config(c));
    return [chart, group, split];
  };
  expect(seen({ metric: "balance", chart: "ranked", group: "category" })).toEqual(["ranked", "account", null]);
  expect(seen({ metric: "balance", chart: "donut", group: "month" })).toEqual(["donut", "account", null]);
  expect(seen({ metric: "balance", chart: "line", group: "category" })).toEqual(["line", "month", null]);
  expect(seen({ metric: "balance", chart: "stacked", group: "month", split: "category" })).toEqual(["bars", "month", null]);
  expect(seen({ metric: "net", chart: "stacked", group: "month", split: "category" })).toEqual(["bars", "month", null]);
  expect(seen({ metric: "net", chart: "area", group: "month", split: "category" })).toEqual(["area", "month", null]);
  expect(seen({ metric: "net", chart: "donut", group: "category" })).toEqual(["ranked", "category", null]);
  expect(seen({ chart: "stacked", group: "category" })).toEqual(["stacked", "month", "category"]);
  expect(seen({ chart: "stacked", group: "month" })).toEqual(["stacked", "month", "categoryGroup"]);
  expect(seen({ chart: "stacked", group: "category", split: "category" })).toEqual(["stacked", "category", "description"]);
  expect(seen({ chart: "area", group: "category" })).toEqual(["area", "month", "category"]);
  expect(seen({ chart: "area", group: "month" })).toEqual(["area", "month", null]);
  expect(seen({ chart: "line", group: "category" })).toEqual(["line", "month", null]);
  expect(seen({ chart: "heatmap", group: "category" })).toEqual(["heatmap", "day", null]);
  expect(seen({ chart: "ranked", group: "mcc" })).toEqual(["ranked", "mcc", null]);
  expect(parseConfig(config({ chart: "ranked", group: "category", cumulative: true, compare: "prev" }))).toMatchObject({ cumulative: false, compare: "prev" });
  expect(parseConfig(config({ chart: "line", group: "month", cumulative: true, compare: "prev" }))).toMatchObject({ cumulative: true, compare: "none" });
});

test("every offered combination stays as it is", () => {
  for (const m of METRICS) for (const { id: chart } of CHARTS) {
    if (!canDraw(m.id, chart)) continue;
    for (const group of groupsFor(m.id, chart)) for (const sort of sortsFor({ metric: m.id, group })) {
      const splits = canSplit({ metric: m.id, chart }) ? splitsFor(group) : [null];
      for (const split of splits) {
        const c = config({ metric: m.id, chart, group, split, sort: { by: sort.by, dir: sort.dir } });
        expect(parseConfig(c)).toEqual(c);
      }
    }
  }
});
