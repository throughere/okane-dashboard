import { currencyCode } from "#lib/currency.ts";
import { parseLocal } from "#lib/time.ts";
import { parseCsv } from "./csv.ts";
import { parseSavings, SAVINGS_COLUMNS } from "./revolut-savings.ts";
import { money, readTable, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";

const COLUMNS = {
  type: /^type$/i,
  product: /^product$/i,
  completed: /^completed date$/i,
  description: /^description$/i,
  amount: /^amount$/i,
  fee: /^fee$/i,
  currency: /^currency$/i,
  state: /^state$/i,
};

const isOwnTransfer = (type: string, description: string) =>
  type === "Topup" || type === "Deposit" || type === "Exchange" || (type === "Card Payment" && /^monobank$/i.test(description));

export async function parseRevolut(input: FileInput): Promise<Statement[]> {
  const lines = parseCsv(new TextDecoder().decode(await bytesOf(input)));
  const table = readTable(lines, COLUMNS);
  if (!table) {
    const savings = readTable(lines, SAVINGS_COLUMNS);
    if (savings) return parseSavings(savings);
    throw new Error("This isn't a Revolut statement. Export it as CSV from the Revolut app, in English");
  }

  return toStatements(table.rows.flatMap((r) => {
    if (r.text("state") !== "COMPLETED") return [];
    const currency = r.read("currency", currencyCode);
    const fee = r.read("fee", money(currency));
    const product = r.text("product");
    return [{
      currency,
      part: product === "Current" ? null : product || null,
      row: {
        date: r.read("completed", parseLocal),
        amount: r.read("amount", money(currency)) - fee,
        originalAmount: null,
        originalCurrency: null,
        description: r.text("description") || null,
        mcc: null,
        category: null,
        commission: fee || null,
        ownTransfer: isOwnTransfer(r.text("type"), r.text("description")),
        raw: r.raw,
      },
    }];
  }));
}
