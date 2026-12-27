import { expect, test } from "bun:test";
import { currencyAlpha } from "#lib/currency.ts";
import { boardCurrency, listDashboards } from "#lib/engine/boards.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import { accounts, connections, currencyChoices, regular, things } from "#lib/engine/pages.ts";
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
