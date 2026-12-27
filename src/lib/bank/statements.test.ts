import { describe, expect, test } from "bun:test";
import { zipSync, zlibSync } from "fflate";
import type { Bodies, Store } from "#lib/engine/model.ts";
import { localDay, localTime } from "#lib/time.ts";
import { planImport, readStatements } from "./import.ts";
import { OWN_IN, OWN_OUT } from "#lib/engine/mirrors.ts";
import { planMirrors } from "./mirrors.ts";
import type { Statement } from "./types.ts";

const enc = new TextEncoder();
const csv = (...lines: string[]) => enc.encode(lines.join("\n"));

type Cell = string | number | null;

function xlsx(rows: Cell[][]): Uint8Array {
  const shared: string[] = [];
  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const cell = (value: Cell, ref: string) => {
    if (value == null) return `<c r="${ref}" s="1"/>`;
    if (typeof value === "number") return `<c r="${ref}" t="n"><v>${Number.isInteger(value) ? value.toFixed(1) : value}</v></c>`;
    return `<c r="${ref}" t="s"><v>${shared.push(value) - 1}</v></c>`;
  };
  const body = rows.map((cells, r) =>
    cells.length ? `<row r="${r + 1}">${cells.map((v, i) => cell(v, `${String.fromCharCode(65 + i)}${r + 1}`)).join("")}</row>` : "").join("");
  const strings = shared.map((s) => `<si><t xml:space="preserve">${escape(s)}</t></si>`).join("");
  return zipSync({
    "xl/worksheets/sheet1.xml": enc.encode(`<?xml version="1.0"?><worksheet><sheetData>${body}</sheetData></worksheet>`),
    "xl/sharedStrings.xml": enc.encode(`<?xml version="1.0"?><sst>${strings}</sst>`),
  });
}

const show = ({ part, currency, rows }: Statement) => ({
  part, currency,
  rows: rows.map((r) => [`${localDay(r.date)} ${localTime(r.date)}`, Number(r.amount), r.description]),
});
const sum = ({ rows }: Statement) => Number(rows.reduce((n, r) => n + r.amount, 0n));

const PRIVAT_UK = ["Дата", "Категорія", "Картка", "Опис операції", "Сума в валюті картки", "Валюта картки", "Сума в валюті транзакції", "Валюта транзакції", "Залишок на кінець періоду", "Валюта залишку"];
const PRIVAT_EN = ["Date", "Category", "Card", "Description", "Amount in card currency", "Card currency", "Amount in transaction currency", "Transaction currency", "Rest at the end of the period", "Currency of the rest"];
const PRIVAT_ROWS: Cell[][] = [
  ["05.12.2026 12:00:10", "Перекази", "4149 **** **** 1111", "На картку", -1111.11, "UAH", 1111.11, "UAH", 88.89, "UAH"],
  ["04.12.2026 20:00:20", "Кафе", "4149 **** **** 2222", "Bistro", -430, "UAH", 10, "EUR", 5, "UAH"],
  ["03.12.2026 08:00:00", "Зарахування", "4149 **** **** 1111", "Виплата", 1200, "UAH", 1200, "UAH", 1200, "UAH"],
];

describe("privatbank", () => {
  test("splits the file by card, in both languages", async () => {
    for (const head of [PRIVAT_UK, PRIVAT_EN]) {
      const statements = await readStatements("privatbank", xlsx([["Історія операцій за період"], head, ...PRIVAT_ROWS]));
      expect(statements.map(show)).toEqual([
        { part: "Card *1111", currency: 980, rows: [["2026-12-05 12:00", -111111, "На картку"], ["2026-12-03 08:00", 120000, "Виплата"]] },
        { part: "Card *2222", currency: 980, rows: [["2026-12-04 20:00", -43000, "Bistro"]] },
      ]);
      expect(statements[1].rows[0]).toMatchObject({ originalAmount: -1000n, originalCurrency: 978, category: "Кафе" });
    }
  });

  test("refuses other files and unreadable rows", async () => {
    const bad = PRIVAT_ROWS[0].with(0, "someday");
    expect(readStatements("privatbank", csv("Date,Amount", "a,b"))).rejects.toThrow("Not a Privatbank statement. Export it as Excel in English or Ukrainian.");
    expect(readStatements("privatbank", new TextEncoder().encode("PK broken file"))).rejects.toThrow("Not a Privatbank statement");
    expect(readStatements("privatbank", xlsx([["title"], PRIVAT_UK, PRIVAT_ROWS[1], bad]))).rejects.toThrow("Can’t read line 4: “someday”");
    expect(await readStatements("privatbank", xlsx([PRIVAT_UK]))).toEqual([]);
  });
});

describe("otp", () => {
  const HEAD = ["Дата та час проведення операції", "Сума операції в валюті рахунку", "Валюта рахунку", "Сума операції", "Валюта операції", "Сума комісії", "Місце проведення платежу", "Призначення платежу", "MCC", "Категорія операції", "Статус"];
  const file = (...rows: Cell[][]) => xlsx([
    ["*Вклади гарантуються"], ["Номер рахунку", "UA110000000000000000000001234"], ["Дата та час формування", 46381.5], [], HEAD, ...rows,
    ["У разі проведення технічних робіт можливе некоректне відображення"],
  ]);

  test("counts payments in progress, leaves cancelled ones out and always names a payee", async () => {
    const [statement, ...rest] = await readStatements("otp", file(
      [46379.52425925926, -100, "UAH", -100, "UAH", 0, "E1234567 OTPC2C UA MC Funding", null, 6538, "Переказ на картку", "Підтверджено"],
      [46378.625, 5000, "UAH", 5000, "UAH", 0, "B1234567 iB2", "Заробітна плата ТОВ \"А & Б\"", 6010, "Зарплата", "В обробці"],
      [46377.5, -61.5, "UAH", -61.5, "UAH", 0, "E1234567 OTPC2C UA MC Funding", null, 6538, "Картковий переказ", "Скасовано"],
      [46376.5, -42.5, "UAH", -1, "USD", 1.5, "S1234567 SILPO, Kyiv, UKR", null, 5411, "Продукти", "Підтверджено"],
    ));
    expect(rest).toEqual([]);
    expect(show(statement)).toEqual({
      part: "Account *1234", currency: 980,
      rows: [
        ["2026-12-23 12:34", -10000, "Переказ на картку"],
        ["2026-12-22 15:00", 500000, "Заробітна плата ТОВ \"А & Б\""],
        ["2026-12-20 12:00", -4250, "SILPO, Kyiv, UKR"],
      ],
    });
    expect(statement.rows[0].date.toISOString()).toBe("2026-12-23T10:34:56.000Z");
    expect(statement.rows.map((r) => [r.mcc, r.category, r.commission, r.originalAmount, r.originalCurrency])).toEqual([
      [6538, "Переказ на картку", null, null, null], [6010, "Зарплата", null, null, null], [5411, "Продукти", 150n, -100n, 840],
    ]);
  });

  test("refuses a status it doesn't know", async () => {
    expect(readStatements("otp", file([46379.5, -1, "UAH", -1, "UAH", 0, "", null, 1, "X", "Щось нове"]))).rejects.toThrow("Can’t read line 6: “Щось нове”");
  });
});

describe("česká spořitelna", () => {
  const HEAD = ["Název účtu vlastníka", "Číslo účtu vlastníka", "Datum zaúčtování", "Název protiúčtu", "Částka", "Měna", "Typ transakce", "Zpráva pro příjemce", "Kategorie", "ID transakce"];
  const ROWS = [
    ["Plus účet", "111/0800", "17.12.2026", "Albert", "-1 003,90", "CZK", "Platba kartou", "", "Potraviny", "A"],
    ["Plus účet", "111/0800", "15.12.2026", "", "1,00", "CZK", "Příchozí úhrada", "Test", "", "B"],
    ["Plus účet", "111/0800", "01.12.2026", "", "0,00", "CZK", "Odmítnutí inkasa ze strany plátce - neexistuje souhlas s inkasem", "", "", "C"],
    ["Spořicí účet", "222/0800", "15.12.2026", "", "5,00", "CZK", "Úrok", "", "", "D"],
    ["Plus účet", "333/0800", "14.12.2026", "Lidl", "-7,00", "CZK", "Platba kartou", "", "", "E"],
  ];

  test("reads utf-16 and utf-8 files, split by account, without rejected debits", async () => {
    for (const delimiter of ["\t", ";", ","]) {
      const text = [HEAD, ...ROWS].map((r) => r.map((c) => `"${c}"`).join(delimiter)).join("\r\n");
      const utf16 = new Uint8Array(new Uint16Array([0xfeff, ...[...text].map((c) => c.charCodeAt(0))]).buffer);
      for (const bytes of [utf16, enc.encode(text)]) {
        expect((await readStatements("ceska-sporitelna", bytes)).map(show)).toEqual([
          { part: "Plus účet · 111/0800", currency: 203, rows: [["2026-12-17 00:00", -100390, "Albert"], ["2026-12-15 00:00", 100, "Test"]] },
          { part: "Spořicí účet · 222/0800", currency: 203, rows: [["2026-12-15 00:00", 500, "Úrok"]] },
          { part: "Plus účet · 333/0800", currency: 203, rows: [["2026-12-14 00:00", -700, "Lidl"]] },
        ]);
      }
    }
  });
});

describe("air bank", () => {
  type Line = [x: number, y: number, text: string];
  type Row = { date: string[]; type: string[]; name?: string[]; details?: string[]; amount: string; fee?: string };

  const CZECH: Record<string, number> = { á: 0xe1, í: 0xed, ý: 0xfd, č: 0xe8, Č: 0xc8, ě: 0xec, ř: 0xf8, ů: 0xf9, ú: 0xfa, ž: 0x9e };
  const latin = (text: string) => Uint8Array.from(text, (c) => CZECH[c] ?? c.charCodeAt(0));

  function pdf(pages: Line[][]): Uint8Array {
    const parts = [latin("%PDF-1.3\n")];
    pages.forEach((lines, i) => {
      const text = lines.map(([x, y, s]) => `q 0.000 g BT ${x.toFixed(2)} ${y.toFixed(2)} Td (${s.replace(/[\\()]/g, "\\$&")}) Tj ET Q`).join("\n");
      const body = zlibSync(latin(text));
      const id = 3 + i * 2;
      parts.push(latin(`${id} 0 obj\n<</Type /Page /Contents ${id + 1} 0 R>>\nendobj\n${id + 1} 0 obj\n<</Filter /FlateDecode /Length ${body.length}>>\nstream\n`), body, latin("\nendstream\nendobj\n"));
    });
    return new Uint8Array(Buffer.concat(parts));
  }

  function table(rows: Row[], top: number): Line[] {
    return rows.flatMap((r) => {
      const y = top;
      const column = (x: number, lines: string[] = []) => lines.map((s, i): Line => [x, y - i * 11.62, s]);
      top -= Math.max(2, r.details?.length ?? 0) * 11.62 + 4.54;
      return [
        [59.53, y - 5.81, " "] as Line, ...column(60.66, r.date), ...column(108.57, r.type), ...column(186.52, r.name), ...column(325.42, r.details),
        ...column(488.24, [r.amount]), ...column(538.24, [r.fee ?? "0,00"]),
      ];
    });
  }

  const head = (opening: string, closing: string): Line[] => [
    [371.34, 691.08, "Jan Novák"], [59.53, 576.07, "Výpis z běžného účtu"],
    [59.53, 537.02, "Číslo účtu: "], [109.84, 537.02, "1234567890 / 3030 "], [257.95, 537.02, "Název účtu: "], [313.32, 537.02, "Běžný účet 1"],
    [257.95, 500.73, "Měna: "], [288.77, 500.73, "CZK"],
    [59.53, 449.14, "Počáteční zůstatek: "], [205.67, 449, opening], [59.53, 431, "Konečný zůstatek: "], [182.21, 430.86, closing],
    [482.5, 383.98, "Částka CZK"], [533.66, 383.98, "Poplatky"],
  ];
  const FOOT: Line[] = [[59.53, 81.63, "Pokračování na straně 2"], [552.2, 39.32, "1/2"], [255.12, 23.73, "Air Bank a.s."], [310.77, 23.73, "Evropská 2690/17"]];

  const FIRST: Row[] = [
    { date: ["05.10.2026", "03.10.2026"], type: ["Platba kartou", "1001"], name: ["Jan Novák", "123456******0001"], details: ["KAVARNA (U MOSTU) Dlouha 1,", "Praha, 11000, 110", "2 036,00 UAH kurz: 0,501 CZK/UAH"], amount: "-1 020,04" },
    { date: ["06.10.2026", "06.10.2026"], type: ["Příchozí úhrada", "1002"], name: ["Novák Jan", "1111111111 / 0800"], amount: "5 000,00" },
    { date: ["07.10.2026", "07.10.2026"], type: ["Trvalý příkaz", "1003"], name: ["000000-0022222222 / 5500"], details: ["Internet", "VS123 / KS0308", "Platba za internet"], amount: "-300,00" },
  ];
  const SECOND: Row[] = [
    { date: ["08.10.2026", "08.10.2026"], type: ["Odchozí úhrada", "1004"], name: ["3333333333 / 0800"], details: ["VS456"], amount: "-20,00" },
    { date: ["09.10.2026", "07.10.2026"], type: ["Vrácení peněz", "1005"], name: ["Jan Novák", "123456******0001"], details: ["Obchod, Brno"], amount: "10,50" },
    { date: ["31.10.2026", "31.10.2026"], type: ["Měsíční poplatek", "1006"], name: ["Air Bank"], details: ["Výběry hotovosti"], amount: "0,00", fee: "-100,00" },
  ];
  const file = (closing = "3 670,46") => pdf([
    [...head("100,00", closing), ...table(FIRST, 370), ...FOOT],
    [...table(SECOND, 782.1), [59.53, 690, "Vklad na tomto účtu podléhá ochraně"], ...FOOT.slice(1)],
  ]);

  test("reads every page, names the other side and adds fees", async () => {
    const [statement, ...rest] = await readStatements("air-bank", file());
    expect(rest).toEqual([]);
    expect(show(statement)).toEqual({ part: "Běžný účet 1 · 1234567890 / 3030", currency: 203, rows: [
      ["2026-10-05 00:00", -102004, "KAVARNA (U MOSTU) Dlouha 1, Praha, 11000, 110"],
      ["2026-10-06 00:00", 500000, "Novák Jan"],
      ["2026-10-07 00:00", -30000, "Internet"],
      ["2026-10-08 00:00", -2000, "3333333333 / 0800"],
      ["2026-10-09 00:00", 1050, "Obchod, Brno"],
      ["2026-10-31 00:00", -10000, "Měsíční poplatek"],
    ] });
    expect(statement.rows[0]).toMatchObject({ originalAmount: -203600n, originalCurrency: 980, commission: null });
    expect(statement.rows[0].raw).toMatchObject({ "Provedení": "03.10.2026", "Kód transakce": "1001" });
    expect(statement.rows[5].commission).toBe(10000n);
    expect(statement.rows.map((r) => r.ownTransfer)).toEqual([false, true, false, false, false, false]);
  });

  test("a payment to another country keeps its payee", async () => {
    const abroad = (...name: string[]): Row => ({ date: ["05.10.2026", "05.10.2026"], type: ["SEPA úhrada", "2001"], name, details: ["Invoice 7"], amount: "-10,00" });
    const [{ rows }] = await readStatements("air-bank", pdf([[...head("30,00", "0,00"), ...table([abroad("Hotel Alpen", "DE00100000000000000001"), abroad("Jan Novák", "SK00 1000 0000 0000 0000 0002"), abroad("AT001000000000000003")], 370), ...FOOT]]));
    expect(rows.map((r) => [r.description, r.ownTransfer])).toEqual([["Hotel Alpen", false], ["Jan Novák", true], ["Invoice 7", false]]);
  });

  test("refuses other files and transactions that don't match the balance", async () => {
    for (const bytes of [csv("a,b"), csv("%PDF-1.3", "broken"), pdf([[[10, 10, "Invoice"]]])]) {
      await expect(readStatements("air-bank", bytes)).rejects.toThrow("Not an Air Bank statement. Export it as PDF in Czech.");
    }
    await expect(readStatements("air-bank", file("3 670,47"))).rejects.toThrow("doesn’t add up");
  });
});

const REVOLUT = csv(
  "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
  "Topup,Current,2025-02-22 12:00:10,2025-02-22 12:00:20,Top-up by *1234,82.50,2.50,USD,COMPLETED,80.00",
  "Exchange,Current,2025-03-13 23:00:05,2025-03-13 23:00:05,Exchanged to EUR,-50.00,0.00,USD,COMPLETED,30.00",
  "Exchange,Current,2025-03-13 23:00:05,2025-03-13 23:00:05,Exchanged to EUR,45.00,0.00,EUR,COMPLETED,45.00",
  "Exchange,Current,2025-03-14 10:00:00,2025-03-14 10:00:00,Revolut Ltd,-20.00,0.00,USD,COMPLETED,10.00",
  "Card Payment,Current,2025-04-12 16:00:40,2025-04-13 18:00:32,Game Shop,-0.74,0.01,EUR,COMPLETED,44.25",
  "Card Payment,Current,2025-04-22 20:00:54,,Google,-0.13,0.00,EUR,REVERTED,",
  "Card Payment,Current,2025-04-23 20:00:54,,Google,-0.13,0.00,EUR,PENDING,",
  "Transfer,Savings,2025-04-24 10:00:00,2025-04-24 10:00:00,To pocket,5.00,0.00,EUR,COMPLETED,5.00",
);

const SAVINGS_HEAD = 'Date,Description,"Value, USD","Value, CZK",FX Rate,Price per share,Quantity of shares';

describe("revolut", () => {
  test("splits the file by currency and product, takes fees off and skips what wasn't completed", async () => {
    const statements = await readStatements("revolut", REVOLUT);
    expect(statements.map(show)).toEqual([
      { part: null, currency: 840, rows: [["2025-02-22 12:00", 8000, "Top-up by *1234"], ["2025-03-13 23:00", -5000, "Exchanged to EUR"], ["2025-03-14 10:00", -2000, "Revolut Ltd"]] },
      { part: null, currency: 978, rows: [["2025-03-13 23:00", 4500, "Exchanged to EUR"], ["2025-04-13 18:00", -75, "Game Shop"]] },
      { part: "Savings", currency: 978, rows: [["2025-04-24 10:00", 500, "To pocket"]] },
    ]);
    expect(statements[1].rows.map((r) => [r.commission, r.ownTransfer])).toEqual([[null, true], [1n, false]]);
  });

  test("own transfers are categorised, and investments feed the mirror account", async () => {
    const at = "2026-01-01T00:00:00.000Z";
    const store: Store = { rates: [], docs: {
      connection: [{ id: "r", parentId: null, refId: null, ext: null, v: 1, createdAt: at, updatedAt: at, body: { provider: "revolut", label: "Revolut", lastSyncedAt: null } }],
    } };
    const [usd] = await readStatements("revolut", REVOLUT);
    const { plan, accounts } = await planImport(store, "r", [{ statement: usd, target: { newAccount: "Dollars" } }]);
    expect(accounts[0].rows.map((r) => [r.tx.category, r.status])).toEqual([[OWN_OUT, "new"], [OWN_OUT, "new"], [OWN_IN, "new"]]);

    const docs: Record<string, unknown[]> = { ...store.docs };
    for (const p of plan.puts) docs[p.kind] = [...(docs[p.kind] ?? []).filter((d) => (d as { id: string }).id !== p.id), { ...p, refId: null, v: 1, createdAt: at, updatedAt: at }];
    const next: Store = { rates: [], docs: docs as Store["docs"] };
    const again = await planImport(next, "r", [{ statement: usd, target: { accountId: accounts[0].id } }]);
    expect(again.accounts[0].counts).toEqual({ new: 0, existing: 3, edited: 0, missing: 0 });
    const mirrored = planMirrors(next).plan.puts.filter((p) => p.kind === "transaction").map((p) => (p.body as Bodies["transaction"]).amount);
    expect(mirrored).toEqual([2000]);
  });

  test("reads the savings file in the fund's currency", async () => {
    const [statement] = await readStatements("revolut", csv(SAVINGS_HEAD,
      '"Dec 16, 2026, 12:00:10 PM",BUY USD Class R IE000H9J0QX4,"1,200.29","27,606.67",23.0000,1.00,1200.29',
      '"Dec 16, 2026, 2:00:20 AM",Service Fee Charged USD Class IE000H9J0QX4,-0.0241,-0.5543,23.0000,,',
      '"Dec 16, 2026, 2:00:20 AM",Return PAID USD Class R IE000H9J0QX4,0.0641,1.4743,23.0000,,',
      '"Dec 11, 2026, 12:20:30 AM",SELL USD Class R IE000H9J0QX4,-300.15,"-6,903.45",23.0000,1.00,300.15',
      '"Dec 10, 2026, 2:00:40 AM",Return Reinvested USD Class R IE000H9J0QX4,0.0700,1.6100,23.0000,1.00,0.07'));
    expect(show(statement)).toEqual({ part: "Savings", currency: 840, rows: [
      ["2026-12-16 12:00", 120029, "BUY USD Class R IE000H9J0QX4"],
      ["2026-12-16 02:00", -2, "Service Fee Charged USD Class IE000H9J0QX4"],
      ["2026-12-16 02:00", 6, "Return PAID USD Class R IE000H9J0QX4"],
      ["2026-12-11 00:20", -30015, "SELL USD Class R IE000H9J0QX4"],
    ] });
    expect(statement.rows.map((r) => r.ownTransfer)).toEqual([true, false, false, true]);
    expect(readStatements("revolut", csv(SAVINGS_HEAD, '"Dec 16, 2026, 2:00:20 AM",Something New USD Class R X,1.00,1,1,,')))
      .rejects.toThrow("Can’t read line 2: “Something New USD Class R X”");
  });

  test("reinvested interest is counted once and withdrawn interest is money out", async () => {
    const bought = ["0.40", "0.05", "0.61", "1.10", "0.02", "0.45", "2.30"];
    const line = (month: string, day: number, what: string, value: string) => `"${month} ${day}, 2026, 2:00:00 AM",${what} USD Class R IE000H9J0QX4,${value},1,22,,`;
    const lines = [
      line("Jan", 1, "BUY", "1000.00"),
      line("Jan", 2, "Return PAID", "20.00"),
      line("Jan", 3, "Return PAID", "5.00"),
      ...bought.flatMap((v, i) => [line("Mar", i * 3 + 1, "Return Reinvested", v), line("Mar", i * 3 + 2, "BUY", v)]),
      line("Jan", 28, "Return WITHDRAWN", "-0.75"),
      line("May", 3, "Return Reinvested", "1.25"),
      line("May", 7, "Return WITHDRAWN", "-1.25"),
      line("May", 7, "Return WITHDRAWN", "-0.25"),
      line("Nov", 25, "Return Reinvested", "2.75"),
      line("Dec", 1, "Return WITHDRAWN", "2.75"),
    ];
    for (const order of [lines, lines.toReversed()]) {
      const [statement] = await readStatements("revolut", csv(SAVINGS_HEAD, ...order));
      expect(sum(statement)).toBe(102000);
    }
  });
});
