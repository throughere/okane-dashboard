import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiError, Conflict, ReloadRequired, Unauthorized, type Api, type WireDoc, type WirePut } from "#lib/client/api.ts";
import { count } from "#lib/count.ts";
import { encode } from "#lib/client/codec.ts";
import { newVaultSecret, openVault } from "#lib/crypto/index.ts";
import { createCategory, put, type Put } from "#lib/client/commands/index.ts";
import { exec, table, tidy } from "../../../../scripts/okane.ts";
import { errorText, listed, Session } from "../../../../scripts/_cli.ts";

const config = mkdtempSync(join(tmpdir(), "okane-test-"));
const before = process.env.XDG_CONFIG_HOME;
process.env.XDG_CONFIG_HOME = config;
afterAll(() => {
  if (before === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = before;
  rmSync(config, { recursive: true, force: true });
});

const bank = put("connection", { provider: "monobank", label: "Monobank", lastSyncedAt: null });
const card = put("account", { title: "Black", type: "CARD", currency: 980, externalId: "black" }, { parentId: bank.id });
const spent = (description: string | null, amount: number, date: string) =>
  put("transaction", {
    externalId: `${description}${date}`, date: `${date}T10:00:00.000Z`, amount, currency: 980, description, category: null, mcc: null,
    status: "booked", commission: null, originalAmount: null, originalCurrency: null, edit: null,
  } as Put<"transaction">["body"], { parentId: card.id });
const shop = spent("Silpo", -12050, "2026-11-05");
const cafe = spent("Aroma Kava", -7000, "2026-11-06");
const food = createCategory({ docs: {}, rates: [] }, { name: "Food" }).puts[0];

let docs: Map<string, WireDoc>;
let session: Session;

const wire = (d: Put | WirePut, rev: number) =>
  ({ ...d, rev, body: "readable", data: "data" in d ? d.data : (d as Put).body, createdAt: shop.createdAt, updatedAt: shop.updatedAt }) as WireDoc;

const api = {
  docs: {
    list: async () => ({ mode: "standard", docs: [...docs.values()] }),
    write: async (b: { puts: WirePut[]; deletes: { id: string }[] }) => {
      for (const p of b.puts) docs.set(p.id, wire(p, (p.rev ?? 0) + 1));
      for (const d of b.deletes) docs.delete(d.id);
      return { revs: Object.fromEntries(b.puts.map((p) => [p.id, docs.get(p.id)!.rev])) };
    },
  },
  rates: { list: async () => ({ rates: [] }) },
} as unknown as Api;

const okane = (...argv: string[]) => exec(argv, async () => session);
const refused = (...argv: string[]) => okane(...argv).then(() => "", (e: Error) => e.message);
const first = async () => JSON.parse(await okane("tx", "show", shop.id, "--json"));

beforeEach(async () => {
  docs = new Map([bank, card, shop, cafe, food].map((d) => [d.id, wire(d as Put, 1)]));
  session = new Session({ api, base: "http://localhost:1", email: "a@okane.test", userId: "u" });
  await session.load();
});

describe("option names", () => {
  for (const name of ["--left-out", "--hidden"]) {
    test(`tx set ${name}`, async () => {
      await okane("tx", "set", shop.id, name, "yes");
      expect((await first()).hidden).toBe(true);
      await okane("tx", "set", shop.id, `${name}=no`);
      expect((await first()).hidden).toBe(false);
      await okane("tx", "set", name, shop.id);
      expect((await first()).hidden).toBe(true);
      expect(await refused("tx", "set", shop.id, name, "maybe")).toBe("--left-out can be yes or no");
    });
  }

  for (const name of ["--payee", "--description"]) {
    test(`tx set ${name}`, async () => {
      await okane("tx", "set", shop.id, name, "Corner shop");
      expect(await first()).toMatchObject({ payee: "Corner shop", bank: { payee: "Silpo" }, edit: { payee: "Corner shop" } });
    });
  }

  for (const [payee, leftOut, order] of [["--payee", "--left-out", "--priority"], ["--rename", "--hide", "--order"]]) {
    test(`rules add ${payee} ${leftOut} ${order}`, async () => {
      expect(await okane("rules", "add", leftOut, "--name", "Shop", "--when", "payee contains silpo", payee, "Corner shop", order, "5")).toBe("Rule added");
      expect(JSON.parse(await okane("rules", "--json")).rules).toMatchObject([
        { name: "Shop", priority: 5, on: true, when: "payee contains silpo", sets: "payee Corner shop, left out", transactions: 1 },
      ]);
    });
  }

  test("old names stay out of the help", async () => {
    expect(await okane("--help")).not.toMatch(/--(hidden|hide|rename|description|order)\b/);
  });

  test("a value is never taken for a command", async () => {
    expect(await okane("tx", "--search", "show")).toBe("Nothing found");
    expect(JSON.parse(await okane("--search", "silpo", "tx", "--json")).total).toBe(1);
    expect(tidy(["--min", "-5", "--search", "--json"])).toEqual(["--min=-5", "--search", "--json"]);
  });
});

describe("changes", () => {
  const json = async (...argv: string[]) => JSON.parse(await okane(...argv, "--json"));

  test("a rule changes only where asked", async () => {
    await okane("rules", "add", "--name", "Shop", "--when", "payee contains silpo", "--category", "Food");
    await okane("rules", "set", "shop", "--priority", "5");
    expect(await json("rules", "show", "Shop")).toMatchObject({ priority: 5, on: true, match: "all", conditions: ["payee contains silpo"], category: "Food", payee: null, leftOut: false });
    await okane("rules", "set", "Shop", "--name", "Cafes", "--when", "payee contains aroma", "--when", "amount lt -50", "--any", "--on", "no", "--payee", "Cafe", "--category", "");
    expect(await json("rules", "show", "Cafes")).toMatchObject({
      priority: 5, on: false, match: "any", conditions: ["payee contains aroma", "amount lt -50"], category: null, payee: "Cafe", transactions: 0,
    });
    await okane("rules", "enable", "Cafes");
    expect((await json("rules", "show", "Cafes")).transactions).toBe(2);
    expect(await refused("rules", "set", "Cafes", "--payee", "")).toBe("Choose what the rule does");
    expect(await refused("rules", "set", "Cafes")).toStartWith("Add what to change: --name");
    expect(await refused("rules", "set", "Nope", "--order", "1")).toStartWith("No rule “Nope”.");
    await okane("rules", "add", "--name", "cafes", "--when", "payee contains x", "--left-out");
    expect(await refused("rules", "delete", "Cafes", "--yes")).toStartWith("2 rules are called “Cafes”.");
  });

  test("several transactions at once", async () => {
    expect(await okane("tx", "set", shop.id, cafe.id, "--category", "food", "--dry")).toBe("Would change 2 transactions. Nothing saved.");
    expect((await json("tx", "set", shop.id, cafe.id, "--category", "food", "--status", "pending")).transactions).toMatchObject([{ category: "Food", status: "pending" }, { category: "Food" }]);
    await okane("tx", "revert", shop.id, cafe.id);
    expect(await first()).toMatchObject({ category: null, status: "booked" });
    expect(await refused("tx", "set", shop.id, "--status", "gone")).toBe("--status can be completed, pending, info-only");
  });

  test("only cash entries are deleted", async () => {
    await okane("accounts", "add-cash", "Wallet");
    const { id } = await json("tx", "add", "--account", "Wallet", "--amount", "-5", "--note", "tip");
    expect((await json("tx", "show", id)).note).toBe("tip");
    expect(await refused("tx", "delete", id)).toBe("Delete 1 transaction? Add --yes");
    expect(await refused("tx", "delete", id, shop.id, "--yes")).toBe("Only cash entries can be deleted");
    expect(await okane("tx", "delete", id, "--yes")).toBe("Deleted");
    expect(docs.has(id)).toBe(false);
  });

  test("categories and groups", async () => {
    await okane("groups", "add", "Home");
    await okane("groups", "set", "home", "--kind", "income");
    expect(await json("groups")).toMatchObject([{ group: "Home", kind: "income" }]);
    await okane("tx", "set", shop.id, "--category", "Food");
    await okane("categories", "set", "Food", "--icon", "🛒", "--color", "green", "--group", "Home");
    await okane("categories", "set", "Food", "--name", "Groceries");
    expect((await json("categories")).categories).toMatchObject([{ category: "Groceries", group: "Home", icon: "🛒", colour: "green", transactions: 1 }]);
    await okane("categories", "set", "Groceries", "--group", "", "--icon=");
    expect((await json("categories")).categories).toMatchObject([{ group: null, icon: null, colour: "green" }]);
    await okane("categories", "add", "Taxi", "--colour", "#4f9d69");
    expect(await refused("categories", "set", "Taxi", "--name", "groceries")).toStartWith("“groceries” already exists.");
    expect(await refused("categories", "set", "Taxi", "--colour", "blurple")).toStartWith("No colour “blurple”.");
    expect(await refused("categories", "set", "Taxi", "--icon", "ab")).toBe("--icon needs one emoji");
  });

  test("regular payments", async () => {
    const dates = [100, 70, 40, 10].map((back) => new Date(Date.now() - back * 864e5).toISOString().slice(0, 10));
    for (const [i, date] of dates.entries()) {
      const tx = spent("Netflix", -33000 - (i > 1 ? 6000 : 0), date);
      docs.set(tx.id, wire(tx as Put, 1));
    }
    await session.load();
    const { payments, ...sums } = await json("regular");
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ payee: "Netflix", every: "month", amount: -390, currency: "UAH", perMonth: -390, perYear: -4680 });
    expect(sums).toEqual({ currency: "UAH", perMonth: -390, perYear: -4680, missingRates: false });
    const shown = await json("regular", "show", "netflix");
    expect(shown).toMatchObject({ paid: -1440, priceChange: { date: dates[2], from: 330, to: 390, currency: "UAH" } });
    expect(shown.payments).toHaveLength(4);
    expect(await okane("regular", "show", payments[0].id)).toContain("Every month");
    await okane("subscriptions", "set", "Netflix", "--every", "year");
    expect(await json("regular", "show", "Netflix")).toMatchObject({ every: "year", perYear: -390 });
    expect(await refused("regular", "add", "netflix", "--every", "month")).toStartWith("“Netflix” is already there.");
    expect(await refused("regular", "delete", "Netflix")).toBe("Delete “Netflix”? Its transactions stay. Add --yes");
    await okane("regular", "delete", "Netflix", "--yes");
    expect((await json("regular", "--all")).payments).toEqual([]);
    expect(await json("regular", "ignored")).toMatchObject([{ payee: "Netflix", amount: null, currency: null }]);
    await okane("regular", "bring-back", "netflix");
    expect(await json("regular", "ignored")).toEqual([]);
    expect(await json("regular", "show", "Netflix")).toMatchObject({ every: "month", state: "active", payments: [{ payee: "Netflix" }, {}, {}, {}] });
    expect(await refused("regular", "add", "Nobody", "--every", "month")).toStartWith("No spending with the payee “Nobody”.");
    expect(await refused("regular", "add", "Silpo", "--every", "day")).toStartWith("--every can be week, ");
    expect(await okane("regular", "add", "silpo", "--every", "month", "--dry")).toBe("Would add 1 regular payment. Nothing saved.");
    await okane("regular", "add", "silpo", "--every", "month");
    expect(await json("regular", "show", "Silpo")).toMatchObject({ payee: "Silpo", every: "month", amount: -120.5 });
    expect(await refused("regular", "delete", "Silpo")).toBe("Delete “Silpo”? Its transactions stay. Add --yes");
    await okane("regular", "delete", "Silpo", "--yes");
    expect(await refused("regular", "show", "Silpo")).toStartWith("No regular payment “Silpo”.");
  });

  test("things", async () => {
    await okane("things", "add", "Laptop", "--price", "1200.50", "--currency", "USD", "--tx", shop.id);
    expect(await json("things", "show", "laptop")).toMatchObject({ price: 1200.5, currency: "USD", bought: "2026-11-05", transactions: [shop.id], sold: null });
    await okane("things", "set", "Laptop", "--used-today", "600", "--note", "work");
    await okane("things", "set", "Laptop", "--sold", "500", "--sold-on", "2026-12-01");
    expect(await json("things", "show", "Laptop")).toMatchObject({ price: 1200.5, usedToday: 600, note: "work", sold: 500, soldOn: "2026-12-01", transactions: [shop.id] });
    await okane("things", "set", "Laptop", "--sold", "", "--tx", "");
    expect(await json("things", "show", "Laptop")).toMatchObject({ sold: null, soldOn: null, transactions: [], bought: "2026-11-05" });
    expect(await refused("things", "set", "Laptop", "--sold-on", "2026-12-01")).toBe("Add --sold <price>");
    expect(await refused("things", "add", "Desk")).toBe("Enter a price");
    const [photo, text] = [join(config, "a.png"), join(config, "a.txt")];
    writeFileSync(photo, Buffer.from("89504e470d0a1a0a", "hex"));
    writeFileSync(text, "hello");
    await okane("things", "set", "Laptop", "--photo", photo);
    expect((await json("things", "show", "Laptop")).photo).toBe("file");
    await okane("things", "set", "Laptop", "--photo", "https://example.com/a.png");
    expect((await json("things", "show", "Laptop")).photo).toBe("https://example.com/a.png");
    expect(await refused("things", "set", "Laptop", "--photo", text)).toBe("The photo must be JPEG, PNG or WebP");
    expect(await okane("things", "delete", "Laptop", "--dry")).toBe("Would delete 1 thing. Nothing saved.");
    expect(await okane("things", "delete", "Laptop", "--yes")).toBe("Deleted");
  });

  test("dashboards", async () => {
    await okane("dashboards", "add", "Main");
    await okane("dashboards", "set", "Main", "--name", "Home", "--currency", "eur", "--from", "2026-11-01", "--to", "2026-11-30");
    expect(await json("dashboards")).toMatchObject([{ name: "Home", period: "2026-11-01 – 2026-11-30", currency: "EUR", widgets: 0 }]);
    for (const period of ["this-month", "last-month", "this-year", "last-year", "all", "12m", "2y", "2026-11"]) {
      await okane("dashboards", "set", "Home", "--period", period);
      expect((await json("dashboards"))[0].period).toBe(period);
    }
    expect(await refused("dashboards", "set", "Home", "--period", "soon")).toStartWith("--period can be this-month");
    expect(await refused("dashboards", "delete", "Home", "--yes")).toBe("You need at least one dashboard");
  });

  test("widgets", async () => {
    await okane("dashboards", "add", "Main");
    await okane("widgets", "add", "Shops", "--by", "payee", "--limit", "5", "--period", "2026-11", "--except", "account Black", "--except", "category uncategorised");
    expect((await json("widgets", "show", "Shops")).settings).toMatchObject({
      chart: "bars", show: "spending", by: "payee", limit: 5, period: "2026-11", sort: "biggest", currency: "dashboard", except: ["account Black", "or category uncategorised"],
    });
    await okane("widgets", "set", "Shops", "--except", "", "--sort", "smallest");
    expect(await json("widgets", "show", "Shops")).toMatchObject({
      on: ["Main"], currency: "UAH", rows: [{ name: "Aroma Kava", value: -70 }, { name: "Silpo", value: -120.5 }], settings: { except: [], limit: 5 },
    });
    await okane("widgets", "set", "Shops", "--chart", "stacked", "--by", "month", "--split", "payee", "--month-shift", "-5,-5", "--name", "By month");
    expect((await json("widgets", "show", "By month")).settings).toMatchObject({ chart: "stacked", by: "month", split: "payee", "month-shift": "-5,-5", period: "2026-11" });
    await okane("widgets", "add", "Second", "--chart", "number", "--show", "income", "--compare", "previous");
    await okane("widgets", "copy", "Second", "--on", "Main");
    await okane("widgets", "place", "Second (copy)", "--position", "1", "--width", "full");
    expect((await json("dashboards", "show", "Main")).widgets).toMatchObject([{ widget: "Second (copy)", width: "full" }, { widget: "By month" }, { widget: "Second", width: "quarter" }]);
    await okane("widgets", "remove", "By month");
    expect((await json("widgets"))).toMatchObject([{ name: "By month", on: [] }, { on: ["Main"] }, { on: ["Main"] }]);
    expect(await okane("widgets", "place", "By month", "--position", "2")).toBe("Added to Main");
    expect((await json("dashboards", "show", "Main")).widgets.map((w: { widget: string }) => w.widget)).toEqual(["Second (copy)", "By month", "Second"]);
    expect(await refused("widgets", "delete", "Second")).toBe("Delete the widget “Second” from Main? Add --yes");
    expect(await okane("widgets", "delete", "Second", "--yes")).toBe("Deleted");
  });

  test("widget filters joined with and, or", async () => {
    await okane("dashboards", "add", "Main");
    await okane("categories", "add", "Cafes");
    await okane("groups", "add", "Home");
    await okane("tx", "set", shop.id, "--category", "Food");
    await okane("widgets", "add", "W", "--by", "payee");
    const set = async (option: string, ...conds: string[]) => {
      await okane("widgets", "set", "W", "--only", "", "--except", "");
      await okane("widgets", "set", "W", ...conds.flatMap((c) => [option, c]));
      const { settings, rows } = await json("widgets", "show", "W");
      const [widget] = [...docs.values()].filter((d) => d.kind === "widget").map((d) => (d.data as { config: { filters: object } }).config.filters);
      const shown = settings[option.slice(2)] as string[];
      await okane("widgets", "set", "W", ...shown.flatMap((c) => [option, c]));
      expect([...docs.values()].filter((d) => d.kind === "widget").map((d) => (d.data as { config: { filters: object } }).config.filters)).toEqual([widget]);
      return { shown, names: rows.map((r: { name: string }) => r.name) };
    };
    expect(await set("--only", "category Cafes", "account Black")).toEqual({ shown: ["category Cafes", "account Black"], names: [] });
    expect((await set("--only", "category Cafes", "or account Black")).names).toEqual(["Silpo", "Aroma Kava"]);
    expect((await set("--only", "category Cafes", "account Black", "category Food")).names).toEqual(["Silpo"]);
    expect((await set("--only", "bank cash", "or category Cafes", "category Food", "account Black")).shown).toEqual(["bank Cash", "or category Cafes", "category Food", "account Black"]);
    expect((await set("--except", "category Food", "account Black")).names).toEqual([]);
    expect((await set("--except", "category Food", "and account Black")).names).toEqual(["Aroma Kava"]);
    expect((await set("--except", "account Black", "and category Cafes", "category Food", "or category uncategorised")).shown)
      .toEqual(["account Black", "and category Cafes", "category Food", "or category uncategorised"]);
  });

  test("a widget setting that doesn't fit is refused", async () => {
    await okane("dashboards", "add", "Main");
    const add = (...argv: string[]) => refused("widgets", "add", "X", ...argv);
    expect(await add("--show", "net", "--chart", "donut")).toStartWith("net can’t be shown as donut. Choose from bars,");
    expect(await add("--chart", "line", "--by", "payee")).toBe("--by payee doesn’t work with spending as line. Choose from month, year, day");
    expect(await add("--chart", "stacked", "--by", "payee")).toEndWith("Use --by month --split payee");
    expect(await add("--chart", "number", "--limit", "5")).toBe("--limit 5 doesn’t work with spending as number");
    expect(await add("--by", "month", "--sort", "a-z")).toBe("--sort a-z doesn’t work with spending as bars");
    expect(await add("--show", "balance", "--by", "account", "--only", "category Food")).toBe("A balance can only be narrowed by bank or account");
    expect(await add("--only", "shop Silpo")).toStartWith("--only needs category, group, bank or account");
    expect(await add("--shift", "5")).toStartWith("--shift needs days");
    expect(await json("widgets")).toEqual([]);
  });

  test("date format", async () => {
    await okane("settings", "set", "--date-format", "dd.mm.yyyy");
    expect(await json("settings")).toEqual({
      country: null, currency: "UAH", secondCurrency: null, dateFormat: "DD.MM.YYYY", numberFormat: "1,234.56", weekStart: "Monday",
    });
    expect(await refused("settings", "set", "--date-format", "YY")).toStartWith("--date-format can be YYYY.MM.DD");
    await okane("dashboards", "add", "Trips");
    await okane("dashboards", "set", "Trips", "--currency", "USD");
    await okane("dashboards", "add", "Home");
    await okane("settings", "set", "--currency", "eur", "--second-currency", "czk");
    expect(await json("settings")).toMatchObject({ currency: "EUR", secondCurrency: "CZK", dateFormat: "DD.MM.YYYY" });
    await okane("settings", "set", "--country", "czechia", "--number-format", "1'234.56", "--week-start", "sunday");
    expect(await json("settings")).toMatchObject({ country: "Czechia", currency: "EUR", numberFormat: "1’234.56", weekStart: "Sunday" });
    expect(await refused("settings", "set", "--country", "Atlantis")).toBe("No country “Atlantis”");
    expect(await refused("settings", "set", "--week-start", "Friday")).toStartWith("--week-start can be Monday");
    expect((await json("dashboards")).map((d: { currency: string }) => d.currency)).toEqual(["USD", "EUR"]);
    expect((await json("overview")).currency).toBe("EUR");
    expect(await refused("settings", "set", "--currency", "AMD")).toBe("No exchange rates for AMD");
  });

  test("the last import is undone", async () => {
    expect(await okane("connections", "undo", "Monobank", "--dry")).toStartWith("Would ");
    expect(await refused("connections", "undo", "Monobank")).toBe("Undo the last import of “Monobank”? It deletes 2 transactions. Add --yes");
    expect(await okane("connections", "undo", "Monobank", "--yes")).toBe("Import undone");
    expect(await okane("connections", "undo", "Monobank", "--yes")).toBe("Nothing to undo");
  });
});

describe("answers", () => {
  test("json keys", async () => {
    const { items, ...page } = JSON.parse(await okane("tx", "--json"));
    expect(page).toEqual({ total: 2, offset: 0, returned: 2 });
    expect(Object.keys(items[0])).toEqual(["id", "date", "account", "amount", "currency", "original", "payee", "category", "note", "status", "hidden"]);
    expect(Object.keys(JSON.parse(await okane("summary", "bank", "--json")).rows[0])).toEqual(["provider", "income", "spending", "net", "count"]);
    expect(Object.keys(JSON.parse(await okane("summary", "group", "--json")).rows[0])[0]).toBe("categoryGroup");
    expect(Object.keys(JSON.parse(await okane("accounts", "--json"))[0])).toEqual(["name", "currency", "balance", "transactions", "last", "connection", "bank", "id"]);
  });

  test("--dry says what would change and saves nothing", async () => {
    expect(await okane("tx", "set", shop.id, "--note", "x", "--dry")).toBe("Would change 1 transaction. Nothing saved.");
    expect(await okane("connections", "delete", "Monobank", "--dry")).toBe("Would delete 1 connection, 1 account and 2 transactions. Nothing saved.");
    expect((await first()).note).toBeNull();
    expect(docs.size).toBe(5);
  });

  test("deletes ask for --yes", async () => {
    expect(await refused("connections", "delete", "Monobank")).toBe("Delete “Monobank” with 1 account and 2 transactions? Add --yes");
    expect(await refused("accounts", "delete", "Black")).toBe("Delete “Black” with 2 transactions? Add --yes");
    expect(await okane("accounts", "delete", "Black", "--yes")).toBe("Account deleted");
    expect(await okane("accounts")).toBe("No accounts yet");
    expect(await okane("rules")).toBe("No rules yet\nUncategorised: 0 transactions");
  });

  test("a rename onto another category says it merges", async () => {
    await okane("categories", "add", "Shops");
    expect(await okane("categories", "rename", "Shops", "food", "--dry")).toStartWith("“food” already exists, so “Shops” would be merged into it. Would delete 1 category.");
  });

  test("a category in use can be deleted by moving what's in it", async () => {
    await okane("categories", "add", "Shops");
    await okane("tx", "set", shop.id, "--category", "Food");
    expect(await refused("categories", "delete", "Food", "--yes")).toBe("“Food” is in use. Add --move-to <category>");
    expect(await refused("categories", "delete", "Food", "--move-to", "food", "--yes")).toBe("Choose another category");
    expect(await refused("categories", "delete", "Food", "--move-to", "Shops")).toBe("Delete “Food”? Add --yes");
    expect(await okane("categories", "delete", "Food", "--move-to", "Shops", "--yes")).toBe("Merged into “Shops”");
    expect((await first()).category).toBe("Shops");
  });

  test("mistakes", async () => {
    expect(await refused("tx", "foo")).toStartWith("No command “tx foo”.");
    expect(await refused("categories", "add", "Eating", "out")).toBe('Too many words. Put a name with spaces in quotes: "Eating out"');
    expect(await refused("tx", "--bogus")).toStartWith("No option --bogus.");
    expect(await refused("tx", "--search")).toBe("--search needs a value");
    expect(await refused("tx", "--from", "2026-13-01")).toBe("--from needs a date like 2026-12-01");
    expect(await refused("tx", "--category", "Nope")).toStartWith("No category “Nope”.");
    expect(await refused("accounts", "--dry")).toBe("--dry is only for commands that change something");
    expect(await refused("rules", "add", "--name", "x", "--when", "payee")).toStartWith("“payee” isn’t a full condition.");
  });
});

describe("encryption", () => {
  const encrypted = async (vault: Session["vault"]) => {
    const s = new Session({ api: sealedApi, base: "http://localhost:1", email: "b@okane.test", userId: "u" });
    s.vault = vault;
    await s.load();
    return s;
  };
  let sealed: WireDoc[] = [];
  const sealedApi = { ...api, docs: { ...api.docs, list: async () => ({ mode: "encrypted", docs: sealed }) } } as unknown as Api;

  test("needs the right key", async () => {
    const [vault, other] = [await openVault(newVaultSecret()), await openVault(newVaultSecret())];
    const ctx = { userId: "u", mode: "encrypted" as const, vault };
    sealed = await Promise.all(([bank, card, shop, cafe] as Put[]).map(async (d) => ({ ...wire(d, 1), data: undefined, ...(await encode(d, ctx)), rev: 1, body: "sealed" as const })));
    const s = await encrypted(vault);
    expect(await exec(["tx", "--limit", "1"], async () => s)).toContain("Aroma Kava");
    expect(await encrypted(other).catch(errorText)).toBe("Your data couldn’t be opened with this sign-in. Sign in again.");
    expect(await encrypted(null).catch(errorText)).toBe("Your data is locked. Sign in again.");
  });

  test("a sudden switch to off is refused", async () => {
    session.pin = { pinned: true, full: true };
    expect(await session.load().catch(errorText)).toStartWith("Encryption was on and now it’s off.");
  });
});

test("errors in plain words", () => {
  expect([new ReloadRequired(), new Unauthorized(401, {}), new ApiError(500, {}), new Error("kdf: invalid params"), new Error("Wrong password")].map(errorText)).toEqual([
    "Okane was updated. Download okane.mjs again.",
    "Your sign-in has expired. Sign in again.",
    "Something went wrong. Try again.",
    "Couldn’t sign in. Try again.",
    "Wrong password",
  ]);
});

test("a change made on another device stops the save", async () => {
  const write = api.docs.write;
  api.docs.write = async () => { throw new Conflict(409, { conflicts: [shop.id] }); };
  expect(await refused("tx", "set", shop.id, "--note", "x")).toBe("Your data was changed on another device. Nothing more was saved. Try again.");
  api.docs.write = write;
});

describe("tables", () => {
  test("columns line up, amounts to the right, empty columns left out", () => {
    const rows = [
      { amount: -1234.5, currency: "UAH", payee: "Кава ☕", note: null },
      { amount: 5, currency: "JPY", payee: null, note: null },
      { amount: 20, currency: "EUR", payee: "一二\nthree", note: null },
    ];
    expect(table(rows, ["amount", "payee", "note"])).toBe(
      ["       Amount  Payee", "─────────────  ──────────", "−1,234.50 UAH  Кава ☕", "        5 JPY  No payee", "    20.00 EUR  一二 three"].join("\n"),
    );
  });

  test("a long name is cut before the table gets wider than the window", () => {
    const lines = table([{ payee: "x".repeat(300), amount: -1, currency: "UAH", id: shop.id }], ["amount", "payee", "id"], 80).split("\n");
    expect(Math.max(...lines.map((l) => l.length))).toBe(80);
    expect(lines[2]).toContain("x…");
    expect(lines[2]).toEndWith(shop.id);
  });

  test("numbers with nouns", () => {
    expect([count(1, "category"), count(2, "category"), count(1039, "transaction")]).toEqual(["1 category", "2 categories", "1,039 transactions"]);
    expect(listed(["a", "b", "c"])).toBe("a, b and c");
  });
});
