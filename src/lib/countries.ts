import { currencyCode } from "./currency.ts";

const COUNTRIES = `
AED AE|AUD AU|AZN AZ|BDT BD|CAD CA|CHF CH LI|CNY CN|CZK CZ|DKK DK FO GL|DZD DZ|EGP EG|
EUR AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK|
GBP GB GG IM JE|GEL GE|HKD HK|HUF HU|IDR ID|ILS IL|INR IN|JPY JP|KRW KR|KZT KZ|LBP LB|MDL MD|MXN MX|
MYR MY|NOK NO|NZD NZ|PLN PL|RON RO|RSD RS|SAR SA|SEK SE|SGD SG|THB TH|TND TN|TRY TR|UAH UA|
USD US EC PA PR SV|VND VN|ZAR ZA`;

const currencies = new Map(
  COUNTRIES.split("|").flatMap((entry) => {
    const [alpha, ...countries] = entry.trim().split(" ");
    return countries.map((c) => [c, currencyCode(alpha)!] as const);
  }),
);

const names = new Intl.DisplayNames(["en"], { type: "region" });

export const isCountry = (v: unknown): v is string => currencies.has(v as string);

export const countryName = (code: string) => names.of(code) ?? code;

export const countryCurrency = (code: string) => currencies.get(code)!;

export const countryOptions = () =>
  [...currencies.keys()]
    .map((value) => ({ value, label: countryName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
