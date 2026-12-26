import { expect, test } from "bun:test";
import { plainNumber, toMinor, UAH } from "./currency.ts";

test("numbers typed with spaces, commas and dots mean the same sum", () => {
  for (const s of ["1234.56", "1234,56", "1 234,56", "1,234.56", "1.234,56", "1 234.56", "1'234.56", "1 234,56"])
    expect(Number(toMinor(plainNumber(s), UAH))).toBe(123456);
  for (const s of ["1,234,567.89", "1.234.567,89"]) expect(Number(toMinor(plainNumber(s), UAH))).toBe(123456789);
  expect(() => toMinor(plainNumber("abc"), UAH)).toThrow();
});
