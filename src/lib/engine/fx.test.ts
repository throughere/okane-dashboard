import { expect, test } from "bun:test";
import { UAH, USD, currencyCode, formatMoney } from "#lib/currency.ts";
import { buildFx, converter, crossRate, sqlConvert } from "./fx.ts";

const JPY = currencyCode("JPY")!;
const TND = currencyCode("TND")!;
const day = "2026-12-25";
const fx = buildFx([
  { quote: USD, day, rate: 43.5 },
  { quote: JPY, day, rate: 0.2781 },
  { quote: TND, day, rate: 14.5 },
]);

const cases: [number, number, number, number, string][] = [
  [3882072, UAH, JPY, 139593, "¥139,593"],
  [139593, JPY, UAH, 3882081, "₴38,820.81"],
  [10000, USD, JPY, 15642, "¥15,642"],
  [15642, JPY, USD, 10000, "$100.00"],
  [145000, UAH, TND, 100000, "TND 100.000"],
  [100000, TND, UAH, 145000, "₴1,450.00"],
  [-100000, TND, JPY, -5214, "−¥5,214"],
  [10000, USD, UAH, 435000, "₴4,350.00"],
];

test.each(cases)("%i of %i in %i is %i", (amount, from, to, expected, text) => {
  expect(converter(fx)(amount, from, to, day)).toBe(expected);
  expect(sqlConvert(fx, amount, from, to, day)).toBe(expected);
  expect(formatMoney(expected, to).replace(/ /g, " ")).toBe(text);
});

test("an amount too small for the currency is zero without a minus", () => {
  expect(formatMoney(converter(fx)(-3, UAH, JPY, day)!, JPY)).toBe("¥0");
  expect(formatMoney(-40, UAH, true)).toBe("₴0");
  expect(formatMoney(-3882072, UAH)).toBe("−₴38,820.72");
});

test("the rate between two currencies is per whole unit, whatever their decimals", () => {
  expect(crossRate(fx, JPY, UAH, day)).toBe(0.2781);
  expect(crossRate(fx, USD, TND, day)).toBe(3);
  expect(crossRate(fx, USD, currencyCode("EUR")!, day)).toBeNull();
});
