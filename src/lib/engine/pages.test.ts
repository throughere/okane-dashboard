import { expect, test } from "bun:test";
import { assetFields, createAsset, createConnection, createManualTransaction, createRule, put, type Change } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { sumThings } from "./assets.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs } from "./model.ts";
import { accountDetails, accounts, builder, connections, rates, report, rules, searchTransactions, things, transactionRows, transactions } from "./pages.ts";
import { drillHref } from "#lib/drill.ts";

const docsOf = (...changes: Pick<Change, "puts">[]) => {
  const docs: Docs = {};
  for (const p of changes.flatMap((c) => c.puts)) ((docs[p.kind] ??= []) as Put[]).push(p);
  return docs;
};

const none = buildLedger({ docs: {}, rates: [] });
const mine = createConnection(none, { provider: "monobank", label: "Mine" });
const shared = createConnection(none, { provider: "monobank", label: "Shared" });
const unused = createConnection(none, { provider: "privatbank" });

const account = (connectionId: string, title: string, currency: number) =>
  put("account", { title, type: "CARD", currency, externalId: title }, { parentId: connectionId });
const black = account(mine.id!, "black", 980);
const white = account(mine.id!, "white", 980);
const dollar = account(mine.id!, "dollar", 840);
const joint = account(shared.id!, "joint", 980);

const uah = put("settings", { onboarding: {} as never, currency: 980 });

let n = 0;
const tx = (parentId: string, currency: number, date: string, amount: number, status = "booked") =>
  put("transaction", {
    externalId: `t${++n}`, date, amount, currency, originalAmount: null, originalCurrency: null,
    description: "x", mcc: null, category: null, status, commission: null, edit: null,
  }, { parentId });

const ledger = buildLedger({
  docs: docsOf(mine, shared, unused, {
    puts: [
      black, white, dollar, joint,
      tx(black.id, 980, "2026-01-05T10:00:00.000Z", 5000),
      tx(black.id, 980, "2026-02-05T10:00:00.000Z", -1200),
      tx(black.id, 980, "2026-02-06T10:00:00.000Z", -900, "information"),
      tx(white.id, 980, "2025-12-01T10:00:00.000Z", 300),
      tx(dollar.id, 840, "2026-03-01T10:00:00.000Z", -700),
      tx(joint.id, 980, "2026-04-01T10:00:00.000Z", 42),
    ],
  }),
  rates: [],
});

test("a connection adds up its accounts by currency", () => {
  const [first, second, third] = connections(ledger).connections;
  expect(first).toMatchObject({ label: "Mine", transactions: 5, currencies: [840, 980] });
  expect(first.accounts.map((a) => [a.label, a.transactions, a.money, a.firstAt?.slice(0, 10), a.lastAt?.slice(0, 10)])).toEqual([
    ["black", 3, [{ currency: 980, income: 5000, expense: -1200, net: 3800 }], "2026-01-05", "2026-02-06"],
    ["dollar", 1, [{ currency: 840, income: 0, expense: -700, net: -700 }], "2026-03-01", "2026-03-01"],
    ["white", 1, [{ currency: 980, income: 300, expense: 0, net: 300 }], "2025-12-01", "2025-12-01"],
  ]);
  expect(first.money).toEqual([
    { currency: 980, income: 5300, expense: -1200, net: 4100 },
    { currency: 840, income: 0, expense: -700, net: -700 },
  ]);
  expect([first.firstAt?.slice(0, 10), first.lastAt?.slice(0, 10)]).toEqual(["2025-12-01", "2026-03-01"]);
  expect(second.money).toEqual([{ currency: 980, income: 42, expense: 0, net: 42 }]);
  expect(third).toMatchObject({ label: "Privatbank", accounts: [], transactions: 0, money: [], firstAt: null, lastAt: null, importedAt: null });
});

test("a currency nobody used is left out, and pending transactions are counted on their account", () => {
  const list = (...txs: Put[]) => connections(buildLedger({ docs: docsOf(mine, { puts: [black, dollar, ...txs] }), rates: [] }), { search: new URLSearchParams({ c: "separate" }) }).connections[0];
  const { money, pending, accounts } = list(tx(black.id, 980, "2026-01-05T10:00:00.000Z", 5, "pending"), tx(black.id, 980, "2026-01-05T10:00:00.000Z", 5));
  expect(money.map((m) => m.currency)).toEqual([980]);
  expect([pending, ...accounts.map((a) => [a.label, a.pending])]).toEqual([1, ["black", 1], ["dollar", 0]]);
  expect(list(uah).money.map((m) => m.currency)).toEqual([980, 840]);
});

test("the total adds up every connection by currency", () => {
  const { total } = connections(ledger);
  expect(total).toMatchObject({
    transactions: 6,
    money: [{ currency: 980, income: 5342, expense: -1200, net: 4142 }, { currency: 840, income: 0, expense: -700, net: -700 }],
  });
  expect([total.firstAt?.slice(0, 10), total.lastAt?.slice(0, 10)]).toEqual(["2025-12-01", "2026-04-01"]);
  expect(connections(none).total).toEqual({ transactions: 0, money: [], second: null, firstAt: null, lastAt: null, importedAt: null });
});

test("last import is when a statement was read, or when its rows were saved, never when one was typed in", () => {
  const at = (doc: Put, createdAt: string) => ({ ...doc, createdAt });
  const read = "2026-05-03T09:00:00.000Z";
  const checked = put("account", { ...white.body, externalId: "checked", title: "checked", lastSyncedAt: read }, { parentId: mine.id! });
  const cash = createConnection(none, { provider: "monobank", label: "Wallets" });
  cash.puts[0].body = { ...cash.puts[0].body, provider: "manual" } as never;
  const wallet = account(cash.id!, "wallet", 980);
  const base = docsOf(mine, cash, { puts: [
    black, checked, wallet,
    at(tx(black.id, 980, "2026-01-05T10:00:00.000Z", 1), "2026-05-01T09:00:00.000Z"),
    at(tx(black.id, 980, "2026-01-06T10:00:00.000Z", 2), "2026-05-02T09:00:00.000Z"),
  ] });
  const typed = createManualTransaction(buildLedger({ docs: base, rates: [] }), { accountId: wallet.id, date: "2026-05-04T10:00", amount: "5" });
  const { connections: list, total } = connections(buildLedger({ docs: { ...base, transaction: [...base.transaction!, ...typed.puts] as never }, rates: [] }));
  const imported = Object.fromEntries(list.flatMap((c) => [[c.label, c.importedAt], ...c.accounts.map((a) => [a.label, a.importedAt])]));
  expect(imported).toEqual({ Mine: read, black: "2026-05-02T09:00:00.000Z", checked: read, Wallets: null, wallet: null });
  expect(total.importedAt).toBe(read);
});

test("connections are added up in one currency, or kept separate", () => {
  const docs = docsOf(mine, { puts: [
    black, dollar,
    tx(black.id, 980, "2026-01-05T10:00:00.000Z", 5000),
    tx(black.id, 980, "2026-01-06T10:00:00.000Z", -1000),
    tx(dollar.id, 840, "2026-01-05T10:00:00.000Z", 200),
  ] });
  const shown = (rates: { quote: number; day: string; rate: number }[], c?: string) => {
    const { show, missingRates, connections: [{ money, currencies, accounts }], total } = connections(buildLedger({ docs, rates }), { search: new URLSearchParams(c ? { c } : {}) });
    expect(currencies).toEqual([840, 980]);
    expect(total.money).toEqual(money);
    return { show, missingRates, money: money.map((m) => [m.currency, m.income, m.expense, m.net]), own: Object.fromEntries(accounts.map((a) => [a.label, a.own])) };
  };
  const rates = [{ quote: 840, day: "2026-01-01", rate: 40 }, { quote: 840, day: "2026-02-01", rate: 50 }];
  expect(shown(rates)).toEqual({ show: 980, missingRates: false, money: [[980, 15000, -1000, 14000]], own: { black: null, dollar: { currency: 840, net: 200 } } });
  expect(shown(rates, "840")).toEqual({ show: 840, missingRates: false, money: [[840, 300, -20, 280]], own: { black: { currency: 980, net: 4000 }, dollar: null } });
  const apart = [[980, 5000, -1000, 4000], [840, 200, 0, 200]], none = { black: null, dollar: null };
  expect(shown(rates, "separate")).toEqual({ show: null, missingRates: false, money: apart, own: none });
  expect(shown([])).toEqual({ show: 980, missingRates: true, money: apart, own: none });
});

test("jars count under their bank with no import date, and Cash is listed only with an account of its own", () => {
  const cash = createConnection(none, { provider: "monobank", label: "Cash" });
  cash.puts[0].body = { ...cash.puts[0].body, provider: "manual" } as never;
  const jars = account(cash.id!, "jars", 980), wallet = account(cash.id!, "wallet", 980);
  const list = (...held: Put[]) => connections(buildLedger({
    docs: docsOf(mine, cash, { puts: [black, ...held, tx(black.id, 980, "2026-01-05T10:00:00.000Z", -300), tx(jars.id, 980, "2026-01-05T10:00:00.000Z", 300)] }), rates: [],
  }));
  const { connections: [bank, ...others], total } = list(jars);
  expect(bank).toMatchObject({ label: "Mine", transactions: 2, money: [{ income: 300, expense: -300, net: 0 }] });
  expect(bank.accounts.map((a) => [a.label, a.importedAt != null])).toEqual([["black", true], ["jars", false]]);
  expect(others).toEqual([]);
  expect(total.transactions).toBe(2);
  expect(list(jars, wallet).connections.map((c) => [c.label, c.accounts.map((a) => a.label)])).toEqual([["Mine", ["black", "jars"]], ["Cash", ["wallet"]]]);
});

test("transactions can be narrowed to one connection, not to every connection of the bank", () => {
  const accounts = (search: Record<string, string>) => transactions(ledger, { search: new URLSearchParams(search) }).filter.accounts.sort();
  expect(accounts({ connection: mine.id! })).toEqual([black.id, white.id, dollar.id].sort());
  expect(accounts({ connection: shared.id! })).toEqual([joint.id]);
  expect(accounts({ connection: "gone" })).toEqual([]);
  expect(accounts({ account: white.id })).toEqual([white.id]);
  expect(accounts({ account: "white" })).toEqual([]);
  expect(accounts({ provider: "monobank" })).toHaveLength(4);
});

test("an account's trend is its balance at the end of each of the last 12 months", () => {
  const card = account(mine.id!, "card", 980);
  const l = buildLedger({
    docs: docsOf(mine, { puts: [
      card,
      tx(card.id, 980, "2024-05-05T10:00:00.000Z", 1000),
      tx(card.id, 980, "2026-03-05T10:00:00.000Z", 500),
      tx(card.id, 980, "2026-05-05T10:00:00.000Z", -300),
      tx(card.id, 980, "2026-05-06T10:00:00.000Z", -50, "information"),
      tx(card.id, 980, "2026-07-01T10:00:00.000Z", 7),
    ] }),
    rates: [], today: "2026-06-15",
  });
  const { period, accounts: [{ shown: { steps }, net }] } = accounts(l, { search: new URLSearchParams({ p: "12m" }) });
  expect(period.steps.map((p) => p.key)).toEqual([
    "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
  ]);
  expect(steps.map((p) => p.balance)).toEqual([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1500, 1500, 1200, 1207]);
  expect(steps.at(-1)!.balance).toBe(net);
});

test("a period counts only its own money in and out, and shows the balance on its last day", () => {
  const card = account(mine.id!, "card", 980);
  const l = buildLedger({
    docs: docsOf(mine, { puts: [
      card,
      tx(card.id, 980, "2024-05-05T10:00:00.000Z", 1000),
      tx(card.id, 980, "2026-04-30T10:00:00.000Z", -100),
      tx(card.id, 980, "2026-05-01T10:00:00.000Z", 500),
      tx(card.id, 980, "2026-05-31T10:00:00.000Z", -300),
      tx(card.id, 980, "2026-05-31T11:00:00.000Z", -50, "information"),
      tx(card.id, 980, "2026-06-02T10:00:00.000Z", 7),
    ] }),
    rates: [], today: "2026-06-15",
  });
  const seen = (search: Record<string, string>) => {
    const { period, accounts: [{ shown }] } = accounts(l, { search: new URLSearchParams(search) });
    const { steps, ...sums } = shown;
    return { key: period.key, until: period.until, first: period.steps[0], last: period.steps.at(-1), length: steps.length, ends: [steps[0], steps.at(-1)], ...sums };
  };
  expect(seen({})).toMatchObject({ key: "all", until: null, transactions: 6, income: 1507, expense: -400, opening: 0, net: 1107, length: 26, ends: [{ income: 1000, balance: 1000 }, { income: 7, balance: 1107 }] });
  expect(seen({ p: "lastmonth" })).toMatchObject({
    key: "lastmonth", until: "2026-05-31", transactions: 3, income: 500, expense: -300, opening: 900, net: 1100, own: { opening: 900, net: 1100 }, length: 31,
    ends: [{ income: 500, expense: 0, balance: 1400 }, { income: 0, expense: -300, balance: 1100 }],
  });
  expect(seen({ p: "1m" })).toMatchObject({ until: null, opening: 1100, net: 1107, transactions: 1, income: 7, expense: 0, length: 15, last: { from: "2026-06-15", to: "2026-06-15" } });
  expect(seen({ from: "2026-05-31", to: "2026-04-30" })).toMatchObject({ key: "custom", transactions: 4, income: 500, expense: -400, length: 32 });
  expect(seen({ from: "2025-01-01", to: "2025-12-31" })).toMatchObject({ until: "2025-12-31", opening: 1000, net: 1000, transactions: 0, income: 0, expense: 0 });
  expect(seen({ from: "2025-01-01", to: "2025-12-31" }).lastAt).toStartWith("2024-05-05");
  expect(seen({ from: "2023-01-01", to: "2023-12-31" })).toMatchObject({ opening: 0, net: 0, lastAt: null });
  expect(seen({ from: "2026-01-10", to: "2026-05-20" })).toMatchObject({
    net: 1400,
    length: 5, first: { key: "2026-01", from: "2026-01-10", to: "2026-01-31" }, last: { key: "2026-05", from: "2026-05-01", to: "2026-05-20" },
    ends: [{ balance: 1000 }, { income: 500, balance: 1400 }],
  });
});

test("money in and out add up to the balance after they are converted", () => {
  const amounts = [[1, 1, -1], [100, -33, -33], [7, 5], [-7, -5], [3, -3], [1], [-1]];
  for (const list of amounts) {
    const docs = docsOf(mine, { puts: [black, ...list.map((n, i) => tx(black.id, 980, `2026-0${i + 1}-01T10:00:00.000Z`, n * 101))] });
    const l = buildLedger({ docs, rates: [{ quote: 840, day: "2026-01-01", rate: 44.13 }], today: "2026-06-15" });
    const [{ shown: a }] = accounts(l, { search: new URLSearchParams({ c: "840", from: "2026-02-01", to: "2026-06-15" }) }).accounts;
    const [b] = connections(l, { search: new URLSearchParams({ c: "840" }) }).connections.find((c) => c.money.length)!.money;
    expect([a.opening + a.income + a.expense, b.income + b.expense]).toEqual([a.net, b.net]);
    expect([a.income >= 0, a.expense <= 0, b.income >= 0, b.expense <= 0]).toEqual([true, true, true, true]);
  }
});

test("balances are shown in the asked currency, and a missing rate is reported", () => {
  const docs = docsOf(mine, { puts: [black, dollar, tx(black.id, 980, "2026-01-05T10:00:00.000Z", 5000), tx(dollar.id, 840, "2026-01-05T10:00:00.000Z", 200)] });
  const shown = (rates: { quote: number; day: string; rate: number }[], c?: string) => {
    const r = accounts(buildLedger({ docs, rates }), { search: new URLSearchParams(c ? { c } : {}) });
    return { show: r.show, missing: r.missingRates, by: Object.fromEntries(r.accounts.map((a) => [a.title, [a.shown.net, a.shown.currency]])) };
  };
  const rates = [{ quote: 840, day: "2026-01-01", rate: 40 }, { quote: 840, day: "2026-02-01", rate: 50 }];
  expect(shown(rates)).toEqual({ show: 980, missing: false, by: { black: [5000, 980], dollar: [10000, 980] } });
  expect(shown(rates, "840")).toEqual({ show: 840, missing: false, by: { black: [100, 840], dollar: [200, 840] } });
  expect(shown([])).toEqual({ show: 980, missing: true, by: { black: [5000, 980], dollar: [200, 840] } });
});

test("transactions can be opened for one account by its id", () => {
  expect(transactions(ledger, { search: new URLSearchParams({ account: joint.id }) }).filter.accounts).toEqual([joint.id]);
});

test("an account's details cover one period and add up to its money in and out", () => {
  const card = account(mine.id!, "card", 980), euro = account(mine.id!, "euro", 978);
  const paid = (parentId: string, currency: number, date: string, amount: number, category: string | null, status = "booked") => {
    const doc = tx(parentId, currency, date, amount, status);
    return { ...doc, body: { ...doc.body, category } } as Put;
  };
  const l = buildLedger({
    docs: docsOf(mine, { puts: [
      card, euro,
      put("category", { name: "Food", groupId: null, color: "green", icon: "🛒", sort: 0 }),
      paid(card.id, 980, "2026-04-10T10:00:00.000Z", 1000, "Salary"),
      paid(card.id, 980, "2026-05-03T10:00:00.000Z", -700, "Food"),
      paid(card.id, 980, "2026-05-03T12:00:00.000Z", 200, null),
      paid(card.id, 980, "2026-05-20T10:00:00.000Z", 900, "Salary"),
      paid(card.id, 980, "2026-05-21T10:00:00.000Z", -100, "Food"),
      paid(card.id, 980, "2026-05-22T10:00:00.000Z", -5000, "Food", "information"),
      paid(card.id, 980, "2026-06-02T10:00:00.000Z", -50, null),
      paid(euro.id, 978, "2026-05-04T10:00:00.000Z", -10, "Food"),
    ] }),
    rates: [{ quote: 978, day: "2026-01-01", rate: 50 }], today: "2026-06-15",
  });
  const may = { from: "2026-05-01", to: "2026-05-31" };
  const one = accountDetails(l, card.id, 980, may);
  expect(one).toMatchObject({
    first: "2026-05-03", last: "2026-05-22", pace: { every: "day", count: 31 },
    highest: { value: 1400, day: "2026-05-20" }, lowest: { value: 500, day: "2026-05-03" },
    income: { transactions: 2, biggest: { value: 900, day: "2026-05-20" } },
    expense: { transactions: 3, biggest: { value: -700, day: "2026-05-03" }, categories: [{ name: "Food", icon: "🛒", value: -800, transactions: 2 }] },
  });
  expect(one.income.categories.map((c) => [c.name, c.value])).toEqual([["Salary", 900], [null, 200]]);
  expect(one.latest.map((e) => [e.day, e.value, e.moved])).toEqual([
    ["2026-05-22", -5000, false], ["2026-05-21", -100, true], ["2026-05-20", 900, true], ["2026-05-03", 200, true], ["2026-05-03", -700, true],
  ]);

  const all = accountDetails(l, null, 980, { from: null, to: null });
  expect(all.expense.categories.map((c) => [c.name, c.value])).toEqual([["Food", -1300], [null, -50]]);
  expect(all).toMatchObject({ highest: { value: 1000, day: "2026-04-10" }, lowest: { value: 0, day: "2026-05-04" }, pace: { every: "month" } });
  expect(all.latest.find((e) => e.account === "euro")).toMatchObject({ value: -500, currency: 980, own: { value: -10, currency: 978 } });

  const quiet = accountDetails(l, card.id, 980, { from: "2026-05-05", to: "2026-05-10" });
  expect(quiet).toMatchObject({ first: null, latest: [], pace: null, highest: { value: 500 }, lowest: { value: 500 }, income: { transactions: 0, biggest: null, categories: [] } });

  const rates = [{ quote: 978, day: "2022-01-01", rate: 29 }, { quote: 978, day: "2026-01-01", rate: 50 }];
  const old = buildLedger({ docs: docsOf(mine, { puts: [card, euro, tx(euro.id, 978, "2022-02-01T10:00:00.000Z", 100), tx(card.id, 980, "2026-02-01T10:00:00.000Z", 3500)] }), rates, today: "2026-06-15" });
  expect(accountDetails(old, null, 980, { from: null, to: null }).income).toMatchObject({ biggest: { value: 5000, day: "2022-02-01" }, categories: [{ value: 8500 }] });
});

test("a rule opens exactly the transactions it matched", () => {
  const rule = createRule(none, { name: "Cards", setExcluded: true, conditions: [{ field: "account", op: "equals", value: "black" }] });
  const l = buildLedger({ docs: { ...ledger.docs, rule: rule.puts as never }, rates: [] });
  const [row] = rules(l).rules;
  expect(row).toMatchObject({ name: "Cards", matched: 3 });
  const search = new URLSearchParams(drillHref({ label: row.name, rule: row.id, counted: true }).split("#")[1]);
  const page = transactions(l, { search });
  expect(page.drill?.label).toBe("Cards");
  expect(searchTransactions(l, transactionRows(l), page).rows.map((r) => r.account)).toEqual(["black", "black", "black"]);
});

test("at the weekend exchange rates show the last working day", () => {
  const list = [["2026-12-23", 45.13], ["2026-12-24", 44.99], ["2026-12-25", 44.96], ["2026-12-26", 44.96], ["2026-12-27", 44.96]] as const;
  const r = rates(buildLedger({ docs: docsOf({ puts: [uah] }), rates: list.map(([day, rate]) => ({ quote: 840, day, rate })) }));
  expect([r.latest?.day, r.previous?.day]).toEqual(["2026-12-25", "2026-12-24"]);
  expect(r.table.map((x) => [x.day, x.before])).toEqual([["2026-12-25", 44.99], ["2026-12-24", 45.13], ["2026-12-23", null]]);
});

test("exchange rates between any two currencies", () => {
  const list = [
    { quote: 978, day: "2026-12-23", rate: 49 }, { quote: 203, day: "2026-12-24", rate: 2 }, { quote: 978, day: "2026-12-24", rate: 50 },
    { quote: 978, day: "2026-12-25", rate: 51 },
  ];
  const seen = (search: Record<string, string>, ...puts: Put[]) => {
    const r = rates(buildLedger({ docs: docsOf({ puts }), rates: list }), { search: new URLSearchParams(search) });
    return [r.quote, r.base, r.unit, r.series.map((x) => [x.day, x.rate])];
  };
  expect(seen({ c: "978", to: "203", p: "all" })).toEqual([978, 203, 1, [["2026-12-24", 25], ["2026-12-25", 25.5]]]);
  expect(seen({ c: "980", to: "978", p: "all" })).toEqual([980, 978, 100, [["2026-12-23", 1 / 49], ["2026-12-24", 1 / 50], ["2026-12-25", 1 / 51]]]);
  expect(seen({ c: "978", to: "978" }).slice(0, 2)).toEqual([840, 978]);
  expect(seen({}).slice(0, 2)).toEqual([978, 840]);
  expect(seen({}, uah).slice(0, 2)).toEqual([840, 980]);
});

test("a widget's name follows its settings until it has its own", () => {
  const named = (search: Record<string, string>) => report(none, { id: "new", search: new URLSearchParams(search) }).suggestedName;
  expect(named({ metric: "out", group: "category", chart: "ranked" })).toBe("Spending by category");
  expect(named({ metric: "out", group: "month", split: "categoryGroup", chart: "stacked" })).toBe("Spending by category group, monthly");
  expect(named({ metric: "net", group: "month", chart: "bars" })).toBe("Income vs spending by month");
  expect(named({ metric: "balance", group: "month", chart: "line" })).toBe("Balance over time");
  expect(named({ metric: "balance", group: "account", chart: "donut" })).toBe("Balance by account");
  expect(named({ metric: "in", chart: "stat" })).toBe("Income");
  expect(named({ metric: "out", group: "month", chart: "bars", cum: "1" })).toBe("Spending by month, running total");
  expect(named({ metric: "out", group: "day", chart: "heatmap" })).toBe("Spending calendar");
  expect(named({ metric: "out", chart: "ranked", name: "Where it goes" })).toBe("Where it goes");

  const old = (name: string, search: Record<string, string> = {}) => {
    const saved = report(none, { id: "new", search: new URLSearchParams({ metric: "out", group: "month", chart: "bars", cum: "1" }) }).config;
    const widget = put("widget", { name, config: saved } as never);
    return report(buildLedger({ docs: docsOf({ puts: [widget] }), rates: [] }), { id: widget.id, search: new URLSearchParams(search) }).suggestedName;
  };
  expect(old("Spending by month")).toBe("Spending by month");
  expect(old("Spending by month", { metric: "in" })).toBe("Income by month, running total");
  expect(old("Mine", { metric: "in" })).toBe("Mine");
});

test("a new widget by month goes oldest first, by category largest first", () => {
  const sort = (search: Record<string, string>) => report(none, { id: "new", search: new URLSearchParams(search) }).config.sort;
  expect(sort({ group: "month", chart: "table" })).toEqual({ by: "date", dir: "asc" });
  expect(sort({ group: "month", chart: "table", sortBy: "value", sortDir: "desc" })).toEqual({ by: "value", dir: "desc" });
  expect(sort({ group: "category", chart: "table" })).toEqual({ by: "value", dir: "desc" });
});

test("things: sold ones last, sums only of what is known, left to pay never above the price", () => {
  const refund = tx(black.id, 980, "2026-05-01T10:00:00.000Z", 5000);
  const payment = tx(black.id, 980, "2026-05-02T10:00:00.000Z", -3000);
  const thing = (name: string, price: string, more: object = {}) => {
    const made = createAsset(none, assetFields({ name, price, currency: "980" }));
    return { puts: made.puts.map((p) => ({ ...p, body: { ...(p.body as object), ...more } }) as Put) };
  };
  const l = buildLedger({
    docs: docsOf(mine, { puts: [black, refund, payment] },
      thing("Sold", "900", { currentPrice: 10000, soldPrice: 45000, soldOn: "2026-06-02", purchases: [payment.id] }),
      thing("Desk", "100", { currentPrice: 8000 }), thing("Laptop", "500", { currentPrice: 60000, usedPrice: 25000, purchases: [payment.id] }), thing("Lamp", "70", { purchases: [refund.id] })),
    rates: [],
  });
  const { items } = things(l);
  expect(items.map((i) => [i.name, i.left])).toEqual([["Laptop", 47000], ["Desk", 0], ["Lamp", 7000], ["Sold", 0]]);
  expect(sumThings(items)).toEqual({
    price: { count: 4, amount: 157000, price: 157000 },
    current: { count: 2, amount: 68000, price: 60000 },
    used: { count: 1, amount: 25000, price: 50000 },
    left: { count: 2, amount: 54000, price: 57000 },
    sold: { count: 1, amount: 45000, price: 90000 },
  });
});

test("a number shows the months behind it, newest first", () => {
  const behind = (range: string) => report(ledger, { id: "new", search: new URLSearchParams({ metric: "out", chart: "stat", range }) }).numbers.data;
  expect(behind("m:2026-03").rows.map((r) => r.key)).toEqual(["2026-03", "2026-02"]);
  expect(behind("m:2026-03").totals).toBeNull();
  expect(behind("m:2026-02").rows.map((r) => [r.key, r.value])).toEqual([["2026-02", -1200]]);
});

test("a new widget starts from choices that keep their name", () => {
  expect(builder(none).empty).toBe(true);
  const { empty, starters } = builder(ledger);
  expect(empty).toBe(false);
  expect(starters.length).toBeGreaterThanOrEqual(10);
  expect(new Set(starters.map((s) => s.title)).size).toBe(starters.length);
  expect(starters.some((s) => s.config.group === "categoryGroup" || s.config.split === "categoryGroup")).toBe(false);
  for (const s of starters) expect(report(ledger, { id: "new", search: new URLSearchParams(s.params) }).suggestedName).toBe(s.params.name);
});
