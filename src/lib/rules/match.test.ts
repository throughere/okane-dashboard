import { expect, test } from "bun:test";
import { compileConditions, conditionProblem, ruleRunner, type Candidate, type Condition, type RuleRow } from "./match.ts";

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

const rule = (id: string, field: Condition["field"], value: string, does: Partial<RuleRow>): RuleRow => ({
  id, name: id, priority: 1, enabled: true, conditions: [{ field, op: "equals", value }], match: "all",
  set_category: null, set_description: null, set_excluded: null, created_at: new Date(0), ...does,
});

test("rules run one after another, the first value stays", () => {
  const rename = rule("a", "description", "bolt", { set_description: "Taxi" });
  const sort = rule("b", "description", "taxi", { set_category: "Transport" });
  const late = rule("c", "category", "transport", { set_category: "Other", set_description: "Other", set_excluded: true });
  const idle = rule("d", "category", "transport", { set_category: "Other" });
  expect(ruleRunner([rename, sort, late, idle])(tx())).toEqual({ ruleIds: ["a", "b", "c"], category: "Transport", description: "Taxi", excluded: true });
  expect(ruleRunner([sort, rename])(tx())).toEqual({ ruleIds: ["a"], category: null, description: "Taxi", excluded: null });
  expect(ruleRunner([{ ...rename, enabled: false }, sort])(tx()).ruleIds).toEqual([]);
});
