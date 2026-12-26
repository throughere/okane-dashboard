import { currencyCode, toMinor } from "#lib/currency.ts";
import { parseLocal } from "#lib/time.ts";
import type { Statement, StatementRow } from "./types.ts";

const MAX_PREAMBLE = 15;

export type TableRow<C extends string> = {
  text: (column: C) => string;
  read: <T>(column: C, parse: (text: string) => T | null) => T;
  raw: Record<string, string>;
};

export function readTable<C extends string>(lines: string[][], columns: Record<C, RegExp>) {
  const names = Object.entries(columns) as [C, RegExp][];
  for (let top = 0; top < Math.min(lines.length, MAX_PREAMBLE); top++) {
    const headers = lines[top].map((h) => h.trim());
    const at = new Map(names.map(([column, name]) => [column, headers.findIndex((h) => name.test(h))]));
    if ([...at.values()].includes(-1)) continue;

    const header = (column: C) => headers[at.get(column)!];
    const rows = lines.slice(top + 1).flatMap((cells, i): TableRow<C>[] => {
      if (cells.filter((c) => c.trim()).length < 2) return [];
      const text = (column: C) => (cells[at.get(column)!] ?? "").trim();
      return [{
        text,
        read(column, parse) {
          const value = parse(text(column));
          if (value == null) throw new Error(`Can’t read line ${top + i + 2}${text(column) ? `: “${text(column)}”` : ""}`);
          return value;
        },
        raw: Object.fromEntries(headers.map((h, j) => [h, cells[j] ?? ""])),
      }];
    });
    return { headers, header, preamble: lines.slice(0, top), rows };
  }
  return null;
}

function plainNumber(text: string): string | null {
  const s = text.replace(/\s/g, "").replace("−", "-");
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  if (/^-?\d+,\d{1,2}$/.test(s)) return s.replace(",", ".");
  if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return s.replaceAll(",", "");
  return null;
}

export const money = (currency: number) => (text: string): bigint | null => {
  const n = plainNumber(text);
  return n == null ? null : toMinor(n, currency);
};

export const abs = (n: bigint) => (n < 0n ? -n : n);

export function dayFirst(text: string): Date | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})( \d{2}:\d{2}:\d{2})?$/.exec(text);
  return m && parseLocal(`${m[3]}-${m[2]}-${m[1]}${m[4] ?? ""}`);
}

export const mccOf = (text: string) => (/^\d+$/.test(text) ? Number(text) : null);

export function originalOf(r: TableRow<"originalAmount" | "originalCurrency">, currency: number, amount: bigint) {
  const code = currencyCode(r.text("originalCurrency"));
  if (code == null || code === currency) return { originalAmount: null, originalCurrency: null };
  const value = abs(r.read("originalAmount", money(code)));
  return { originalAmount: amount < 0n ? -value : value, originalCurrency: code };
}

export type Entry = { currency: number; part: string | null; row: StatementRow };

export function toStatements(entries: Entry[]): Statement[] {
  const parts = Map.groupBy(entries, (e) => `${e.currency} ${e.part}`);
  return [...parts.values()].map((list) => ({ currency: list[0].currency, part: list[0].part, rows: list.map((e) => e.row) }));
}
