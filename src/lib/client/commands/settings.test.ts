import { expect, test } from "bun:test";
import { currencyAlpha } from "#lib/currency.ts";
import { boardCurrency, listDashboards } from "#lib/engine/boards.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import { accounts, connections, currencyChoices, rates, regular, searchTransactions, things, transactionRows, transactions } from "#lib/engine/pages.ts";
import { DEFAULT_CONFIG, runReport } from "#lib/engine/widgets.ts";
import type { Docs } from "#lib/engine/model.ts";
import { createDashboard, ensureCashConnection, ensureDefaultDashboard, ensureSettings, merge, put, setDashboardCurrency, setSettings, type Change, type Put } from "./index.ts";

const [CZK, UAH, USD, EUR, PLN] = [203, 980, 840, 978, 985];

const ledgerOf = (docs: Docs) => buildLedger({ docs, rates: [] });

function after(l: Ledger, c: Change) {
  const docs = { ...l.docs } as Record<string, Put[]>;
  for (const p of c.puts) docs[p.kind] = [...(docs[p.kind] ?? []).filter((d) => d.id !== p.id), p];
  return ledgerOf(docs as Docs);
}

const board = (name: string, currency: number | null, sort: number) => put("dashboard", { name, range: null, currency, sort, isDefault: false });
const boards = (l: Ledger) => listDashboards(l).map((d) => currencyAlpha(boardCurrency(l, d)));

const tx = (parentId: string, currency: number) =>
  put("transaction", {
    externalId: crypto.randomUUID(), date: "2026-12-01T10:00:00.000Z", amount: -100, currency, originalAmount: null, originalCurrency: null,
    description: "Shop", mcc: null, category: null, status: "booked", commission: null, edit: null,
  }, { parentId });

test("before anybody chose, the main currency is the one of the first dashboard, then the most used one", () => {
  expect(ledgerOf({}).currency).toBe(USD);
  const bank = put("connection", { provider: "revolut", label: "Revolut", lastSyncedAt: null });
  const card = put("account", { title: "Card", type: "CARD", currency: CZK, externalId: "a" }, { parentId: bank.id });
  const used = { connection: [bank], account: [card], transaction: [tx(card.id, EUR), tx(card.id, CZK), tx(card.id, CZK)] };
  expect(ledgerOf(used).currency).toBe(CZK);
  expect(ledgerOf({ ...used, dashboard: [board("Second", EUR, 1), board("First", UAH, 0)] }).currency).toBe(UAH);
  expect(ledgerOf({ ...used, settings: [put("settings", { onboarding: {} as never, currency: PLN })] }).currency).toBe(PLN);
  expect(ledgerOf({ ...used, settings: [put("settings", { onboarding: {} as never, currency: 51 })] }).currency).toBe(CZK);
});

test("dashboards follow the main currency, unless another one is set on them", () => {
  let l = ledgerOf({ dashboard: [board("Main", UAH, 0), board("Trips", EUR, 1), board("Home", UAH, 2)] });
  l = after(l, setSettings(l, { currency: String(CZK) }));
  expect(boards(l)).toEqual(["CZK", "EUR", "CZK"]);
  l = after(l, createDashboard(l, { name: "New" }));
  l = after(l, setSettings(l, { currency: String(EUR) }));
  l = after(l, setSettings(l, { currency: String(PLN) }));
  expect(boards(l)).toEqual(["PLN", "EUR", "PLN", "PLN"]);
  const [, trips] = listDashboards(l);
  l = after(l, setDashboardCurrency(l, { id: trips.id, currency: String(PLN) }));
  l = after(l, setSettings(l, { currency: String(USD) }));
  expect(boards(l)).toEqual(["USD", "USD", "USD", "USD"]);
});

test("a dashboard changed first keeps the main currency as it was", () => {
  let l = ledgerOf({ dashboard: [board("Main", UAH, 0), board("Home", UAH, 1)] });
  const change = setDashboardCurrency(l, { id: listDashboards(l)[0].id, currency: String(EUR) });
  expect(new Set(change.puts.map((p) => p.id)).size).toBe(change.puts.length);
  l = after(l, change);
  expect([l.currency, boards(l)]).toEqual([UAH, ["EUR", "UAH"]]);
});

test("every page starts in the main currency", () => {
  const l = after(ledgerOf({}), setSettings(ledgerOf({}), { currency: String(CZK) }));
  expect([accounts(l).show, connections(l).show, things(l).show, regular(l).show]).toEqual([CZK, CZK, CZK, CZK]);
  expect(currencyChoices(l)).toEqual([CZK, USD, EUR]);
});

test("the empty cash account follows the choice only while there are no transactions", () => {
  let l = ledgerOf({});
  l = after(l, merge(ensureDefaultDashboard(l), ensureCashConnection(l), ensureSettings(l)));
  const cash = () => l.accounts.map((a) => a.body.currency);
  for (const code of [UAH, CZK]) {
    l = after(l, setSettings(l, { currency: String(code) }));
    expect([l.currency, boards(l), cash()]).toEqual([code, [currencyAlpha(code)], [code]]);
  }
  l = after(l, { puts: [tx(l.accounts[0].id, CZK)], deletes: [] });
  l = after(l, setSettings(l, { currency: String(EUR) }));
  expect([l.currency, cash()]).toEqual([EUR, [CZK]]);
});

test("only currencies with exchange rates can be the main one", () => {
  expect(() => setSettings(ledgerOf({}), { currency: "51" })).toThrow("There are no exchange rates for this currency");
  expect(() => setSettings(ledgerOf({}), { currency: "" })).toThrow("Choose a currency");
});

test("the second currency gives the same totals as choosing it on the page", () => {
  const bank = put("connection", { provider: "revolut", label: "Revolut", lastSyncedAt: null });
  const [card, dollars] = [UAH, USD].map((currency) => put("account", { title: String(currency), type: "CARD", currency, externalId: String(currency) }, { parentId: bank.id }));
  const lamp = put("asset", {
    name: "Lamp", boughtOn: "2026-12-01", price: 9_999, currency: UAH, currentPrice: 5_001, usedPrice: null, note: null,
    photoUrl: null, photoType: null, photoAt: null, soldOn: null, soldPrice: null, purchases: [],
  });
  const docs = {
    connection: [bank], account: [card, dollars], transaction: [tx(card.id, UAH), tx(card.id, UAH), tx(dollars.id, USD)], asset: [lamp],
    settings: [put("settings", { onboarding: {} as never, currency: UAH, secondCurrency: EUR })],
  };
  const list = [{ quote: EUR, day: "2026-12-01", rate: 49.13 }, { quote: USD, day: "2026-12-01", rate: 44.17 }, { quote: EUR, day: "2026-12-05", rate: 50.71 }];
  const l = buildLedger({ docs, rates: list }), search = new URLSearchParams({ c: String(EUR) });
  expect(l.second).toBe(EUR);
  expect(accounts(l).second!.accounts).toEqual(accounts(l, { search }).accounts);
  expect(connections(l).total.second).toEqual(connections(l, { search }).total.money[0]);
  expect(things(l).second!.items).toEqual(things(l, { search }).items);
  expect(regular(l).second!.items).toEqual(regular(l, { search }).items);
  const found = (s?: URLSearchParams) => { const page = transactions(l, { search: s }); return searchTransactions(l, transactionRows(l), page).totals; };
  const chosen = found(new URLSearchParams({ c: String(EUR), p: "all" }));
  expect(found(new URLSearchParams({ c: String(UAH), p: "all" })).second).toEqual({ currency: EUR, income: chosen.income, expense: chosen.expense });
  for (const metric of ["out", "net", "balance"] as const) {
    const stat = { ...DEFAULT_CONFIG, chart: "stat", group: "month", metric, limit: null } as const;
    expect(runReport(l, stat).second!.totals).toEqual(runReport(l, stat, undefined, EUR).totals!);
    expect(runReport(l, stat, undefined, EUR).second).toBeUndefined();
  }
  expect([accounts, things, regular].map((page) => page(l, { search }).second)).toEqual([null, null, null]);
  expect(accounts(buildLedger({ docs, rates: list.slice(0, 1) })).second).toBeNull();
  expect([rates(l).quote, currencyChoices(l)]).toEqual([EUR, [UAH, EUR, USD]]);
});

test("the second currency can be taken away, and is never the main one", () => {
  let l = after(ledgerOf({}), setSettings(ledgerOf({}), { currency: String(CZK), secondCurrency: String(EUR) }));
  expect([l.currency, l.second]).toEqual([CZK, EUR]);
  expect(after(l, setSettings(l, { currency: String(EUR) })).second).toBeNull();
  l = after(l, setSettings(l, { secondCurrency: "" }));
  expect([l.currency, l.second]).toEqual([CZK, null]);
});

test("country, formats and the first day of the week are kept, and anything else is refused", () => {
  const start = ledgerOf({});
  expect([start.country, start.numberFormat, start.weekStart]).toEqual([null, "1,234.56", 1]);
  const l = after(start, setSettings(start, { country: "CZ", numberFormat: "1 234,56", weekStart: 0 }));
  expect([l.country, l.currency, l.numberFormat, l.weekStart]).toEqual(["CZ", USD, "1 234,56", 0]);
  expect(after(l, setSettings(l, { country: "" })).country).toBe(null);
  expect(() => setSettings(l, { country: "XX" })).toThrow("Unknown country");
  expect(() => setSettings(l, { numberFormat: "1_234" })).toThrow("Choose one of the number formats");
  expect(() => setSettings(l, { weekStart: 3 })).toThrow("A week starts on Monday, Sunday or Saturday");
});
