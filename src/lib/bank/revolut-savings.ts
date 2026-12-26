import { currencyCode } from "#lib/currency.ts";
import { DAILY_INTEREST } from "#lib/engine/bundles.ts";
import { parseLocal } from "#lib/time.ts";
import { abs, money, toStatements, type Entry, type TableRow } from "./table.ts";
import type { Statement } from "./types.ts";

export const SAVINGS_COLUMNS = { date: /^date$/i, description: /^description$/i, value: /^value, [a-z]{3}$/i };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const BUY = /^buy\b/i;
const SELL = /^sell\b/i;
const WITHDRAWN = /^(return|interest) withdrawn\b/i;
const REINVESTED = /^(return|interest) reinvested\b/i;
const KNOWN = [BUY, SELL, WITHDRAWN, REINVESTED, ...DAILY_INTEREST];
const REINVEST_WINDOW = 31 * 24 * 3600_000;

function parseDate(text: string): Date | null {
  const m = /^(?:([a-z]{3})[a-z]* (\d{1,2})|(\d{1,2}) ([a-z]{3})[a-z]*),? (\d{4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?(?: ([ap])m)?$/i
    .exec(text.replace(/\s+/g, " "));
  if (!m) return null;
  const month = MONTHS.indexOf((m[1] ?? m[4]).toLowerCase()) + 1;
  const half = m[9]?.toLowerCase();
  const hour = half ? (Number(m[6]) % 12) + (half === "p" ? 12 : 0) : Number(m[6]);
  const two = (n: number | string) => String(n).padStart(2, "0");
  return parseLocal(`${m[5]}-${two(month)}-${two(m[2] ?? m[3])} ${two(hour)}:${m[7]}:${m[8] ?? "00"}`);
}

function reinvestedBuys(entries: Entry[]): Set<Entry> {
  const byTime = entries.toSorted((a, b) => +a.row.date - +b.row.date);
  const used = new Set<Entry>();
  for (const from of byTime.filter((e) => REINVESTED.test(e.row.description!))) {
    const next = byTime.find((e) => {
      const wait = +e.row.date - +from.row.date;
      return !used.has(e) && wait >= 0 && wait <= REINVEST_WINDOW && e.currency === from.currency &&
        abs(e.row.amount) === abs(from.row.amount) && (BUY.test(e.row.description!) || WITHDRAWN.test(e.row.description!));
    });
    if (next) used.add(next);
  }
  return new Set([...used].filter((e) => BUY.test(e.row.description!)));
}

export function parseSavings({ headers, rows }: { headers: string[]; rows: TableRow<keyof typeof SAVINGS_COLUMNS>[] }): Statement[] {
  const values = headers.filter((h) => SAVINGS_COLUMNS.value.test(h));
  const entries = rows.map((r): Entry => {
    const description = r.read("description", (text) => (KNOWN.some((known) => known.test(text)) ? text : null));
    const fund = /\b([A-Z]{3}) Class\b/.exec(description)?.[1] ?? /\bClass \w+ ([A-Z]{3})\b/.exec(description)?.[1];
    const header = values.find((h) => h.endsWith(`, ${fund}`)) ?? values[0];
    const currency = r.read("value", () => currencyCode(header.slice(-3)));
    const value = r.read("value", () => money(currency)(r.raw[header]));
    return {
      currency,
      part: "Savings",
      row: {
        date: r.read("date", parseDate),
        amount: WITHDRAWN.test(description) ? -abs(value) : value,
        originalAmount: null,
        originalCurrency: null,
        description,
        mcc: null,
        category: null,
        commission: null,
        ownTransfer: BUY.test(description) || SELL.test(description) || WITHDRAWN.test(description),
        raw: r.raw,
      },
    };
  });
  const counted = reinvestedBuys(entries);
  return toStatements(entries.filter((e) => !counted.has(e) && !REINVESTED.test(e.row.description!)));
}
