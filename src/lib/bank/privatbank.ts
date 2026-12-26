import { currencyCode } from "#lib/currency.ts";
import { dayFirst, money, originalOf, readTable, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";
import { readXlsx } from "./xlsx.ts";

const COLUMNS = {
  date: /^(date|дата)$/i,
  category: /^(category|категорія)$/i,
  card: /^(card|картка)$/i,
  description: /^(description|опис операції)$/i,
  amount: /^(amount in card currency|сума [ву] валюті картки)$/i,
  currency: /^(card currency|валюта картки)$/i,
  originalAmount: /^(amount in transaction currency|сума [ву] валюті транзакції)$/i,
  originalCurrency: /^(transaction currency|валюта транзакції)$/i,
};

export async function parsePrivatbank(input: FileInput): Promise<Statement[]> {
  const table = readTable(readXlsx(await bytesOf(input)) ?? [], COLUMNS);
  if (!table) throw new Error("This isn't a PrivatBank statement. Export it as Excel from Privat24, in English or Ukrainian");

  return toStatements(table.rows.map((r) => {
    const currency = r.read("currency", currencyCode);
    const amount = r.read("amount", money(currency));
    return {
      currency,
      part: `Card *${r.read("card", (text) => /\d{4}$/.exec(text)?.[0] ?? null)}`,
      row: {
        date: r.read("date", dayFirst),
        amount,
        ...originalOf(r, currency, amount),
        description: r.text("description") || null,
        mcc: null,
        category: r.text("category") || null,
        commission: null,
        ownTransfer: false,
        raw: r.raw,
      },
    };
  }));
}
