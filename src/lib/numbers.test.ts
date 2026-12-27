import { afterEach, expect, test } from "bun:test";
import { axisText, compactMoney } from "#lib/components/charts/chart-utils.ts";
import { CommandError, parseAmount } from "#lib/client/commands/util.ts";
import { formatMoney, typedMoney, typedNumber, UAH } from "./currency.ts";
import { count } from "./count.ts";
import { DEFAULT_NUMBER_FORMAT, formatNumber, NUMBER_FORMATS, useNumberFormat, type NumberFormat } from "./numbers.ts";

const use = (f: NumberFormat) => useNumberFormat(() => f);
const KWD = 414;

afterEach(() => use(DEFAULT_NUMBER_FORMAT));

test("money, counts and chart labels are written in the chosen format", () => {
  const shown = NUMBER_FORMATS.map((f) => {
    use(f);
    return [formatMoney(-123_456_789, UAH), count(12_345, "transaction"), compactMoney(1_250_000, UAH), axisText([0, 150_000], UAH)[1]].join(" | ").replaceAll(" ", "_");
  });
  expect(shown).toEqual([
    "−₴1,234,567.89 | 12,345 transactions | ₴12.5k | ₴1.5k",
    "−₴1.234.567,89 | 12.345 transactions | ₴12,5k | ₴1,5k",
    "−₴1_234_567,89 | 12_345 transactions | ₴12,5k | ₴1,5k",
    "−₴1_234_567.89 | 12_345 transactions | ₴12.5k | ₴1.5k",
    "−₴1’234’567.89 | 12’345 transactions | ₴12.5k | ₴1.5k",
  ]);
});

test("what is shown can be typed back in every format", () => {
  for (const f of NUMBER_FORMATS) {
    use(f);
    for (const minor of [0, 5, 123_456, -123_456_789, 150_000]) {
      expect([f, parseAmount(typedMoney(minor, UAH), UAH)]).toEqual([f, minor]);
      expect([f, parseAmount(formatNumber(minor / 100, { minimumFractionDigits: 2 }), UAH)]).toEqual([f, minor]);
    }
    expect([f, parseAmount(typedMoney(1_234, KWD), KWD)]).toEqual([f, 1_234]);
  }
});

test("a comma or a dot before three digits is read by the chosen format", () => {
  const read = (f: NumberFormat) => (use(f), ["1,500", "1.500", "12,5", "12.5", "1,500.5", "1.500,5"].map((s) => Number(typedNumber(s))));
  expect(read("1,234.56")).toEqual([1500, 1.5, 12.5, 12.5, 1500.5, 1500.5]);
  expect(read("1.234,56")).toEqual([1.5, 1500, 12.5, 12.5, 1500.5, 1500.5]);
  expect(() => parseAmount("1.2.3", UAH)).toThrow(CommandError);
});
