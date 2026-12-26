import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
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

  for (const [payee, leftOut, order] of [["--payee", "--left-out", "--order"], ["--rename", "--hide", "--priority"]]) {
    test(`rules add ${payee} ${leftOut} ${order}`, async () => {
      expect(await okane("rules", "add", leftOut, "--name", "Shop", "--when", "payee contains silpo", payee, "Corner shop", order, "5")).toBe("Rule added");
      expect(JSON.parse(await okane("rules", "--json")).rules).toMatchObject([
        { name: "Shop", priority: 5, on: true, when: "payee contains silpo", sets: "payee Corner shop, left out", transactions: 1 },
      ]);
    });
  }

  test("old names stay out of the help", async () => {
    expect(await okane("--help")).not.toMatch(/--(hidden|hide|rename|description|priority)\b/);
  });

  test("a value is never taken for a command", async () => {
    expect(await okane("tx", "--search", "show")).toBe("Nothing found");
    expect(JSON.parse(await okane("--search", "silpo", "tx", "--json")).total).toBe(1);
    expect(tidy(["--min", "-5", "--search", "--json"])).toEqual(["--min=-5", "--search", "--json"]);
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
