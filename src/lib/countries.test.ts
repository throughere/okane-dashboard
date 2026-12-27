import { expect, test } from "bun:test";
import { banksFor } from "#lib/bank/index.ts";
import { countryCurrency, countryName, countryOptions } from "./countries.ts";
import { currencyAlpha, isDisplayCurrency, RATE_CURRENCIES, UAH } from "./currency.ts";

test("every currency with rates has a country, and every country a currency with rates", () => {
  const used = new Set(countryOptions().map((c) => countryCurrency(c.value)));
  expect([UAH, ...RATE_CURRENCIES].filter((c) => !used.has(c)).map(currencyAlpha)).toEqual([]);
  expect([...used].every(isDisplayCurrency)).toBe(true);
  expect(countryOptions().filter((c) => c.label === c.value)).toEqual([]);
  expect(["CZ", "BG", "US"].map((c) => `${countryName(c)} ${currencyAlpha(countryCurrency(c))}`)).toEqual(["Czechia CZK", "Bulgaria EUR", "United States USD"]);
});

test("the banks of the country are first, then the ones for everyone", () => {
  const ids = (country: string | null) => banksFor(country).map((b) => b.id);
  expect(ids(null)).toEqual(["air-bank", "ceska-sporitelna", "monobank", "otp", "privatbank", "revolut"]);
  expect(ids("UA")).toEqual(["monobank", "otp", "privatbank", "revolut", "air-bank", "ceska-sporitelna"]);
  expect(ids("CZ").slice(0, 3)).toEqual(["air-bank", "ceska-sporitelna", "revolut"]);
  expect(ids("DE")[0]).toBe("revolut");
});
