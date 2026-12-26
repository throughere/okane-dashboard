import { currencyCode } from "#lib/currency.ts";
import { notStatement } from "./banks.ts";
import { parseCsv } from "./csv.ts";
import { dayFirst, mccOf, money, originalOf, readTable, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";

const COLUMNS = {
  date: /^(date and time|дата [iі] час операції)$/i,
  description: /^(description|деталі операції)$/i,
  mcc: /^mcc$/i,
  amount: /^(card currency amount, \([a-z]{3}\)|сума в валюті картки \([a-z]{3}\))$/i,
  originalAmount: /^(operation amount|сума в валюті операції)$/i,
  originalCurrency: /^(operation currency|валюта)$/i,
  commission: /^(commission, \([a-z]{3}\)|сума комісій \([a-z]{3}\))$/i,
};

export async function parseMonobank(input: FileInput): Promise<Statement[]> {
  const table = readTable(parseCsv(new TextDecoder().decode(await bytesOf(input))), COLUMNS);
  if (!table) throw notStatement("monobank", "CSV in English or Ukrainian");

  const [, code] = /\(([a-z]{3})\)$/i.exec(table.header("amount"))!;
  const currency = currencyCode(code);
  if (currency == null) throw new Error(`Unknown currency “${code}”`);

  return toStatements(table.rows.map((r) => {
    const amount = r.read("amount", money(currency));
    return {
      currency,
      part: null,
      row: {
        date: r.read("date", dayFirst),
        amount,
        ...originalOf(r, currency, amount),
        description: r.text("description") || null,
        mcc: mccOf(r.text("mcc")),
        category: null,
        commission: r.text("commission") === "—" ? null : r.read("commission", money(currency)),
        ownTransfer: false,
        raw: r.raw,
      },
    };
  }));
}
