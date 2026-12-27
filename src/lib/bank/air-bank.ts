import { currencyCode } from "#lib/currency.ts";
import { fold } from "#lib/fold.ts";
import { notStatement } from "./banks.ts";
import { readPdf, type PdfText } from "./pdf.ts";
import { abs, dayFirst, money, toStatements } from "./table.ts";
import { bytesOf, type FileInput, type Statement } from "./types.ts";

const LEFT_EDGES = { date: 56, type: 103, name: 181, details: 320, amount: 466, fee: 525 };

type Column = keyof typeof LEFT_EDGES;
type Cells = Record<Column, string[]>;

const COLUMNS = Object.entries(LEFT_EDGES).reverse() as [Column, number][];
const MAX_LINE_GAP = 15;

const DATE = /^\d{2}\.\d{2}\.\d{4}$/;
const CARD = /^\d+\*+\d+$/;
const ACCOUNT = /^(?:[\d-]+ \/ \d{4}|[A-Z]{2}\d{2}(?: ?[A-Z\d]{2,4}){3,8})$/;
const SYMBOLS = /^[VKS]S\d+( \/ [VKS]S\d+)*$/;
const EXCHANGE = /^([\d\s]+(?:,\d+)?) ([A-Z]{3}) kurz:/;

const columnOf = ({ x }: PdfText) => COLUMNS.find(([, left]) => x >= left)?.[0];

const join = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ");

const samePerson = (a: string, b: string) => {
  const words = (name: string) => fold(name).split(" ").sort().join(" ");
  return words(a) === words(b);
};

function rowsOf(page: PdfText[]): Cells[] {
  const starts = page.filter((t) => columnOf(t) === "date" && DATE.test(t.text) && page.some((o) => o.y === t.y && columnOf(o) === "amount"));
  return starts.map(({ y: top }, i) => {
    const cells: Cells = { date: [], type: [], name: [], details: [], amount: [], fee: [] };
    const bottom = starts[i + 1]?.y ?? 0;
    let y = top;
    for (const t of page.filter((t) => t.y <= top && t.y > bottom).sort((a, b) => b.y - a.y)) {
      if (y - t.y > MAX_LINE_GAP) break;
      y = t.y;
      const column = columnOf(t);
      if (column) cells[column].push(t.text);
    }
    return cells;
  });
}

function messageOf(details: string[]): string {
  const at = details.findIndex((line) => SYMBOLS.test(line));
  if (at < 0) return join(details);
  return join(details.slice(0, at)) || join(details.slice(at).filter((line) => !SYMBOLS.test(line)));
}

export async function parseAirBank(input: FileInput): Promise<Statement[]> {
  const pages = (readPdf(await bytesOf(input)) ?? []).map((page) =>
    page.map((t) => ({ ...t, text: t.text.trim() })).filter((t) => t.text));
  const first = pages[0] ?? [];
  const field = (label: string) => {
    const at = first.findIndex((t) => t.text === label);
    const value = first[at + 1];
    return at >= 0 && value && Math.abs(value.y - first[at].y) < 1 ? value.text : "";
  };
  const currency = currencyCode(field("Měna:"));
  const balance = (label: string) => (currency == null ? null : money(currency)(field(label)));
  const opening = balance("Počáteční zůstatek:");
  const closing = balance("Konečný zůstatek:");
  if (currency == null || opening == null || closing == null || !first.some((t) => t.text === "Air Bank a.s.")) {
    throw notStatement("air-bank");
  }
  const holder = first[0].text;
  const part = [field("Název účtu:"), field("Číslo účtu:")].filter(Boolean).join(" · ") || null;

  const entries = pages.flatMap(rowsOf).map(({ date, type: [type = "", code = ""], name, details, amount, fee }) => {
    const read = <T>(text: string, parse: (text: string) => T | null): T => {
      const value = parse(text);
      if (value == null) throw new Error(`Can’t read the transaction on ${date[0]}${text ? `: “${text}”` : ""}`);
      return value;
    };
    const charged = read(fee[0] ?? "", money(currency));
    const total = read(amount[0], money(currency)) + charged;

    const party = name.find((line) => CARD.test(line) || ACCOUNT.test(line)) ?? "";
    const partyName = join(name.filter((line) => line !== party));
    const rateAt = details.findIndex((line) => EXCHANGE.test(line));
    const text = rateAt < 0 ? details : details.slice(0, rateAt);
    const [, foreign, alpha] = EXCHANGE.exec(details[rateAt] ?? "") ?? [];
    const originalCurrency = alpha ? read(alpha, currencyCode) : null;
    const original = originalCurrency == null ? null : abs(read(foreign, money(originalCurrency)));

    const isTransfer = ACCOUNT.test(party);
    const description = isTransfer ? partyName || messageOf(text) || party : party ? join(text) : "";
    return {
      currency,
      part,
      row: {
        date: read(date[0], dayFirst),
        amount: total,
        originalAmount: original != null && total < 0n ? -original : original,
        originalCurrency,
        description: description || type || null,
        mcc: null,
        category: null,
        commission: -charged || null,
        ownTransfer: isTransfer && samePerson(partyName, holder),
        raw: {
          "Zaúčtování": date[0],
          "Provedení": date[1] ?? "",
          "Typ": type,
          "Kód transakce": code,
          "Název": partyName,
          "Číslo účtu / debetní karty": party,
          "Detaily": details.join("\n"),
          "Částka": amount[0],
          "Poplatky": fee[0],
        },
      },
    };
  });

  if (opening + entries.reduce((sum, { row }) => sum + row.amount, 0n) !== closing) {
    throw new Error("This statement doesn’t add up. Export it again.");
  }
  return toStatements(entries);
}
