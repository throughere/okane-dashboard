import { expect, test } from "bun:test";
import { buildLedger } from "#lib/engine/ledger.ts";
import { OWN_OUT } from "#lib/engine/mirrors.ts";
import type { Bodies, Docs, TxEdit } from "#lib/engine/model.ts";
import type { Put } from "../codec.ts";
import * as c from "./index.ts";

const ledger = (...changes: c.Change[]) => {
  const docs: Docs = {};
  for (const p of changes.flatMap((ch) => ch.puts)) ((docs[p.kind] ??= []) as Put[]).push(p);
  return buildLedger({ docs, rates: [] });
};
const message = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
};

const cash = c.ensureCashConnection(ledger());
const wallet = cash.puts.find((p) => p.kind === "account")!.id;
const entry = (amount: string, date = "2026-03-01T10:00") => c.createManualTransaction(ledger(cash), { accountId: wallet, date, amount });

test("a cash entry needs an amount and a real time", () => {
  expect(entry("-1,250").puts[0].body).toMatchObject({ amount: -125000 });
  for (const v of ["", "0", "0.00"]) expect(message(() => entry(v))).toBe("Enter an amount");
  expect(message(() => entry("5", "2026-03-01T25:99"))).toBe("Enter a time like 09:30");
  expect(message(() => entry("5", ""))).toBe("Enter a date");
});

test("adding the same cash entry twice keeps one", () => {
  const id = crypto.randomUUID();
  const add = (l: ReturnType<typeof ledger>, amount: string) => c.createManualTransaction(l, { id, accountId: wallet, date: "2026-03-01T10:00", amount }).puts[0];
  const first = add(ledger(cash), "-5"), second = add(ledger(cash, c.change([first])), "-7");
  expect([second.id, second.ext]).toEqual([first.id, first.ext]);
  expect(second.body).toMatchObject({ amount: -700 });
});

test("editing a cash entry", () => {
  const typed = c.createManualTransaction(ledger(cash), { accountId: wallet, date: "2026-03-01T10:00", amount: "-5", description: "Market" });
  const all = ledger(cash, typed);
  const save = (amount: string, description = "Market") => c.saveOverride(all, { id: typed.id, date: "2026-03-01T10:00", amount, description, status: "booked" });
  for (const v of ["", "0", "abc"]) expect(message(() => save(v))).toBe("Enter an amount");
  expect(ledger(cash, save("-5", "")).txs[0].description).toBeNull();
  expect(save("-5").puts).toEqual([]);
});

test("only cash entries can be deleted", () => {
  const typed = entry("-5");
  expect(c.deleteManualTransaction(ledger(cash, typed), { id: typed.id })).toMatchObject({ puts: [], deletes: [typed.id] });

  const bank = c.createConnection(ledger(), { provider: "monobank" });
  const card = c.put("account", { title: "Card", type: "CARD", currency: 980, externalId: "card" }, { parentId: bank.id! });
  const paid = c.put("transaction", { ...(typed.puts[0] as Put<"transaction">).body, externalId: "1" }, { parentId: card.id });
  const all = ledger(cash, bank, c.change([card, paid]));
  expect(message(() => c.deleteManualTransaction(all, { id: paid.id }))).toBe("Only cash entries can be deleted");
});

test("a cash entry that is already gone counts as deleted", () => {
  expect(c.deleteManualTransaction(ledger(cash), { id: entry("-5").id })).toEqual(c.none("Deleted"));
});

test("one category can be set for many transactions and taken back", () => {
  const [a, b, d] = ["-5", "-6", "-7"].map((amount) => entry(amount).puts[0]);
  const noted = { ...b, body: { ...(b.body as Bodies["transaction"]), edit: { note: "x" } } } as Put;
  const before = ledger(cash, c.change([a, noted, d]));
  const edits = (l: ReturnType<typeof ledger>, ids: string[]) => ids.map((id) => l.txById.get(id)!.doc.body.edit);
  const set = c.setCategories(before, { ids: [a.id, b.id, "gone"], category: "Food" });
  const after = ledger(cash, c.change([...set.puts, d]));
  expect(edits(after, [a.id, b.id, d.id])).toEqual([{ category: "Food" }, { note: "x", category: "Food" }, null]);
  expect(c.setCategories(after, { ids: [a.id, b.id], category: "Food" })).toEqual(c.none("Saved"));

  const old = [a.id, b.id].map((id) => ({ id, edit: before.txById.get(id)!.doc.body.edit }));
  const undone = c.restoreEdits(after, { before: old, category: "Food" });
  expect(edits(ledger(cash, undone), [a.id, b.id])).toEqual([null, { note: "x" }]);
  expect(c.restoreEdits(after, { before: old, category: "Taxi" })).toEqual(c.none("Undone"));
});

test("an own transfer found at import isn’t an edit, and undoing edits keeps it", () => {
  const { puts: [added] } = entry("-5");
  const cleared = (category: string | null, edit: TxEdit) => {
    const l = ledger(cash, c.change([{ ...added, body: { ...(added.body as Bodies["transaction"]), category, edit } } as Put]));
    const [put] = c.clearOverride(l, { id: added.id }).puts;
    return l.txById.get(added.id)!.edited ? (put.body as Bodies["transaction"]).edit : put;
  };
  const own = { category: OWN_OUT };
  expect([null, OWN_OUT].map((category) => cleared(category, own))).toEqual([undefined, undefined] as never);
  expect([null, OWN_OUT].map((category) => cleared(category, { ...own, note: "x" }))).toEqual([own, own]);
  expect([OWN_OUT, "Shops"].map((category) => cleared(category, { category: "Food" }))).toEqual([own, null]);
  expect(cleared("Shops", own)).toBeNull();
});
