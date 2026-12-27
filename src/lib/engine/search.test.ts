import { expect, test } from "bun:test";
import { createConnection, put, setCategory, type Change } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { DEFAULT_NUMBER_FORMAT, useNumberFormat } from "#lib/numbers.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs } from "./model.ts";
import { searchTransactions, transactionRows, transactions } from "./pages.ts";

const docsOf = (...changes: Pick<Change, "puts">[]) => {
  const docs: Docs = {};
  for (const p of changes.flatMap((c) => c.puts)) ((docs[p.kind] ??= []) as Put[]).push(p);
  return docs;
};

const none = buildLedger({ docs: {}, rates: [] });
const bank = createConnection(none, { provider: "monobank", label: "Bank" });
const account = (title: string, currency: number) => put("account", { title, type: "CARD", currency, externalId: title }, { parentId: bank.id! });
const card = account("card", 980), euro = account("euro", 978);

let n = 0;
const tx = (parentId: string, currency: number, day: string, amount: number, description: string, category: string | null, more: object = {}) =>
  put("transaction", {
    externalId: `t${++n}`, date: `${day}T10:00:00.000Z`, amount, currency, originalAmount: null, originalCurrency: null,
    description, mcc: null, category, status: "booked", commission: null, edit: null, ...more,
  }, { parentId });

const lunch = tx(card.id, 980, "2026-05-03", -130868, "Lunch", "Food");
const docs = docsOf(bank, { puts: [
  card, euro, lunch,
  tx(card.id, 980, "2026-05-04", 500000, "Employer", "Salary"),
  tx(card.id, 980, "2026-04-30", -2000, "Bakery", "Food", { edit: { note: "birthday cake" } }),
  tx(card.id, 980, "2026-05-05", -7000, "Shop", null, { edit: { excluded: true } }),
  tx(card.id, 980, "2026-05-06", -9000, "Hold", null, { status: "information" }),
  tx(euro.id, 978, "2026-05-07", -1000, "Bistro", "Food"),
] });
const l = buildLedger({
  docs, today: "2026-06-15",
  rates: [{ quote: 978, day: "2026-01-01", rate: 50 }, { quote: 978, day: "2026-06-01", rate: 60 }],
});

const find = (search: string) => {
  const page = transactions(l, { search: new URLSearchParams(search) });
  return searchTransactions(l, transactionRows(l), page);
};
const names = (search: string) => find(search).rows.map((r) => r.description);

test("several accounts and several categories can be picked at once", () => {
  expect(names("")).toEqual(["Bistro", "Hold", "Shop", "Employer", "Lunch", "Bakery"]);
  expect(names("category=Food")).toEqual(["Bistro", "Lunch", "Bakery"]);
  expect(names("category=Food&category=Salary&p=m:2026-05")).toEqual(["Bistro", "Employer", "Lunch"]);
  expect(names(`category=Food&account=${card.id}`)).toEqual(["Lunch", "Bakery"]);
  expect(names("category=__none")).toEqual(["Hold", "Shop"]);
  expect(names("from=2026-05-04&to=2026-05-05")).toEqual(["Shop", "Employer"]);
  expect(names("from=2026-05-06")).toEqual(["Bistro", "Hold"]);
  expect(names("dir=in")).toEqual(["Employer"]);
});

test("every column has its own search", () => {
  expect(names("q=LUNCH")).toEqual(["Lunch"]);
  expect(names("q=birthday")).toEqual(["Bakery"]);
  expect(names("q=salary")).toEqual([]);
  expect(names("qc=salary")).toEqual(["Employer"]);
  expect(names("qc=uncat")).toEqual(["Hold", "Shop"]);
  expect(names("qa=euro")).toEqual(["Bistro"]);
  expect(names("qa=bank card&qc=food")).toEqual(["Lunch", "Bakery"]);
  expect(names("qd=2026.05.04")).toEqual(["Employer"]);
  expect(names("qd=apr 2026")).toEqual(["Bakery"]);
  expect(names("qm=1,308.68")).toEqual(["Lunch"]);
  expect(names("qm=1308,6")).toEqual(["Lunch"]);
  expect(names("qm=-1308")).toEqual(["Lunch"]);
  expect(names(`qm=${encodeURIComponent("+1308")}`)).toEqual([]);
  expect(names("qm=eur")).toEqual(["Bistro"]);
  expect(names("q=nothing")).toEqual([]);
});

test("dates can be searched day first", () => {
  expect(names("qd=04.05.2026")).toEqual(["Employer"]);
  expect(names("qd=2026-05-04")).toEqual(["Employer"]);
});

test("accents don't matter", () => {
  const lines = buildLedger({ docs: docsOf({ puts: [...bank.puts, card, tx(card.id, 980, "2026-05-03", -100, "Lítačka", "Київ")] }), rates: [] });
  const count = (search: string) => {
    const page = transactions(lines, { search: new URLSearchParams(search) });
    return searchTransactions(lines, transactionRows(lines), page).rows.length;
  };
  expect(["q=litacka", "q=LÍTAČKA", "qc=Київ", "qc=київ", "q=letacka"].map(count)).toEqual([1, 1, 1, 1, 0]);
});

test("the amount search knows figures and currencies, and nothing else", () => {
  const by = (text: string) => names(new URLSearchParams({ qm: text }).toString());
  for (const text of ["€", "eur", "E"]) expect([text, by(text)]).toEqual([text, ["Bistro"]]);
  for (const text of ["₴5 000", "5000 uah", "+5,000.00", "₴5.000,00", "5000,0"]) expect([text, by(text)]).toEqual([text, ["Employer"]]);
  for (const text of ["?!", ">20", "abc 1", "1.3.0", "5000 eur"]) expect([text, by(text)]).toEqual([text, []]);
  expect(by("+")).toEqual(["Employer"]);
});

test("the amount search finds figures the way they are shown", () => {
  useNumberFormat(() => "1.234,56");
  try {
    for (const text of ["5.000", "5.000,00", "5000,0", "₴5 000"]) expect([text, names(new URLSearchParams({ qm: text }).toString())]).toEqual([text, ["Employer"]]);
  } finally {
    useNumberFormat(() => DEFAULT_NUMBER_FORMAT);
  }
});

test("amounts are compared in the shown currency and marks add up", () => {
  expect(names("c=980&min=100&max=1500")).toEqual(["Bistro", "Lunch"]);
  expect(names("c=980&min=1308.68&max=1308.68")).toEqual(["Lunch"]);
  expect(names("c=980&min=1500&max=100")).toEqual(["Bistro", "Lunch"]);
  expect(find("c=999")).toMatchObject({ show: 980 });
  expect([find("min=1&mc=978").show, find("max=1&mc=978").show, find("mc=978").show, find("min=1&mc=978&c=980").show]).toEqual([978, 978, 980, 980]);
  expect(names("only=note")).toEqual(["Bakery"]);
  expect(names("only=excluded&only=information")).toEqual(["Hold", "Shop"]);
  expect(names("sort=amount:desc")).toEqual(["Employer", "Bakery", "Shop", "Hold", "Bistro", "Lunch"]);
  expect(names("sort=description:asc")).toEqual(["Bakery", "Bistro", "Employer", "Hold", "Lunch", "Shop"]);
});

test("totals skip what is not counted and use each day's rate", () => {
  const all = find("");
  expect(all).toMatchObject({ show: 980, totals: { transactions: 6, skipped: 2, missing: 0, income: 500000, expense: -182868 } });
  expect(all.totals.own).toEqual([{ currency: 978, income: 0, expense: -1000 }, { currency: 980, income: 500000, expense: -132868 }]);
  expect(find(`account=${euro.id}`)).toMatchObject({ show: 978, totals: { expense: -1000 } });
  expect(find(`account=${euro.id}&min=400`)).toMatchObject({ show: 980, totals: { expense: -50000 } });
  expect(find(`account=${euro.id}&c=980`)).toMatchObject({ show: 980, totals: { expense: -50000 } });
});

test("each choice shows how many transactions it would add", () => {
  const { counts } = find("category=Food&p=m:2026-05");
  expect(Object.fromEntries(counts.categories)).toEqual({ Food: 2, Salary: 1, __none: 2 });
  expect(Object.fromEntries(counts.accounts)).toEqual({ [card.id]: 1, [euro.id]: 1 });
  expect(Object.fromEntries(find("").counts.marks)).toEqual({ note: 1, edited: 2, excluded: 1, information: 1 });
});

test("changing only the category keeps the other edits", () => {
  const cake = l.txs.find((t) => t.description === "Bakery")!;
  const saved = setCategory(l, { id: cake.id, category: "Gifts" }).puts[0] as Put<"transaction">;
  expect(saved.body.edit).toEqual({ note: "birthday cake", category: "Gifts" });
  expect((setCategory(l, { id: cake.id, category: "" }).puts[0] as Put<"transaction">).body.edit).toEqual({ note: "birthday cake", category: "" });
  expect(setCategory(l, { id: cake.id, category: "Food" }).puts).toEqual([]);
});

test("a dashboard link sets the period, and the period can be changed", () => {
  const spec = { label: "Spending", counted: true, currency: 980, direction: "out", from: "2026-01-01", to: "2026-12-31" };
  const open = (more: object = {}, also = "") => {
    const search = `d=${encodeURIComponent(JSON.stringify({ ...spec, ...more }))}${also}`;
    return [transactions(l, { search: new URLSearchParams(search) }).filter.period.label, ...names(search)];
  };
  expect(open()).toEqual(["2026.01.01 – 12.31", "Bistro", "Lunch", "Bakery"]);
  expect(open({ group: "month", key: "2026-04" })).toEqual(["April 2026", "Bakery"]);
  expect(open({ group: "month", key: "2026-04" }, "&p=all")).toEqual(["All time", "Bistro", "Lunch", "Bakery"]);
  expect(open({ from: "2026-01-01", to: "2026-06-15" })[0]).toBe("This year");
  expect(open({ from: null, to: "2026-05-03" })).toEqual(["Until 2026.05.03", "Lunch", "Bakery"]);
});
