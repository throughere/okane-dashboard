import { expect, test } from "bun:test";
import { compileConditions, conditionProblem, type Candidate, type Condition } from "./match.ts";

const tx = (o: Partial<Candidate> = {}): Candidate => ({
  id: "t", description: "Bolt", category: null, mcc: null, amount: -25000n, currency: 980, provider: "monobank", account: "Black", ...o,
});
const hit = (c: Condition, o?: Partial<Candidate>) => compileConditions([c])(tx(o));

test("an empty merchant code never matches a comparison", () => {
  expect(hit({ field: "mcc", op: "lt", value: "2000" })).toBe(false);
  expect(hit({ field: "mcc", op: "gt", value: "-1" })).toBe(false);
  expect(hit({ field: "mcc", op: "lt", value: "2000" }, { mcc: 1520 })).toBe(true);
  expect(hit({ field: "mcc", op: "lt", value: "2000" }, { mcc: 5411 })).toBe(false);
});

test("comparisons read numbers the way people write them", () => {
  expect(hit({ field: "amount", op: "lt", value: "−200,5" })).toBe(true);
  expect(hit({ field: "amount", op: "gt", value: "-1 000" })).toBe(true);
  expect(conditionProblem({ field: "amount", op: "gt", value: "−1 000,50" })).toBeNull();
  expect(conditionProblem({ field: "amount", op: "gt", value: "a lot" })).toBe("Enter a number");
});

test("an amount with thousands is read whole", () => {
  for (const value of ["100,000", "100 000", "100.000,00", "100,000.00"]) {
    expect(hit({ field: "amount", op: "gt", value }, { amount: 5000000n })).toBe(false);
    expect(hit({ field: "amount", op: "gt", value }, { amount: 10000001n })).toBe(true);
    expect(hit({ field: "amount", op: "equals", value }, { amount: 10000000n })).toBe(true);
  }
  expect(hit({ field: "amount", op: "equals", value: "−250,00" })).toBe(true);
  expect(hit({ field: "amount", op: "not_equals", value: "-250.0" })).toBe(false);
  expect(conditionProblem({ field: "amount", op: "equals", value: "a lot" })).toBe("Enter a number");
});
