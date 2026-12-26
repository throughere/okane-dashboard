import { describe, expect, test } from "bun:test";
import { zipSync } from "fflate";
import type { Bodies, Store } from "#lib/engine/model.ts";
import { localDay, localTime } from "#lib/time.ts";
import { planImport, readStatements } from "./import.ts";
import { OWN_IN, OWN_OUT, planMirrors } from "./mirrors.ts";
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
  ];

  test("reads utf-16 and utf-8 files, split by account, without rejected debits", async () => {
    for (const delimiter of ["\t", ";", ","]) {
      const text = [HEAD, ...ROWS].map((r) => r.map((c) => `"${c}"`).join(delimiter)).join("\r\n");
      const utf16 = new Uint8Array(new Uint16Array([0xfeff, ...[...text].map((c) => c.charCodeAt(0))]).buffer);
      for (const bytes of [utf16, enc.encode(text)]) {
        expect((await readStatements("ceska-sporitelna", bytes)).map(show)).toEqual([
          { part: "Plus účet", currency: 203, rows: [["2026-12-17 00:00", -100390, "Albert"], ["2026-12-15 00:00", 100, "Test"]] },
          { part: "Spořicí účet", currency: 203, rows: [["2026-12-15 00:00", 500, "Úrok"]] },
        ]);
      }
    }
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
