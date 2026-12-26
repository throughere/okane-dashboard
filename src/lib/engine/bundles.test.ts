import { expect, test } from "bun:test";
import { createConnection, put } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { bundleDaily } from "./bundles.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs } from "./model.ts";
import { searchTransactions, transactionRows, transactions } from "./pages.ts";

const PAID = "Return PAID USD Class R IE000H9J0QX4", FEE = "Service Fee Charged USD Class IE000H9J0QX4";

const none = buildLedger({ docs: {}, rates: [] });
const revolut = createConnection(none, { provider: "revolut", label: "Revolut" });
const monobank = createConnection(none, { provider: "monobank", label: "Monobank" });
const account = (title: string, parentId: string) => put("account", { title, type: "CARD", currency: 840, externalId: title }, { parentId });
const savings = account("savings", revolut.id!), card = account("card", monobank.id!);

let n = 0;
const tx = (day: string, amount: number, description: string, edit: object | null = null, parentId = savings.id) =>
  put("transaction", {
    externalId: `t${++n}`, date: `${day}T02:00:00.000Z`, amount, currency: 840, originalAmount: null, originalCurrency: null,
    description, mcc: null, category: null, status: "booked", commission: null, edit,
  }, { parentId });

const docs: Docs = {};
for (const p of [
  ...revolut.puts, ...monobank.puts, savings, card,
  tx("2026-12-05", 12, PAID, { category: "Interest" }), tx("2026-12-05", -4, FEE, { category: "Service fee" }),
  tx("2026-12-04", 42500, "BUY USD Class R IE000H9J0QX4"),
  tx("2026-12-03", 6, PAID, { category: "Interest" }), tx("2026-12-03", -2, FEE, { category: "Service fee" }),
  tx("2026-10-31", 5, PAID, { category: "Interest" }),
  tx("2026-10-30", 7, PAID, { note: "first" }),
  tx("2026-10-29", 5, PAID), tx("2026-10-28", 5, PAID),
  tx("2026-10-27", 5, PAID, { excluded: true }),
  tx("2026-10-26", 3, PAID),
  tx("2026-12-02", 1, PAID, null, card.id), tx("2026-12-01", 1, PAID, null, card.id),
]) ((docs[p.kind] ??= []) as Put[]).push(p);
const l = buildLedger({ docs, rates: [], today: "2026-12-15" });

const list = (search = "", open: string[] = []) => {
  const page = transactions(l, { search: new URLSearchParams(search) });
  const found = searchTransactions(l, transactionRows(l), page);
  return { found, lines: bundleDaily(found.rows, page.filter.sort, new Set(open)) };
};
const show = (search?: string, open?: string[]) =>
  list(search, open).lines.map((r) => [r.day, r.amount, r.bundle?.count ?? (r.inside ? "inside" : "alone")]);
const ofSavings = `account=${savings.id}`;

test("daily interest and fees between other transactions of the account become one row, however long it takes", () => {
  expect(show(ofSavings)).toEqual([
    ["2026-12-05", 8, 2],
    ["2026-12-04", 42500, "alone"],
    ["2026-12-03", 9, 3],
    ["2026-10-30", 7, "alone"],
    ["2026-10-29", 10, 2],
    ["2026-10-27", 5, "alone"],
    ["2026-10-26", 3, "alone"],
  ]);
  expect(list(ofSavings).lines[2].bundle).toMatchObject({ from: "2026-10-31", to: "2026-12-03" });
});

test("other accounts don't split a run, and only Revolut is grouped", () => {
  expect(show().filter((r) => typeof r[2] === "number")).toEqual([["2026-12-05", 8, 2], ["2026-12-03", 9, 3], ["2026-10-29", 10, 2]]);
  expect(show(`account=${card.id}`)).toEqual([["2026-12-02", 1, "alone"], ["2026-12-01", 1, "alone"]]);
});

test("a row of both names both categories, a row of one kind keeps the bank's payee", () => {
  const both = list(ofSavings).lines[0], fees = list(`${ofSavings}&dir=out`).lines[0];
  expect([both.description, both.category, both.bundle?.categories]).toEqual(["Interest after fees", "Interest", ["Interest", "Service fee"]]);
  expect([fees.description, fees.amount, fees.bundle?.categories]).toEqual([FEE, -6, ["Service fee"]]);
});

test("a row without fees doesn't speak of fees", () => {
  const rows = list(`${ofSavings}&dir=in`).found.rows.filter((r) => r.day > "2026-12-02" && r.amount < 100);
  const named = rows.map((r, i) => ({ ...r, description: `${r.description} ${i}` }));
  expect(bundleDaily(named, { by: "date", dir: "desc" }, new Set())[0].description).toBe("Interest");
});

test("an open row is followed by its transactions, in the list's order", () => {
  const { id } = list(ofSavings).lines[2];
  expect(show(ofSavings, [id]).slice(2, 7)).toEqual([
    ["2026-12-03", 9, 3],
    ["2026-12-03", 6, "inside"],
    ["2026-12-03", -2, "inside"],
    ["2026-10-31", 5, "inside"],
    ["2026-10-30", 7, "alone"],
  ]);
  expect(show(`${ofSavings}&sort=amount:asc`, [id]).filter((r) => r[2] === "inside").map((r) => r[1])).toEqual([-2, 5, 6]);
});

test("rows are sorted by the sum, and filters apply before grouping", () => {
  expect(show(`${ofSavings}&sort=amount:desc`).map((r) => r[1])).toEqual([42500, 10, 9, 8, 7, 5, 3]);
  expect(show(`${ofSavings}&from=2026-12-01&to=2026-12-03`)).toEqual([["2026-12-03", 4, 2]]);
});

test("grouping keeps every transaction and the total", () => {
  const { found, lines } = list();
  expect(lines.reduce((sum, r) => sum + (r.bundle?.count ?? 1), 0)).toBe(found.rows.length);
  expect(lines.reduce((sum, r) => sum + r.amount, 0)).toBe(found.rows.reduce((sum, r) => sum + r.amount, 0));
});
