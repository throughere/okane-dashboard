import { currencyCode } from "#lib/currency.ts";
import { notStatement } from "./banks.ts";
import { parseCsv } from "./csv.ts";
import { dayFirst, money, readTable, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";

const COLUMNS = {
  account: /^číslo účtu vlastníka$/i,
  accountName: /^název účtu vlastníka$/i,
  date: /^datum zaúčtování$/i,
  payee: /^název protiúčtu$/i,
  amount: /^částka$/i,
  currency: /^měna$/i,
  type: /^typ transakce$/i,
  message: /^zpráva pro příjemce$/i,
  category: /^kategorie$/i,
};

const REJECTED = /^(odmítnutí inkasa|neproveden trvalý příkaz)/i;

export async function parseCeskaSporitelna(input: FileInput): Promise<Statement[]> {
  const bytes = await bytesOf(input);
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8").decode(bytes);
  const [head] = text.split("\n", 1);
  const table = readTable(parseCsv(text, ["\t", ";"].find((d) => head.includes(d))), COLUMNS);
  if (!table) throw notStatement("ceska-sporitelna");

  return toStatements(table.rows.flatMap((r) => {
    if (REJECTED.test(r.text("type"))) return [];
    const currency = r.read("currency", currencyCode);
    return [{
      currency,
      part: [r.text("accountName"), r.text("account")].filter(Boolean).join(" · ") || null,
      row: {
        date: r.read("date", dayFirst),
        amount: r.read("amount", money(currency)),
        originalAmount: null,
        originalCurrency: null,
        description: r.text("payee") || r.text("message") || r.text("type") || null,
        mcc: null,
        category: r.text("category") || null,
        commission: null,
        ownTransfer: false,
        raw: r.raw,
      },
    }];
  }));
}
