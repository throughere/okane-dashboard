import { expect, test } from "bun:test";
import { deleteRegular, ignoreRegular, put, restoreRegular, setRegular, type Change } from "#lib/client/commands/index.ts";
import type { Put } from "#lib/client/codec.ts";
import { addDays } from "./clock.ts";
import { buildLedger } from "./ledger.ts";
import type { Docs } from "./model.ts";
import { listRegular, payeeKey, regularIds } from "./regular.ts";

const TODAY = "2026-12-20";
const bank = put("connection", { provider: "otp", label: "Bank", lastSyncedAt: null });
const old = put("connection", { provider: "revolut", label: "Old", lastSyncedAt: null });
const card = put("account", { title: "Card", type: "CARD", currency: 980, externalId: "card" }, { parentId: bank.id });
const quiet = put("account", { title: "Quiet", type: "CARD", currency: 980, externalId: "quiet" }, { parentId: old.id });

let n = 0;
const tx = (day: string, amount: number, description: string, more: object = {}, account = card) =>
  put("transaction", {
    externalId: `r${++n}`, date: `${day}T10:00:00.000Z`, amount: -amount, currency: 980, originalAmount: null, originalCurrency: null,
    description, mcc: null, category: null, status: "booked", commission: null, edit: null, ...more,
  } as never, { parentId: account.id });

const monthly = (from: number, to: number, day: number, amount: number | ((i: number) => number), payee: string, more = {}, account = card) =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const at = new Date(Date.UTC(2026, from - 1 + i, day)).toISOString().slice(0, 10);
    return tx(at, typeof amount === "number" ? amount : amount(i), payee, more, account);
  });

const latest = tx("2026-12-19", 5000, "Shop");

const ledgerOf = (puts: Put[]) => {
  const docs: Docs = {};
  for (const p of [bank, old, card, quiet, latest, ...puts]) ((docs[p.kind] ??= []) as Put[]).push(p);
  return buildLedger({ docs, rates: [], today: TODAY });
};

const listed = (puts: Put[]) => listRegular(ledgerOf(puts), 980).items;
const brief = (puts: Put[]) => listed(puts).map((r) => [r.payee, r.every, r.state, r.next]);

test("a monthly payment is found with its next day and price per year", () => {
  const [netflix, ...rest] = listed(monthly(7, 12, 3, 33000, "Netflix"));
  expect(rest).toEqual([]);
  expect(netflix).toMatchObject({ payee: "Netflix", every: "month", state: "active", next: "2027-01-03", late: false, amount: -33000, perMonth: -33000, perYear: -396000, change: null });
  expect(netflix.payments).toHaveLength(6);
  expect(regularIds(ledgerOf([]), netflix.id)).toEqual([]);
});

test("weeks, quarters and years are told apart", () => {
  const weeks = Array.from({ length: 9 }, (_, i) => tx(addDays("2026-12-16", -7 * i), 9000, "Lesson"));
  const quarters = ["2026-02-10", "2026-05-11", "2026-08-10", "2026-11-10"].map((d) => tx(d, 70000, "Insurance"));
  const years = ["2025-03-01", "2026-03-02"].map((d) => tx(d, 120000, "Domain"));
  expect(brief([...weeks, ...quarters, ...years])).toEqual([
    ["Lesson", "week", "active", "2026-12-23"],
    ["Insurance", "3months", "active", "2027-02-10"],
    ["Domain", "year", "active", "2027-03-02"],
  ]);
});

test("a month without an import doesn’t stop a payment, a month without paying does", () => {
  expect(brief(monthly(5, 10, 8, 20000, "Phone"))).toEqual([["Phone", "month", "stopped", null]]);
  expect(brief(monthly(5, 10, 8, 20000, "Phone", {}, quiet))).toEqual([["Phone", "month", "active", "2027-01-08"]]);
  expect(brief([...monthly(5, 7, 8, 20000, "Phone"), ...monthly(9, 12, 8, 20000, "Phone")])).toEqual([["Phone", "month", "active", "2027-01-08"]]);
  expect(listed(monthly(6, 11, 15, 20000, "Phone"))[0]).toMatchObject({ state: "active", next: "2026-12-15", late: true });
});

test("a payment on the 31st keeps to the end of short months", () => {
  const days = ["2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"];
  expect(brief(days.map((d) => tx(d, 45000, "Rent")))).toEqual([["Rent", "month", "active", "2026-12-31"]]);
});

test("bills that change every month show the last one", () => {
  const [power] = listed(monthly(5, 12, 10, (i) => [40000, 90000, 52000, 110000, 60000, 95000, 48000, 105000][i], "Yasno"));
  expect(power).toMatchObject({ every: "month", change: null, amount: -105000, perYear: Math.round((-600000 / (214 + 30.44)) * 365.25) });
});

test("one payee can have two payments, and a new price stays the same payment", () => {
  const apple = [...monthly(1, 12, 3, 4500, "Apple"), ...monthly(1, 8, 17, 16900, "Apple"), ...monthly(9, 12, 17, 19900, "Apple"), tx("2026-04-22", 99900, "Apple"), tx("2026-04-23", 2100, "Apple")];
  const items = listed(apple);
  expect(items.map((r) => [r.every, r.amount, r.payments.length, r.change && [r.change.day, r.change.from, r.change.to]])).toEqual([
    ["month", -4500, 12, null],
    ["month", -19900, 12, ["2026-09-17", 16900, 19900]],
  ]);
});

test("the bank’s other currency is the price", () => {
  const usd = Array.from({ length: 6 }, (_, i) => monthly(7 + i, 7 + i, 5, 41000 + i * 900, "Claude", { originalAmount: -(i < 4 ? 2000 : 2500), originalCurrency: 840 })[0]);
  expect(listed(usd)[0].change).toEqual({ day: "2026-11-05", from: 2000, to: 2500, currency: 840 });
});

test("shops, own transfers and money in are not regular payments", () => {
  const shop = [2, 5, 11, 12, 19, 33, 41, 44, 58, 60, 71, 90, 93, 101, 120, 122].map((d, i) => tx(addDays(TODAY, -d), 9000 + (i * 7919) % 60000, "Silpo"));
  const metro = Array.from({ length: 80 }, (_, i) => tx(addDays(TODAY, -Math.floor(i * 2.3)), 800, "Metro"));
  const own = monthly(5, 12, 6, 100000, "To savings", { category: "Transfer to own account" });
  const pay = monthly(5, 12, 5, -5000000, "Salary");
  expect(brief([...shop, ...metro, ...own, ...pay])).toEqual([]);
});

test("numbers in a payee don’t split it", () => {
  expect(payeeKey("NETFLIX.COM 866-579-7172")).toBe(payeeKey("Netflix.com"));
  expect(payeeKey("PAYPAL *SPOTIFY P1A2B3C4")).toBe("paypal spotify");
  expect(payeeKey("12345")).toBe("12345");
});

const apply = (list: Put[], c: Change) => [...list.filter((p) => !c.deletes.includes(p.id) && !c.puts.some((x) => x.id === p.id)), ...c.puts];
const ignoredOf = (puts: Put[]) => listRegular(ledgerOf(puts), 980).ignored;

test("payments can be deleted, brought back, changed and added", () => {
  const gym = monthly(7, 12, 1, 90000, "Gym"), dentist = [tx("2026-02-02", 150000, "Dentist"), tx("2026-08-20", 80000, "Dentist")];
  const docs = [...gym, ...dentist];
  const whole = { payee: "Gym", amount: null, currency: null };

  const gone = apply(docs, deleteRegular(ledgerOf(docs), listed(docs)[0]));
  expect(brief(gone)).toEqual([]);
  expect(ignoredOf(gone)).toMatchObject([whole]);
  expect(listRegular(ledgerOf(gone), 980).free).toContain("Gym");
  expect(brief(apply(gone, restoreRegular(ledgerOf(gone), ignoredOf(gone)[0])))).toEqual(brief(docs));
  const again = apply(gone, setRegular(ledgerOf(gone), { ...whole, every: "month" }));
  expect(brief(again)).toEqual(brief(docs));
  expect(ignoredOf(again)).toEqual([]);

  const yearly = apply(docs, setRegular(ledgerOf(docs), { ...whole, every: "year" }));
  expect(brief(yearly)).toEqual([["Gym", "year", "active", "2027-12-01"]]);

  const added = apply(docs, setRegular(ledgerOf(docs), { payee: "dentist ", amount: null, currency: null, every: "6months" }));
  const own = listed(added).find((r) => r.payee === "Dentist")!;
  expect(own).toMatchObject({ every: "6months", found: false, state: "active", next: "2027-02-20" });
  expect(apply(added, deleteRegular(ledgerOf(added), own))).toHaveLength(docs.length);
  expect(() => setRegular(ledgerOf(docs), { ...whole, every: "day" })).toThrow("Choose how often");
  expect(() => ignoreRegular(ledgerOf(docs), { payee: "", amount: null, currency: null })).toThrow("Choose a payee");
});

test("deleting one of two payments keeps the other", () => {
  const apple = [...monthly(1, 12, 3, 4500, "Apple"), ...monthly(1, 12, 17, 16900, "Apple")];
  const music = listed(apple).find((r) => r.amount === -16900)!;
  expect(music.target).toEqual({ payee: "Apple", amount: 16900, currency: 980 });
  const gone = apply(apple, deleteRegular(ledgerOf(apple), music));
  expect(listed(gone).map((r) => r.amount)).toEqual([-4500]);
  expect(ignoredOf(gone)).toMatchObject([music.target]);
  expect(listed(apply(apple, ignoreRegular(ledgerOf(apple), { payee: "Apple", amount: null, currency: null })))).toEqual([]);
});

const inCategory = (category: string, payee: string, list: [string, number][]) => list.map(([day, amount]) => tx(day, amount, payee, { category }));

test("one bill under several names is one payment", () => {
  const internet = [
    ...inCategory("Internet", "Old net", [["2024-05-04", 15000], ["2024-06-04", 15000], ["2024-07-04", 15000]]),
    ...inCategory("Internet", "PAY*NET", [["2025-12-04", 21000], ["2026-02-28", 25000], ["2026-04-02", 25000], ["2026-05-01", 24000], ["2026-06-04", 25000]]),
    ...inCategory("Internet", "Internet and TV", [["2026-01-04", 22000], ["2026-01-17", 26000], ["2026-07-04", 33000], ["2026-08-04", 17500], ["2026-09-04", 25000], ["2026-10-01", 25000], ["2026-11-01", 25000], ["2026-11-14", 25000]]),
  ];
  const [bill, ...rest] = listed(internet);
  expect(rest).toEqual([]);
  expect(bill).toMatchObject({ payee: "Internet and TV", every: "month", state: "active", next: "2027-01-04", amount: -25000, change: null, first: "2024-05-04" });
  expect(bill.payments).toHaveLength(internet.length);
  expect(new Set(bill.payments.map((p) => p.payee))).toEqual(new Set(["Old net", "PAY*NET", "Internet and TV"]));
  const renamed = [...apply(internet, deleteRegular(ledgerOf(internet), bill)), ...inCategory("Internet", "PAY*NET", [["2026-12-06", 25000]])];
  expect(listed(renamed)).toEqual([]);
  expect(listed(apply(renamed, restoreRegular(ledgerOf(renamed), ignoredOf(renamed)[0])))).toMatchObject([{ state: "active", last: "2026-12-06" }]);
});

test("a bill paid on no exact day is still found", () => {
  const days = ["2026-03-04", "2026-04-09", "2026-05-02", "2026-06-06", "2026-07-01", "2026-08-08", "2026-09-03", "2026-10-07", "2026-11-02", "2026-12-06"];
  const phone = inCategory("Phone", "Kyivstar", days.map((day, i) => [day, 20000 + (i % 3) * 4000]));
  expect(brief(phone)).toEqual([["Kyivstar", "month", "active", "2027-01-06"]]);
  expect(brief([...phone, ...inCategory("Phone", "Kyivstar", [["2026-09-15", 21000]])])).toEqual([["Kyivstar", "month", "active", "2027-01-06"]]);
});

test("a shop with the same price a few times and payments that ended long ago stay out", () => {
  const food = Array.from({ length: 160 }, (_, i) => inCategory("Groceries", `Shop ${"abcdefgh"[i % 8]}`, [[addDays(TODAY, -Math.floor(i * 2.1)), 5000 + ((i * 7919) % 60000)]])[0]);
  const snack = inCategory("Groceries", "Corner shop", [["2026-06-27", 2700], ["2026-07-28", 2700], ["2026-08-26", 2700], ["2026-09-27", 2700]]);
  const old = ledgerOf([...food, ...snack, ...inCategory("Internet", "Old net", [["2024-06-01", 20000], ["2024-07-01", 20000], ["2024-08-01", 20000], ["2024-09-01", 20000]])]);
  const { items, free } = listRegular(old, 980);
  expect(items).toEqual([]);
  expect(free).toContain("Old net");
  expect(free).toContain("Corner shop");
});

test("two bills in one category stay two", () => {
  const water = inCategory("Utilities", "Water", [6, 7, 8, 9, 10, 11, 12].map((m) => [`2026-${String(m).padStart(2, "0")}-10`, 21000 + m * 900]));
  const gas = [...inCategory("Utilities", "Gas", [6, 7, 8, 9].map((m) => [`2026-0${m}-12`, 40000])), ...inCategory("Utilities", "Naftogaz", [10, 11, 12].map((m) => [`2026-${m}-12`, 41000]))];
  expect(listed([...water, ...gas]).map((r) => [r.payee, r.state, r.payments.length])).toEqual([["Water", "active", 7], ["Naftogaz", "active", 7]]);
});

test("a payment every 28 days isn’t monthly", () => {
  const phone = Array.from({ length: 11 }, (_, i) => tx(addDays("2026-12-11", -28 * i), i === 4 ? 44000 : 40000, "Mobile"));
  const [mobile] = listed(phone);
  expect(mobile).toMatchObject({ every: "4weeks", next: "2027-01-08", amount: -40000, perYear: Math.round((-40000 * 365.25) / 28) });
  expect(mobile.payments).toHaveLength(11);
});

test("small extra payments between the regular ones don’t count, a new price does", () => {
  const plan = Array.from({ length: 11 }, (_, i) => tx(addDays("2026-12-11", -28 * i), 40000, "Mobile"));
  const extra = [["2026-12-16", 5000], ["2026-10-20", 100], ["2026-10-16", 16000], ["2026-09-26", 5000], ["2026-09-28", 5000], ["2026-09-30", 5000], ["2026-10-03", 12500]].map(([day, amount]) => tx(day as string, amount as number, "mobile"));
  const [mobile] = listed([...plan, ...extra]);
  expect(mobile).toMatchObject({ every: "4weeks", amount: -40000, last: "2026-12-11", next: "2027-01-08" });
  expect(mobile.payments).toHaveLength(11);
  const cheap = monthly(1, 12, 3, (i) => (i < 9 ? 90000 : 30000), "Gym");
  expect(listed(cheap)[0]).toMatchObject({ amount: -30000, state: "active" });
  expect(listed(cheap)[0].payments).toHaveLength(12);
});

test("bills paid on the same day as another one are found, with what they cost in a year", () => {
  const days = ["2026-01-11", "2026-02-14", "2026-03-09", "2026-04-20", "2026-05-16", "2026-06-11", "2026-07-18", "2026-08-13", "2026-09-10", "2026-10-15", "2026-11-12", "2026-12-10"];
  const fee = inCategory("Heating", "Delivery fee", days.map((d) => [d, 15000]));
  const heat = inCategory("Heating", "Heat", days.filter((_, i) => i % 2).map((d, i) => [d, [90000, 60000, 4000, 3000, 20000, 80000][i]]));
  const [a, b] = listed([...fee, ...heat]).sort((x, y) => y.amount - x.amount);
  expect(a).toMatchObject({ payee: "Delivery fee", every: "month", state: "active" });
  expect(b).toMatchObject({ payee: "Heat", every: "2months", state: "active", perYear: -260820 });
});

test("an instalment counts when it repeats, until it is paid off", () => {
  const mono = put("connection", { provider: "monobank", label: "Mono", lastSyncedAt: null });
  const black = put("account", { title: "Black", type: "CARD", currency: 980, externalId: "black" }, { parentId: mono.id });
  const part = (day: string, amount: number, name: string) => tx(day, amount, name, { mcc: 4829, category: "Bike" }, black);
  const phone = [part("2026-12-05", 150000, "Платіж Phone")];
  const bike = [
    part("2026-08-03", 200000, "Платіж Bike - market"), part("2026-08-12", 200000, "Погашення наступного платежу Bike - market"),
    part("2026-10-03", 200000, "Щомісячний платіж Bike - market"), part("2026-11-03", 200000, "Щомісячний платіж Bike - market"), part("2026-12-03", 200000, "Щомісячний платіж Bike - market"),
  ];
  const all = [mono, black, ...phone, ...bike];
  expect(brief(all)).toEqual([["Bike - market", "month", "active", "2027-01-03"]]);
  expect(brief([...all, part("2026-12-15", 600000, "Повне погашення Bike - market")])).toEqual([]);
});

test("a payment that came back doesn’t count", () => {
  const films = inCategory("Subscriptions", "Films", [["2026-11-08", 30000], ["2026-12-08", 30000]]);
  const back = (amount: number, name: string) => tx("2026-12-18", -amount, name);
  expect(brief([...films, back(30000, "Payment return Films")])).toEqual([]);
  expect(brief([...films, back(30000, "Someone else")])).toHaveLength(1);
  expect(brief([...films, back(12000, "Payment return Films")])).toHaveLength(1);
  const long = monthly(7, 12, 3, 33000, "Netflix");
  expect(listed([...long, back(33000, "Netflix")])[0]).toMatchObject({ last: "2026-11-03", state: "stopped", next: null });
});

test("a new subscription shows up with its second payment", () => {
  const film = inCategory("Subscriptions", "Films", [["2026-11-08", 30000], ["2026-12-08", 30000]]);
  expect(brief(film)).toEqual([["Films", "month", "active", "2027-01-08"]]);
  expect(brief(film.slice(1))).toEqual([]);
  expect(brief(inCategory("Clothes", "Socks", [["2026-11-08", 30000], ["2026-12-08", 34000]]))).toEqual([]);
});
