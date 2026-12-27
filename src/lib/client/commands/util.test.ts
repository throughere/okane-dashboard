import { expect, test } from "bun:test";
import { assetFields, CommandError, fail, fieldOf, instant, parseAmount, readConditions } from "./index.ts";
import { int } from "./util.ts";

const typed = (v: string, code = 980) => {
  try {
    return parseAmount(v, code) / 100;
  } catch (e) {
    return e instanceof CommandError ? e.message : e;
  }
};

test("amounts are read the way people write them", () => {
  for (const v of ["1250", "1,250", "1 250", "1'250", "1,250.00", "1.250,00", "1 250,00", "1 250.00"]) expect([v, typed(v)]).toEqual([v, 1250]);
  for (const v of ["1234.56", "1234,56", "1,234.56", "1.234,56"]) expect([v, typed(v)]).toEqual([v, 1234.56]);
  expect(typed("1,25")).toBe(1.25);
  expect(typed("1.25")).toBe(1.25);
  expect(typed("0,125")).toBe(0.13);
  expect(typed("1,234,567")).toBe(1234567);
  expect(typed("-1,250")).toBe(-1250);
  expect(typed("−1.234,56")).toBe(-1234.56);
});

test("what is not an amount is refused", () => {
  for (const v of ["abc", "12abc", "1.2.3", "1,2,3", "--5", "1.234,567,89", ""]) expect([v, typed(v)]).toEqual([v, "Enter an amount"]);
  expect(typed("999 999 999 999.99")).toBe(999999999999.99);
  for (const v of ["1000000000000", "-1,000,000,000,000", "1e15"]) expect([v, typed(v)]).toEqual([v, "This amount is too big"]);
});

test("an error knows its field", () => {
  const field = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return fieldOf((e as Error).message);
    }
  };
  const thing = { name: "Lamp", price: "5", currency: "980" };
  expect(field(() => parseAmount("abc", 980))).toBe("amount");
  expect(field(() => instant("2026-01-05T99"))).toBe("time");
  expect(field(() => assetFields({ ...thing, name: "" }))).toBe("name");
  expect(field(() => assetFields({ ...thing, usedPrice: "abc" }))).toBe("usedPrice");
  expect(field(() => readConditions([{ field: "description", op: "contains", value: "" }, { field: "description", op: "regex", value: "([" }]))).toBe("value-1");
  expect(field(() => fail("Not found"))).toBeUndefined();
});

test("a number over the limit says the limit", () => {
  const order = (v: string) => int(v, "Order", { fallback: 100, min: 0, max: 100000 });
  expect([order(""), order("100000")]).toEqual([100, 100000]);
  expect(() => order("100001")).toThrow("Order can’t be more than 100,000");
  expect(() => order("-1")).toThrow("Order can’t be less than 0");
  for (const v of ["1.5", "abc"]) expect(() => order(v)).toThrow("Order must be a whole number");
});
