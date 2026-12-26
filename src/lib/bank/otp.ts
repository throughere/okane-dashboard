import { currencyCode } from "#lib/currency.ts";
import { mccOf, money, originalOf, readTable, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";
import { excelDate, readXlsx } from "./xlsx.ts";

const COLUMNS = {
  date: /^дата та час проведення операції$/i,
  amount: /^сума операції в валюті рахунку$/i,
  currency: /^валюта рахунку$/i,
  originalAmount: /^сума операції$/i,
  originalCurrency: /^валюта операції$/i,
  commission: /^сума комісії$/i,
  place: /^місце проведення платежу$/i,
  purpose: /^призначення платежу$/i,
  mcc: /^mcc$/i,
  category: /^категорія операції$/i,
  status: /^статус$/i,
};

const COUNTED: Record<string, boolean> = { підтверджено: true, "в обробці": true, скасовано: false };

const placeOf = (text: string) => {
  const place = text.replace(/^[A-Z]\d{7} /, "");
  return /^(OTPC2C|iB2)\b/.test(place) ? "" : place;
};

export async function parseOtp(input: FileInput): Promise<Statement[]> {
  const table = readTable(readXlsx(await bytesOf(input)) ?? [], COLUMNS);
  if (!table) throw new Error("This isn't an OTP Bank statement. Export it as Excel from the OTP Bank app, in Ukrainian");
  const iban = table.preamble.flat().map((cell) => cell.replace(/\s/g, "")).find((cell) => /^UA\d{27}$/.test(cell));

  return toStatements(table.rows.flatMap((r) => {
    if (!r.read("status", (text) => COUNTED[text.toLowerCase()])) return [];
    const currency = r.read("currency", currencyCode);
    const amount = r.read("amount", money(currency));
    return [{
      currency,
      part: iban ? `Account *${iban.slice(-4)}` : null,
      row: {
        date: r.read("date", excelDate),
        amount,
        ...originalOf(r, currency, amount),
        description: r.text("purpose") || placeOf(r.text("place")) || r.text("category") || null,
        mcc: mccOf(r.text("mcc")),
        category: r.text("category") || null,
        commission: (r.text("commission") && r.read("commission", money(currency))) || null,
        ownTransfer: false,
        raw: r.raw,
      },
    }];
  }));
}
