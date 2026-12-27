import { localised, swapPoint } from "./numbers.ts";

export const UAH = 980;
export const USD = 840;
export const EUR = 978;

const ISO_4217 = `
AED 784 2|AFN 971 2|ALL 008 2|AMD 051 2|ANG 532 2|AOA 973 2|ARS 032 2|AUD 036 2|AWG 533 2|AZN 944 2|
BAM 977 2|BBD 052 2|BDT 050 2|BGN 975 2|BHD 048 3|BIF 108 0|BMD 060 2|BND 096 2|BOB 068 2|BRL 986 2|
BSD 044 2|BTN 064 2|BWP 072 2|BYN 933 2|BZD 084 2|CAD 124 2|CDF 976 2|CHF 756 2|CLP 152 0|CNY 156 2|
COP 170 2|CRC 188 2|CUP 192 2|CVE 132 2|CZK 203 2|DJF 262 0|DKK 208 2|DOP 214 2|DZD 012 2|EGP 818 2|
ERN 232 2|ETB 230 2|EUR 978 2|FJD 242 2|FKP 238 2|GBP 826 2|GEL 981 2|GHS 936 2|GIP 292 2|GMD 270 2|
GNF 324 0|GTQ 320 2|GYD 328 2|HKD 344 2|HNL 340 2|HTG 332 2|HUF 348 2|IDR 360 2|ILS 376 2|INR 356 2|
IQD 368 3|IRR 364 2|ISK 352 0|JMD 388 2|JOD 400 3|JPY 392 0|KES 404 2|KGS 417 2|KHR 116 2|KMF 174 0|
KPW 408 2|KRW 410 0|KWD 414 3|KYD 136 2|KZT 398 2|LAK 418 2|LBP 422 2|LKR 144 2|LRD 430 2|LSL 426 2|
LYD 434 3|MAD 504 2|MDL 498 2|MGA 969 2|MKD 807 2|MMK 104 2|MNT 496 2|MOP 446 2|MRU 929 2|MUR 480 2|
MVR 462 2|MWK 454 2|MXN 484 2|MYR 458 2|MZN 943 2|NAD 516 2|NGN 566 2|NIO 558 2|NOK 578 2|NPR 524 2|
NZD 554 2|OMR 512 3|PAB 590 2|PEN 604 2|PGK 598 2|PHP 608 2|PKR 586 2|PLN 985 2|PYG 600 0|QAR 634 2|
RON 946 2|RSD 941 2|RUB 643 2|RWF 646 0|SAR 682 2|SBD 090 2|SCR 690 2|SDG 938 2|SEK 752 2|SGD 702 2|
SHP 654 2|SLE 925 2|SOS 706 2|SRD 968 2|SSP 728 2|STN 930 2|SVC 222 2|SYP 760 2|SZL 748 2|THB 764 2|
TJS 972 2|TMT 934 2|TND 788 3|TOP 776 2|TRY 949 2|TTD 780 2|TWD 901 2|TZS 834 2|UAH 980 2|UGX 800 0|
USD 840 2|UYU 858 2|UZS 860 2|VES 928 2|VND 704 0|VUV 548 0|WST 882 2|XAF 950 0|XCD 951 2|XOF 952 0|
XPF 953 0|YER 886 2|ZAR 710 2|ZMW 967 2|ZWL 932 2`;

const byCode = new Map<number, { alpha: string; exponent: number }>();
const byAlpha = new Map<string, number>();
for (const entry of ISO_4217.split("|")) {
  const [alpha, code, exponent] = entry.trim().split(" ");
  byCode.set(Number(code), { alpha, exponent: Number(exponent) });
  byAlpha.set(alpha, Number(code));
}

export const RATE_CURRENCIES = [
  "AED", "AUD", "AZN", "BDT", "CAD", "CHF", "CNY", "CZK", "DKK", "DZD", "EGP", "EUR", "GBP", "GEL",
  "HKD", "HUF", "IDR", "ILS", "INR", "JPY", "KRW", "KZT", "LBP", "MDL", "MXN", "MYR", "NOK", "NZD",
  "PLN", "RON", "RSD", "SAR", "SEK", "SGD", "THB", "TND", "TRY", "USD", "VND", "ZAR",
].map((a) => currencyCode(a)!);

export function currencyAlpha(code: number): string {
  return byCode.get(code)?.alpha ?? String(code);
}

export function currencyCode(alpha: string): number | null {
  return byAlpha.get(alpha.trim().toUpperCase()) ?? null;
}

export function isKnownCurrency(code: number): boolean {
  return byCode.has(code);
}

export function isDisplayCurrency(code: number): boolean {
  return code === UAH || RATE_CURRENCIES.includes(code);
}

export function displayChoices(own: number[], used: number[]): number[] {
  const first = [...new Set([...own, USD, EUR])];
  const extra = [...new Set(used)].filter((c) => isDisplayCurrency(c) && !first.includes(c));
  return [...first, ...extra.sort((a, b) => currencyAlpha(a).localeCompare(currencyAlpha(b)))];
}

const names = new Intl.DisplayNames(["en"], { type: "currency" });

export function currencyName(code: number): string {
  const alpha = currencyAlpha(code);
  try {
    return names.of(alpha) ?? alpha;
  } catch {
    return alpha;
  }
}

export function currencyOptions(pinned: readonly number[], exclude: readonly number[] = []) {
  const top = [...new Set(pinned)].filter((c) => isDisplayCurrency(c) && !exclude.includes(c));
  const rest = [UAH, ...RATE_CURRENCIES]
    .filter((c) => !top.includes(c) && !exclude.includes(c))
    .sort((a, b) => currencyAlpha(a).localeCompare(currencyAlpha(b)));
  const option = (group: string) => (c: number) => ({ value: String(c), label: currencyAlpha(c), hint: currencyName(c), group });
  return [...top.map(option("Common")), ...rest.map(option("All currencies"))];
}

export function currencyExponent(code: number): number {
  return byCode.get(code)?.exponent ?? 2;
}

function exponentFor(currency: number | string): number {
  const code = typeof currency === "number" ? currency : currencyCode(currency);
  return code == null ? 2 : currencyExponent(code);
}

export const typedNumber = (raw: string) => plainNumber(swapPoint(raw));

export const typedMoney = (minor: number, code: number) => swapPoint(fromMinor(minor, code).toFixed(currencyExponent(code)));

export function plainNumber(raw: string): string {
  const s = raw.replace(/[\s'’]/g, "");
  const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
  if (comma < 0) return s;
  if (dot >= 0) return comma < dot ? s.replace(/,/g, "") : s.replace(/\./g, "").replace(",", ".");
  return /^[+\-−]?[1-9]\d{0,2}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
}

export function toMinor(value: string | number, currency: number | string): bigint {
  const exp = exponentFor(currency);
  let s = String(value).trim().replace(/−/g, "-");
  if (!s.includes(".") && /^[+-]?\d*,\d+$/.test(s)) s = s.replace(",", ".");
  if (/e/i.test(s)) s = Number(s).toFixed(exp + 4);

  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === "" && !m[3])) throw new Error(`not an amount: ${JSON.stringify(value)}`);
  const [, sign, whole, frac = ""] = m;

  const digits = frac.padEnd(exp + 1, "0");
  let n = BigInt((whole || "0") + digits.slice(0, exp));
  if (Number(digits[exp]) >= 5) n += 1n;
  return sign === "-" ? -n : n;
}

export function fromMinor(minor: number | bigint, currency: number): number {
  return Number(minor) / 10 ** currencyExponent(currency);
}

const formatters = new Map<string, Intl.NumberFormat | null>();

function formatter(code: number, exp: number): Intl.NumberFormat | null {
  const key = `${code}:${exp}`;
  if (!formatters.has(key)) {
    try {
      formatters.set(
        key,
        new Intl.NumberFormat("en-GB", {
          style: "currency",
          currency: currencyAlpha(code),
          currencyDisplay: "narrowSymbol",
          signDisplay: "negative",
          minimumFractionDigits: exp,
          maximumFractionDigits: exp,
        }),
      );
    } catch {
      formatters.set(key, null);
    }
  }
  return formatters.get(key)!;
}

export const formatRate = (value: number, code: number, digits: number) => write(value, code, digits);

export function formatMoney(minor: number, code: number, whole = false): string {
  return write(fromMinor(minor, code), code, whole ? 0 : currencyExponent(code));
}

function write(value: number, code: number, exp: number): string {
  const f = formatter(code, exp);
  const text = f ? f.format(value) : `${value.toFixed(exp)} ${currencyAlpha(code)}`;
  return localised(text.replace("-", "−"));
}
