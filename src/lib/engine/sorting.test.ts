import { expect, test } from "bun:test";
import { put } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs } from "./model.ts";
import { guesser, uncategorised } from "./sorting.ts";

const bank = put("connection", { provider: "otp", label: "Bank", lastSyncedAt: null });
const card = put("account", { title: "Card", type: "CARD", currency: 980, externalId: "card" }, { parentId: bank.id });
const categories = ["Taxi", "Food", "Refunds"].map((name, sort) => put("category", { name, groupId: null, color: null, icon: null, sort } as never));

let n = 0;
const tx = (day: number, amount: number, description: string | null, category: string | null = null, mcc: number | null = null) =>
  put("transaction", {
    externalId: `s${++n}`, date: `2026-06-${String(day).padStart(2, "0")}T10:00:00.000Z`, amount, currency: 980, originalAmount: null, originalCurrency: null,
    description, mcc, category, status: "booked", commission: null, edit: null,
  } as never, { parentId: card.id });

const ledgerOf = (txs: Put[]) => {
  const docs: Docs = {};
  for (const p of [bank, card, ...categories, ...txs]) ((docs[p.kind] ??= []) as Put[]).push(p);
  return buildLedger({ docs, rates: [], today: "2026-06-30" });
};

test("transactions without a category come by payee, newest first", () => {
  const list = [tx(1, -5, "Uber"), tx(2, -6, "Billa"), tx(3, -7, " UBER "), tx(4, 7, "Uber"), tx(5, -1, null), tx(6, -2, null), tx(7, -3, "Uber", "Taxi")];
  const l = ledgerOf(list);
  const amounts = (piles: ReturnType<typeof uncategorised>) => piles.map((p) => p.txs.map((t) => t.amount));
  expect(amounts(uncategorised(l))).toEqual([[-2], [-1], [7], [-7, -5], [-6]]);
  expect(amounts(uncategorised(l, (t) => t.id !== list[2].id))).toEqual([[-2], [-1], [7], [-6], [-5]]);
});

test("the likely categories start with what the payee had before", () => {
  const known = [tx(1, -5, "Uber", "Taxi"), tx(2, -5, "Billa", "Food"), tx(3, -5, "Rohlik", "Food", 5411), tx(4, -5, "Lidl", "Food"), tx(5, 5, "Uber", "Refunds"), tx(6, -5, "Uber", "Gone")];
  const l = ledgerOf(known), guess = guesser(l);
  const asked = (...args: Parameters<typeof tx>) => guess(ledgerOf([...known, tx(...args)]).txs.at(-1)!);
  expect(asked(7, -9, "uber")).toEqual(["Taxi", "Refunds", "Food"]);
  expect(asked(7, 9, "Uber")[0]).toBe("Refunds");
  expect(asked(7, -9, "Uber *Trip")[0]).toBe("Taxi");
  expect(asked(7, -9, "Tesco", null, 5411)[0]).toBe("Food");
  expect(asked(7, -9, null)).toEqual(["Food", "Taxi"]);
  expect(guesser(ledgerOf([]))(l.txs[0])).toEqual([]);
});
