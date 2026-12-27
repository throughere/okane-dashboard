import { describe, expect, test } from "bun:test";
import type { Bodies, Doc, Store } from "#lib/engine/model.ts";
import { accountOf, belongsTo, planImport, readStatements } from "./import.ts";
import type { Plan } from "./plan.ts";

const EN = `"Date and time",Description,MCC,"Card currency amount, (UAH)","Operation amount","Operation currency","Exchange rate","Commission, (UAH)","Cashback amount, (UAH)",Balance`;
const UK = `"Дата i час операції","Деталі операції",MCC,"Сума в валюті картки (UAH)","Сума в валюті операції",Валюта,Курс,"Сума комісій (UAH)","Сума кешбеку (UAH)","Залишок після операції"`;
const ROWS = [
  `"31.12.2025 02:00:10","From USD card",4829,84.42,2.01,USD,42.0,—,—,900.42`,
  `"27.12.2025 21:00:20","Top up ""Подорож""",8398,-20.0,-20.0,UAH,—,—,0.4,816.0`,
  `"11.09.2022 17:00:30","444400******1111",4829,-5050.0,-5050.0,UAH,—,50.0,—,836.0`,
  `"28.12.2021 01:00:40",Market,5262,15.0,15.0,UAH,—,—,—,30.0`,
  `"28.12.2021 01:00:40",Market,5262,15.0,15.0,UAH,—,—,—,15.0`,
];
const csv = (...lines: string[]) => new TextEncoder().encode(lines.join("\n") + "\n");
const parseMonobank = async (file: Uint8Array) => (await readStatements("monobank", file))[0];
const NOW = "2026-01-01T00:00:00.000Z";

const doc = <B>(id: string, parentId: string | null, body: B): Doc<B> =>
  ({ id, parentId, refId: null, ext: null, v: 1, body, createdAt: NOW, updatedAt: NOW });
const tx = (id: string, date: string, amount: number): Doc<Bodies["transaction"]> =>
  doc(id, "black", {
    externalId: id, date, amount, currency: 980, originalAmount: null, originalCurrency: null, description: "Банк",
    mcc: null, category: null, status: "booked", commission: null, edit: { note: "kept" },
  });

const store = (transaction: Doc<Bodies["transaction"]>[] = []): Store => ({
  rates: [],
  docs: {
    connection: [
      doc("m", null, { provider: "monobank", label: "Monobank", lastSyncedAt: null }),
      doc("r", null, { provider: "revolut", label: "Revolut", lastSyncedAt: null }),
    ],
    account: [
      doc("black", "m", { title: "black", type: "CACC", currency: 980, externalId: "a" }),
      doc("usd", "m", { title: "usd", type: "CACC", currency: 840, externalId: "b" }),
      doc("other", "r", { title: "other", type: "CACC", currency: 980, externalId: "c" }),
    ],
    transaction,
  },
});

const applied = (s: Store, plan: Plan): Store => {
  const docs = structuredClone(s.docs) as Record<string, Doc<unknown>[]>;
  for (const p of plan.puts) {
    docs[p.kind] = (docs[p.kind] ?? []).filter((d) => d.id !== p.id);
    docs[p.kind].push({ ...doc(p.id, p.parentId, p.body), ext: p.ext });
  }
  return { rates: [], docs: docs as Store["docs"] };
};

describe("monobank statement", () => {
  test("reads every column, and both languages give the same rows", async () => {
    const { currency, rows } = await parseMonobank(csv(EN, ...ROWS));
    expect(currency).toBe(980);
    expect(rows.map(({ raw, ...r }) => r)).toEqual([
      { date: new Date("2025-12-31T00:00:10Z"), amount: 8442n, originalAmount: 201n, originalCurrency: 840, description: "From USD card", mcc: 4829, category: null, commission: null, ownTransfer: false },
      { date: new Date("2025-12-27T19:00:20Z"), amount: -2000n, originalAmount: null, originalCurrency: null, description: 'Top up "Подорож"', mcc: 8398, category: null, commission: null, ownTransfer: false },
      { date: new Date("2022-09-11T14:00:30Z"), amount: -505000n, originalAmount: null, originalCurrency: null, description: "444400******1111", mcc: 4829, category: null, commission: 5000n, ownTransfer: false },
      ...[0, 1].map(() => ({ date: new Date("2021-12-27T23:00:40Z"), amount: 1500n, originalAmount: null, originalCurrency: null, description: "Market", mcc: 5262, category: null, commission: null, ownTransfer: false })),
    ]);
    const uk = await parseMonobank(csv(UK, ...ROWS));
    expect(uk.rows.map(({ raw, ...r }) => r)).toEqual(rows.map(({ raw, ...r }) => r));
    expect(rows[0].raw.Balance).toBe("900.42");
  });

  test("refuses other files and any row it can’t read", async () => {
    expect(parseMonobank(csv("Type,Product,Amount", "a,b,1"))).rejects.toThrow("Not a Monobank statement. Export it as CSV in English or Ukrainian.");
    expect(await readStatements("monobank", csv(EN))).toEqual([]);
    expect(parseMonobank(csv(EN, ROWS[0], `"01.13.2025 10:00:00",X,1,1.0,1.0,UAH,—,—,—,1.0`))).rejects.toThrow("Can’t read line 3: “01.13.2025 10:00:00”");
    expect(parseMonobank(csv(EN, `"01.12.2025 10:00:00",X,1,"1,000",1.0,UAH,—,—,—,1.0`))).rejects.toThrow("Can’t read line 2: “1,000”");
    expect(readStatements("revolut", csv(EN))).rejects.toThrow("Not a Revolut statement. Export it as CSV in English.");
    expect(readStatements("manual", csv(EN))).rejects.toThrow("Choose a bank");
  });
});

describe("import", () => {
  const black = { accountId: "black" };
  const counts = (r: Awaited<ReturnType<typeof planImport>>) => r.accounts.map((a) => [a.title, a.counts]);
  const c = (n: number, existing = 0, edited = 0, missing = 0) => ({ new: n, existing, edited, missing });

  test("adds everything to the chosen account once, repeated rows included", async () => {
    const s = store();
    const statement = await parseMonobank(csv(EN, ...ROWS));
    const r = await planImport(s, "m", [{ statement, target: black }]);
    expect(counts(r)).toEqual([["black", c(5)]]);
    const txs = r.plan.puts.filter((p) => p.kind === "transaction");
    expect(txs.every((p) => p.parentId === "black")).toBe(true);
    expect(new Set(txs.map((p) => p.ext)).size).toBe(5);
    const again = await planImport(applied(s, r.plan), "m", [{ statement, target: black }]);
    expect(counts(again)).toEqual([["black", c(0, 5)]]);
    expect(again.plan.puts.map((p) => p.id)).toEqual(["black", "m"]);
  });

  test("notes the import time on the connection and on the accounts it read", async () => {
    const files = [{ statement: await parseMonobank(csv(EN, ...ROWS)), target: black }];
    const { plan } = await planImport(store(), "m", files, { now: new Date(NOW) });
    const noted = plan.puts.flatMap((p) => ("lastSyncedAt" in p.body! ? [[p.kind, p.id, p.body.lastSyncedAt]] : []));
    expect(noted).toEqual([["account", "black", NOW], ["connection", "m", NOW]]);
    expect(plan.puts.find((p) => p.id === "black")!.body).toMatchObject({ title: "black", currency: 980 });
    const added = plan.puts.flatMap((p) => (p.kind === "transaction" ? [(p.body as Bodies["transaction"]).importedAt] : []));
    expect(added).toEqual(Array(5).fill(NOW));
  });

  test("marks edited rows, leaves stored rows alone and adds the missing repeat", async () => {
    const plain = tx("t1", "2021-12-27T23:00:40.000Z", 1500);
    plain.body.edit = null;
    const s = store([plain, tx("t2", "2025-12-27T19:00:20.000Z", -2000)]);
    const r = await planImport(s, "m", [{ statement: await parseMonobank(csv(EN, ...ROWS)), target: black }]);
    expect(counts(r)).toEqual([["black", c(3, 1, 1)]]);
    expect(r.accounts[0].rows.find((x) => x.status === "edited")!.tx.id).toBe("t2");
    expect(r.plan.puts.some((p) => p.id === "t1" || p.id === "t2")).toBe(false);
  });

  test("a category or status alone does not count as edited", async () => {
    const t = tx("t2", "2025-12-27T19:00:20.000Z", -2000);
    const files = [{ statement: await parseMonobank(csv(EN, ROWS[1])), target: black }];
    for (const [edit, expected] of [
      [{ category: "Cafe", status: "booked" }, c(0, 1)],
      [{ category: "Cafe", amount: -100 }, c(0, 0, 1)],
      [{ excluded: true }, c(0, 0, 1)],
    ] as const) {
      t.body.edit = edit;
      expect(counts(await planImport(store([t]), "m", files))).toEqual([["black", expected]]);
    }
  });

  test("the preview applies rules, and the user's own category wins", async () => {
    const s = store([tx("t2", "2025-12-27T19:00:20.000Z", -2000)]);
    s.docs.transaction![0].body.edit = { category: "Mine" };
    s.docs.rule = [doc("r", null, {
      name: "all", priority: 1, enabled: true, conditions: [], match: "all",
      setCategory: "Ruled", setDescription: "Shop", setExcluded: null, createdAt: "2026-01-01T00:00:00.000Z",
    })];
    const r = await planImport(s, "m", [{ statement: await parseMonobank(csv(EN, ...ROWS)), target: black }]);
    const { rows } = r.accounts[0];
    expect(rows.map((x) => x.tx.category).sort()).toEqual(["Mine", "Ruled", "Ruled", "Ruled", "Ruled"]);
    expect(rows.every((x) => x.tx.description === "Shop")).toBe(true);
    expect(r.plan.puts.filter((p) => p.kind === "transaction").every((p) => (p.body as { category: null }).category === null)).toBe(true);
  });

  test("shows rows the statement lacks, only inside its period, and removes them only when asked", async () => {
    const s = store([
      tx("before", "2021-12-27T23:00:39.000Z", 1),
      tx("inside", "2023-01-01T10:00:00.000Z", 2),
      tx("after", "2025-12-31T00:00:11.000Z", 3),
    ]);
    const files = [{ statement: await parseMonobank(csv(EN, ...ROWS)), target: black }];
    const r = await planImport(s, "m", files);
    expect(counts(r)).toEqual([["black", c(5, 0, 0, 1)]]);
    expect(r).toMatchObject({ removed: 0, plan: { deletes: [] } });
    const removing = await planImport(s, "m", files, { removeMissing: ["black"] });
    expect(removing).toMatchObject({ added: 5, removed: 1, plan: { deletes: ["inside"] } });
  });

  test("a cancelled payment stored earlier is not reported as missing", async () => {
    const s = store([tx("cancelled", "2023-01-01T10:00:00.000Z", 2)]);
    s.docs.transaction![0].body.status = "information";
    const files = [{ statement: await parseMonobank(csv(EN, ...ROWS)), target: black }];
    expect(counts(await planImport(s, "m", files))).toEqual([["black", c(5)]]);
  });

  test("a gap between two files of one account is not treated as missing", async () => {
    const s = store([tx("gap", "2024-01-01T10:00:00.000Z", 2)]);
    const a = await parseMonobank(csv(EN, ...ROWS.slice(0, 2)));
    const b = await parseMonobank(csv(EN, ...ROWS.slice(2)));
    expect(counts(await planImport(s, "m", [a, b].map((statement) => ({ statement, target: black }))))).toEqual([["black", c(5)]]);
  });

  test("overlapping files of one account are counted once", async () => {
    const a = await parseMonobank(csv(EN, ...ROWS.slice(0, 4)));
    const b = await parseMonobank(csv(UK, ...ROWS.slice(1)));
    const s = store([tx("t2", "2025-12-27T19:00:20.000Z", -2000)]);
    expect(counts(await planImport(s, "m", [a, b].map((statement) => ({ statement, target: black }))))).toEqual([["black", c(4, 0, 1)]]);
  });

  test("each file goes to its own account, and files with one new name share it", async () => {
    const uah = await parseMonobank(csv(EN, ...ROWS));
    const usd = await parseMonobank(csv(EN.replaceAll("(UAH)", "(USD)"), ROWS[1]));
    const s = store();
    const r = await planImport(s, "m", [
      { statement: uah, target: black },
      { statement: usd, target: { accountId: "usd" } },
      { statement: uah, target: { newAccount: " White " } },
      { statement: uah, target: { newAccount: "White" } },
    ]);
    expect(counts(r)).toEqual([["black", c(5)], ["usd", c(1)], ["White", c(5)]]);
    for (const a of r.accounts) {
      expect(r.plan.puts.filter((p) => p.kind === "transaction" && p.parentId === a.id).length).toBe(a.counts.new);
    }
    const added = r.plan.puts.filter((p) => p.kind === "account" && !s.docs.account!.some((a) => a.id === p.id));
    expect(added.map((p) => p.body)).toMatchObject([{ title: "White", currency: 980 }]);
  });

  test("a file belongs to the account it was imported to before, not to another one", async () => {
    const file = { ...(await parseMonobank(csv(EN, ...ROWS))), part: "Card *1111" }, other = { ...file, part: "Card *2222" };
    expect(belongsTo(store(), "black", { ...file, part: null })).toBe(true);
    expect(belongsTo(store(), "black", file)).toBe(false);
    expect(belongsTo(store([tx("t2", "2025-12-27T19:00:20.000Z", -2000)]), "black", file)).toBe(true);
    const after = applied(store(), (await planImport(store(), "m", [{ statement: file, target: black }])).plan);
    expect(after.docs.account!.find((a) => a.id === "black")!.body.part).toBe("Card *1111");
    expect([belongsTo(after, "black", file), belongsTo(after, "black", other), belongsTo(after, "black", { ...file, part: null })]).toEqual([true, false, false]);
    const both = await planImport(store(), "m", [file, other].map((statement) => ({ statement, target: black })));
    expect(applied(store(), both.plan).docs.account!.find((a) => a.id === "black")!.body.part).toBeUndefined();
  });

  test("another card’s file for the same days isn’t taken for the only account", async () => {
    const file = await parseMonobank(csv(EN, ...ROWS));
    const spent = (n: number) => tx(`o${n}`, `2025-12-28T10:0${n}:00.000Z`, -500 - n);
    expect(belongsTo(store([spent(1), spent(2)]), "black", file)).toBe(false);
    expect(belongsTo(store([spent(1), tx("t2", "2025-12-27T19:00:20.000Z", -2000), tx("t3", "2025-12-31T00:00:10.000Z", 8442)]), "black", file)).toBe(true);
    expect(belongsTo(store([tx("old", "2020-01-01T00:00:00.000Z", -100)]), "black", file)).toBe(true);
  });

  test("a file finds the only account that already has its transactions", async () => {
    const file = await parseMonobank(csv(EN, ...ROWS)), row = tx("t2", "2025-12-27T19:00:20.000Z", -2000);
    expect(accountOf(store(), "m", file)).toBeNull();
    expect(accountOf(store([row]), "m", file)).toBe("black");
    expect(accountOf(store([row]), "other", file)).toBeNull();
    const white = doc("white", "m", { ...store().docs.account!.find((a) => a.id === "black")!.body, externalId: "white" });
    const two = (more: Doc<Bodies["transaction"]>[]) => { const s = store([row, ...more]); return { ...s, docs: { ...s.docs, account: [...s.docs.account!, white] } }; };
    expect(accountOf(two([]), "m", file)).toBe("black");
    expect(accountOf(two([{ ...tx("t3", "2025-12-27T19:00:20.000Z", -2000), parentId: "white" }]), "m", file)).toBeNull();
    const [last] = file.rows.map((r) => r.date).sort((a, b) => +b - +a);
    expect(accountOf(store([row, ...[1, 2].map((n) => tx(`o${n}`, last.toISOString(), -77700 - n))]), "m", file)).toBeNull();
  });

  test("accounts drafted in the dialog are created only when used, and stored ones can be renamed", async () => {
    const statement = await parseMonobank(csv(EN, ...ROWS));
    const accounts = [
      { id: "new-1", title: " White ", currency: 980 },
      { id: "new-2", title: "Unused", currency: 980 },
      { id: "black", title: "Black card", currency: 980 },
      { id: "usd", title: "usd", currency: 840 },
    ];
    const files = [{ statement, target: { accountId: "new-1" } }, { statement, target: { accountId: "new-1" } }];
    const r = await planImport(store(), "m", files, { accounts });
    expect(counts(r)).toEqual([["White", c(5)]]);
    expect(r.renamed).toBe(1);
    expect(r.plan.puts.filter((p) => p.kind === "account").map((p) => [p.id, (p.body as { title: string }).title]).sort()).toEqual([
      ["black", "Black card"], ["new-1", "White"],
    ]);
    accounts[0].title = " ";
    expect(planImport(store(), "m", files, { accounts })).rejects.toThrow("Enter a name");
  });

  test("a repeated hour when the clocks go back is still recognised", async () => {
    const statement = await parseMonobank(csv(EN, `"26.10.2025 03:30:00",X,1,-5.0,-5.0,UAH,—,—,—,1.0`));
    for (const at of ["2025-10-26T00:30:00.000Z", "2025-10-26T01:30:00.000Z"]) {
      expect(counts(await planImport(store([tx("t", at, -500)]), "m", [{ statement, target: black }]))).toEqual([["black", c(0, 0, 1)]]);
    }
  });

  test("a removed row can come back without clashing with its twin", async () => {
    const s = store();
    const statement = await parseMonobank(csv(EN, ...ROWS.slice(3)));
    const full = applied(s, (await planImport(s, "m", [{ statement, target: black }])).plan);
    full.docs.transaction = full.docs.transaction!.slice(1);
    const r = await planImport(full, "m", [{ statement, target: black }]);
    expect(counts(r)).toEqual([["black", c(1, 1)]]);
    expect(r.plan.puts.find((p) => p.kind === "transaction")!.ext).not.toBe(full.docs.transaction[0].body.externalId);
  });

  test("refuses a wrong account", async () => {
    const statement = await parseMonobank(csv(EN, ...ROWS));
    const plan = (target: Parameters<typeof planImport>[2][number]["target"]) => planImport(store(), "m", [{ statement, target }]);
    expect(plan({ newAccount: " " })).rejects.toThrow("Enter a name");
    expect(plan({ newAccount: "Black" })).rejects.toThrow("“Black” already exists");
    expect(plan({ accountId: "usd" })).rejects.toThrow("This statement is in UAH. Choose another account.");
    expect(plan({ accountId: "other" })).rejects.toThrow("Choose an account");
  });
});
