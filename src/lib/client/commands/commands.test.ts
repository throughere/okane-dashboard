import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { createDb } from "#lib/database/db.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import type { Docs, Store } from "#lib/engine/model.ts";
import { rules } from "#lib/engine/pages.ts";
import type { WireDoc } from "../api.ts";
import { decode, type Put } from "../codec.ts";
import * as c from "./index.ts";

const url = process.env.POSTGRES_DATABASE_URL;
const db = url ? createDb(url) : null;
let store: Store;
let l: Ledger;

async function realStore(): Promise<Store> {
  const owner = await db!.execute(sql`
    select d.user_id from doc d join "user" u on u.id = d.user_id
    where u.email not like '%@okane.test' group by d.user_id order by count(*) desc limit 1`);
  const userId = (owner.rows[0] as { user_id: string }).user_id;
  const r = await db!.execute(sql`
    select id::text, kind, parent_id::text, ref_id::text, ext, v, rev, data, created_at, updated_at
    from doc where user_id = ${userId} and kind not in ('raw', 'photo') and sealed is null`);
  const docs: Docs = {};
  for (const row of r.rows as Record<string, any>[]) {
    const w: WireDoc = {
      id: row.id, kind: row.kind, parentId: row.parent_id, refId: row.ref_id, ext: row.ext, v: row.v, rev: row.rev,
      body: "readable", data: row.data,
      createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
    };
    const d = await decode(w, { userId, mode: "standard", vault: null });
    ((docs[d.kind] ??= []) as Put[]).push(d);
  }
  const rates = await db!.execute(sql`select quote, day::text as day, rate::float8 as rate from fx_rate where base = 980 order by quote, day`);
  return { docs, rates: rates.rows as Store["rates"] };
}

function apply(s: Store, ch: c.Change): Store {
  const byId = new Map<string, Put>();
  for (const [kind, list] of Object.entries(s.docs)) for (const d of list ?? []) byId.set(d.id, { ...d, kind } as Put);
  for (const p of ch.puts) byId.set(p.id, p);
  const gone = new Set(ch.deletes);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of byId.values())
      if (!gone.has(d.id) && ((d.parentId && gone.has(d.parentId)) || (d.refId && gone.has(d.refId)))) {
        gone.add(d.id);
        grew = true;
      }
  }
  const docs: Docs = {};
  for (const d of byId.values()) if (!gone.has(d.id)) ((docs[d.kind] ??= []) as Put[]).push(d);
  return { ...s, docs };
}

const empty = (): Store => ({ docs: {}, rates: [] });
const kinds = (ch: c.Change) => ch.puts.map((p) => p.kind);
const tryMsg = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof c.CommandError ? e.message : `not a CommandError: ${String(e)}`;
  }
  return null;
};

describe.skipIf(!db)("commands on the real user's documents (read-only)", () => {
  beforeAll(async () => {
    store = await realStore();
    l = buildLedger(store);
  });
  afterAll(async () => {
    await db?.$client.end();
  });

  test("rename an account", () => {
    const a = l.accounts[0];
    const ch = c.renameAccount(l, { id: a.id, title: "  Renamed  " });
    expect(ch.deletes).toEqual([]);
    expect(kinds(ch)).toEqual(["account"]);
    const p = ch.puts[0] as Put<"account">;
    expect(p.id).toBe(a.id);
    expect(p.parentId).toBe(a.parentId);
    expect(p.ext).toBe(a.ext);
    expect(p.body.title).toBe("Renamed");
    expect(JSON.stringify({ ...p.body, title: null }) === JSON.stringify({ ...a.body, title: null })).toBe(true);
    expect("connection" in p).toBe(false);
    expect(tryMsg(() => c.renameAccount(l, { id: a.id, title: " " }))).toBe("Enter a name");
    expect(tryMsg(() => c.renameAccount(l, { id: crypto.randomUUID(), title: "x" }))).toBe("Account not found");
    expect(tryMsg(() => c.renameAccount(l, { id: "nope", title: "x" }))).toBe("Not found");
  });

  test("override that only changes the note stores only edit.note", () => {
    const t = l.txs.find((x) => x.doc.body.edit == null)!;
    const b = t.doc.body;
    const ch = c.saveOverride(l, {
      id: t.id, date: b.date, description: t.description ?? "", category: t.category ?? "",
      status: b.status, note: " a note ", excluded: t.excluded,
    });
    expect(kinds(ch)).toEqual(["transaction"]);
    const edit = (ch.puts[0] as Put<"transaction">).body.edit!;
    expect(Object.keys(edit)).toEqual(["note"]);
    expect(edit.note).toBe("a note");
    expect(JSON.stringify({ ...(ch.puts[0].body as object), edit: null }) === JSON.stringify({ ...b, edit: null })).toBe(true);
    const after = buildLedger(apply(store, ch)).txById.get(t.id)!;
    expect(after.edited).toBe(true);
    expect(after.amount === t.amount && after.category === t.category && after.excluded === t.excluded).toBe(true);
    const same = c.saveOverride(apply(store, ch), {
      id: t.id, date: b.date, description: t.description ?? "", category: t.category ?? "",
      status: b.status, note: "", excluded: t.excluded,
    });
    expect((same.puts[0] as Put<"transaction">).body.edit).toBeNull();
  });

  test("unchecking excluded on a rule-excluded row stores edit.excluded = false", () => {
    let src = store;
    let t = buildLedger(src).txs.find((x) => x.rule?.excluded === true && x.doc.body.edit == null);
    if (!t) {
      const target = l.txs.find((x) => x.rule == null && x.doc.body.edit == null && x.doc.body.description)!;
      const rule = c.createRule(l, {
        name: "test exclude", priority: "0", match: "all", setExcluded: true,
        conditions: [{ field: "description", op: "equals", value: target.doc.body.description }],
      });
      src = apply(store, rule);
      t = buildLedger(src).txById.get(target.id)!;
      expect(t.rule?.excluded).toBe(true);
    }
    const ls = buildLedger(src);
    const b = t.doc.body;
    const ch = c.saveOverride(ls, {
      id: t.id, date: b.date, description: t.description ?? "", category: t.category ?? "",
      status: b.status, note: "", excluded: false,
    });
    const edit = (ch.puts[0] as Put<"transaction">).body.edit!;
    expect(edit).toEqual({ excluded: false });
    expect(buildLedger(apply(src, ch)).txById.get(t.id)!.excluded).toBe(false);
  });

  test("override rules: explicit uncategorised, locked category, amount and status", () => {
    const t = l.txs.find((x) => x.doc.body.edit == null && x.category)!;
    const b = t.doc.body;
    const base = { id: t.id, date: b.date, description: t.description ?? "", category: t.category ?? "", status: b.status, note: "", excluded: t.excluded };
    const cleared = c.saveOverride(l, { ...base, category: "" });
    expect((cleared.puts[0] as Put<"transaction">).body.edit).toEqual({ category: "" });
    const s2 = apply(store, cleared);
    expect(buildLedger(s2).txById.get(t.id)!.category).toBeNull();
    const kept = c.saveOverride(s2, { ...base, category: "", note: "n" });
    expect((kept.puts[0] as Put<"transaction">).body.edit).toEqual({ category: "", note: "n" });
    const moved = c.saveOverride(l, { ...base, amount: "-1,5", status: "pending", date: new Date(Date.parse(b.date) + 3600_000).toISOString() });
    const e = (moved.puts[0] as Put<"transaction">).body.edit!;
    expect(Object.keys(e).sort()).toEqual(["amount", "date", "status"].filter((k) => k !== "status" || b.status !== "pending").sort());
    expect(e.amount).toBe(-150);
    expect(tryMsg(() => c.saveOverride(l, { ...base, status: "weird" }))).toBe("Unknown status");
    expect(tryMsg(() => c.saveOverride(l, { ...base, amount: "abc" }))).toBe("Enter an amount");
    expect(tryMsg(() => c.saveOverride(l, { ...base, date: "never" }))).toBe("Enter a date");
    expect(tryMsg(() => c.saveOverride(l, { ...base, id: crypto.randomUUID() }))).toBe("Transaction not found");
    const reset = c.clearOverride(s2, { id: t.id });
    expect((reset.puts[0] as Put<"transaction">).body.edit).toBeNull();
  });

  test("rename a category rewrites rules, transactions and widgets", () => {
    const used = l.rules.find((r) => r.body.setCategory && l.categoryByName.has(r.body.setCategory))!;
    const from = used.body.setCategory!;
    const to = `${from} renamed`;
    const ch = c.renameCategory(l, { from, to: `  ${to} ` });
    expect(ch.merged).toBe(false);
    expect(ch.message).toBe("Renamed");
    expect(ch.deletes).toEqual([]);
    const rules = ch.puts.filter((p) => p.kind === "rule") as Put<"rule">[];
    expect(rules.some((r) => r.id === used.id && r.body.setCategory === to)).toBe(true);
    for (const r of rules) {
      const text = JSON.stringify(r.body);
      expect(r.body.setCategory === from).toBe(false);
      expect((r.body.conditions ?? []).some((x) => x.field === "category" && x.op === "equals" && x.value.toLowerCase() === from.toLowerCase())).toBe(false);
      expect(text.length > 0).toBe(true);
    }
    const unchangedRules = l.rules.filter((r) => !rules.some((x) => x.id === r.id));
    expect(unchangedRules.every((r) => r.body.setCategory !== from)).toBe(true);
    const cats = ch.puts.filter((p) => p.kind === "category") as Put<"category">[];
    expect(cats.map((x) => x.body.name)).toEqual([to]);
    const txs = ch.puts.filter((p) => p.kind === "transaction") as Put<"transaction">[];
    expect(txs.every((t) => t.body.category !== from && t.body.edit?.category !== from)).toBe(true);
    expect(txs.length).toBe(l.txs.filter((t) => t.doc.body.category === from || t.doc.body.edit?.category === from).length);
    const after = buildLedger(apply(store, ch));
    expect(after.txs.filter((t) => t.category === from).length).toBe(0);
    expect(after.txs.filter((t) => t.category === to).length).toBe(l.txs.filter((t) => t.category === from).length);
  });

  test("rename a category into an existing one merges", () => {
    const [a, b] = l.categories;
    const ch = c.renameCategory(l, { from: a.body.name, to: b.body.name });
    expect(ch.merged).toBe(true);
    expect(ch.message).toBe(`Merged into “${b.body.name}”`);
    expect(ch.deletes).toEqual([a.id]);
    expect(ch.puts.some((p) => p.kind === "category")).toBe(false);
    const other = c.renameCategory(l, { from: a.body.name, to: b.body.name.toUpperCase() });
    expect(other.message).toBe(`Merged into “${b.body.name}”`);
    expect(other.deletes).toEqual([a.id]);
  });

  test("saving a category changes its name, group and look together", () => {
    const cat = l.categories.find((x) => l.txs.some((t) => t.category === x.body.name))!;
    const g = l.groups.find((x) => x.id !== cat.body.groupId)!;
    const name = `${cat.body.name} new`;
    const s2 = buildLedger(apply(store, c.updateCategory(l, { id: cat.id, name, groupId: g.id, color: "violet", icon: "🍕" })));
    expect(s2.categories.find((x) => x.id === cat.id)!.body).toMatchObject({ name, groupId: g.id, color: "violet", icon: "🍕", sort: cat.body.sort });
    expect(s2.txs.filter((t) => t.category === name).length).toBe(l.txs.filter((t) => t.category === cat.body.name).length);
    const into = l.categories.find((x) => x.id !== cat.id)!;
    const merged = c.updateCategory(l, { id: cat.id, name: into.body.name.toLowerCase(), groupId: "", color: "violet" });
    expect(merged.deletes).toEqual([cat.id]);
    expect(merged.puts.some((p) => p.kind === "category")).toBe(false);
  });

  test("a category can change the case of its own letters", () => {
    const a = l.categories[0];
    const ch = c.renameCategory(l, { from: a.body.name, to: a.body.name.toUpperCase() });
    expect(ch.merged).toBe(false);
    expect((ch.puts.find((p) => p.kind === "category") as Put<"category">).body.name).toBe(a.body.name.toUpperCase());
  });

  test("delete a group makes its categories ungrouped", () => {
    const g = l.groups.find((x) => l.categories.some((cat) => cat.body.groupId === x.id))!;
    const ch = c.deleteGroup(l, { id: g.id });
    expect(ch.deletes).toEqual([g.id]);
    const members = l.categories.filter((cat) => cat.body.groupId === g.id);
    expect(ch.puts.length).toBe(members.length);
    expect(ch.puts.every((p) => p.kind === "category" && (p as Put<"category">).body.groupId === null)).toBe(true);
    const after = buildLedger(apply(store, ch));
    expect(members.every((m) => after.categories.find((x) => x.id === m.id)!.group === null)).toBe(true);
  });

  test("groups and categories validate names and uniqueness", () => {
    const g = l.groups[0];
    expect(tryMsg(() => c.createGroup(l, { name: g.body.name, kind: "expense" }))).toBe(`“${g.body.name}” already exists`);
    expect(tryMsg(() => c.createGroup(l, { name: g.body.name.toUpperCase(), kind: "expense" }))).toBe(`“${g.body.name}” already exists`);
    expect(c.updateGroup(l, { id: g.id, name: g.body.name.toUpperCase() }).puts.length).toBeGreaterThan(0);
    expect(tryMsg(() => c.createGroup(l, { name: "  " }))).toBe("Enter a name");
    const ng = c.createGroup(l, { name: " New   group ", kind: "income" });
    expect(ng.puts[0].body).toEqual({ name: "New group", kind: "income", sort: l.groups.length });
    const cat = l.categories[0];
    expect(tryMsg(() => c.createCategory(l, { name: cat.body.name }))).toBe(`“${cat.body.name}” already exists`);
    expect(tryMsg(() => c.createCategory(l, { name: ` ${cat.body.name.toUpperCase()} ` }))).toBe(`“${cat.body.name}” already exists`);
    expect(tryMsg(() => c.createCategory(l, { name: "x", groupId: crypto.randomUUID() }))).toBe("Group not found");
    const used = l.categories.find((x) => l.txs.some((t) => t.category === x.body.name))!;
    expect(tryMsg(() => c.deleteCategory(l, { id: used.id }))).toBe(`“${used.body.name}” is in use`);
    const renamed = c.updateGroup(l, { id: g.id, name: `${g.body.name}!` });
    expect(renamed.puts[0].kind).toBe("group");
    const look = c.updateCategory(l, { id: cat.id, name: cat.body.name, color: "nope", icon: "🍕🍔" });
    expect((look.puts[0] as Put<"category">).body.color).toBeNull();
    expect((look.puts[0] as Put<"category">).body.icon).toBe("🍕");
  });

  test("two categories with one name are offered once, and one of them can go", () => {
    const [pets, again, food] = ["Pets", "Pets", "Food"].map((name, sort) => c.put("category", { name, groupId: null, color: null, icon: null, sort }));
    const rule = c.createRule(empty(), { name: "", conditions: [{ field: "description", op: "contains", value: "vet" }], setCategory: "Pets" });
    const two = buildLedger(apply(empty(), c.merge(c.change([pets, again, food]), rule)));
    expect(rules(two).categories.map((x) => x.name)).toEqual(["Pets", "Food"]);
    const one = c.deleteCategory(two, { id: again.id });
    expect(one.deletes).toEqual([again.id]);
    expect(tryMsg(() => c.deleteCategory(buildLedger(apply(empty(), c.merge(c.change([pets, food]), rule))), { id: pets.id }))).toBe("“Pets” is in use");
  });

  test("dashboard seeding and cash provisioning only when missing", () => {
    expect(c.ensureDefaultDashboard(l).puts).toEqual([]);
    const seeded = c.ensureDefaultDashboard(empty());
    expect(kinds(seeded).filter((k) => k === "dashboard").length).toBe(1);
    expect(kinds(seeded).filter((k) => k === "widget").length).toBe(9);
    expect(kinds(seeded).filter((k) => k === "placement").length).toBe(9);
    const sl = buildLedger(apply(empty(), seeded));
    expect(sl.placements.every((p) => sl.widgetById.has(p.refId!) && p.parentId === seeded.id)).toBe(true);
    expect(c.ensureDefaultDashboard(sl).puts).toEqual([]);

    expect(c.ensureCashConnection(l).puts).toEqual([]);
    const cash = c.ensureCashConnection(empty());
    expect(kinds(cash)).toEqual(["connection", "account"]);
    const [conn, acct] = cash.puts as [Put<"connection">, Put<"account">];
    expect(conn.body.provider).toBe("manual");
    expect(conn.body.label).toBe("Cash");
    expect(acct.parentId).toBe(conn.id);
    expect(acct.body).toMatchObject({ title: "Cash", type: "CASH", currency: 980 });
    expect(acct.ext).toBe(acct.body.externalId);
    expect(acct.body.externalId).toMatch(/^cash-[0-9a-f]{8}$/);
    const cl = buildLedger(apply(empty(), cash));
    const tx = c.createManualTransaction(cl, { accountId: acct.id, date: "2026-03-01T10:00:00Z", amount: "-12.50", description: "Coffee", category: "" });
    const t = tx.puts[0] as Put<"transaction">;
    expect(t.body).toMatchObject({ amount: -1250, currency: 980, description: "Coffee", category: null, status: "booked", edit: null });
    expect(t.ext).toBe(t.body.externalId);
    expect(tryMsg(() => c.createManualTransaction(cl, { accountId: "", date: "", amount: "1" }))).toBe("Choose an account");
    expect(tryMsg(() => c.createManualTransaction(cl, { accountId: acct.id, date: "x", amount: "" }))).toBe("Enter an amount");
    const bank = l.accounts.find((a) => a.provider !== "manual")!;
    expect(tryMsg(() => c.createManualTransaction(l, { accountId: bank.id, date: "2026-01-01", amount: "1" }))).toBe("Choose one of your cash accounts");
    expect(tryMsg(() => c.deleteConnection(cl, { id: conn.id }))).toBe("Cash can’t be deleted");
    expect(tryMsg(() => c.createConnection(cl, { provider: "acme" }))).toBe("Unknown bank");
    expect(tryMsg(() => c.createConnection(cl, { provider: "" }))).toBe("Choose a bank");
  });

  test("an account needs a name of its own within its connection", () => {
    const first = apply(empty(), c.ensureCashConnection(empty()));
    const cash = first.docs.connection![0].id, [wallet] = first.docs.account!;
    const add = (s: Store, title: string) => c.createCashAccount(s, { connectionId: cash, title, currency: "840" });
    for (const title of ["", "   "]) expect(tryMsg(() => add(first, title))).toBe("Enter a name");
    expect(tryMsg(() => add(first, " cash "))).toBe("“Cash” already exists");
    const both = apply(first, add(first, "Safe"));
    expect(tryMsg(() => c.renameAccount(both, { id: wallet.id, title: "SAFE" }))).toBe("“Safe” already exists");
    expect((c.renameAccount(both, { id: wallet.id, title: "CASH" }).puts[0] as Put<"account">).body.title).toBe("CASH");

    const bank = c.createConnection(both, { provider: "monobank" });
    const elsewhere = c.put("account", { title: "Card", type: "CARD", currency: 980, externalId: "a" }, { parentId: bank.id! });
    const s = apply(apply(both, bank), { puts: [elsewhere], deletes: [] });
    expect((c.renameAccount(s, { id: elsewhere.id, title: "Safe" }).puts[0] as Put<"account">).body.title).toBe("Safe");
  });

  test("a second connection of the same bank gets a number when no name is typed", () => {
    const labels = (s: Store) => buildLedger(s).connections.map((x) => x.body.label);
    let s = empty();
    for (const label of ["", " ", "", "Joint"]) s = apply(s, c.createConnection(s, { provider: "monobank", label }));
    s = apply(s, c.createConnection(s, { provider: "otp" }));
    expect(labels(s).sort()).toEqual(["Joint", "Monobank", "Monobank 2", "Monobank 3", "OTP bank"]);
    expect(c.newConnectionName(s, "otp")).toBe("OTP bank 2");
    expect(tryMsg(() => c.createConnection(s, { provider: "otp", label: "joint" }))).toBe("“Joint” already exists");
    const { id } = buildLedger(s).connections.find((x) => x.body.label === "Joint")!;
    expect(tryMsg(() => c.renameConnection(s, { id, label: "Monobank" }))).toBe("“Monobank” already exists");
    expect(c.renameConnection(s, { id, label: "JOINT" }).puts).toHaveLength(1);
  });

  test("someone who already has cash keeps its name and gets no second one", () => {
    const old = apply(empty(), c.ensureCashConnection(empty()));
    old.docs.account![0].body.title = "Готівка";
    expect(c.ensureCashConnection(old).puts).toEqual([]);
  });

  test("a category made in a list is saved together with what uses it", () => {
    const [t] = l.txs, set = c.setCategory(l, { id: t.id, category: "Brand new" });
    const both = c.withCategory(l, "Brand new", set);
    expect(both.puts.map((p) => p.kind).sort()).toEqual(["category", "transaction"]);
    expect(both.puts.find((p) => p.kind === "category")!.body).toMatchObject({ name: "Brand new", groupId: null });
    expect(c.withCategory(l, "", set)).toBe(set);
    expect(c.withCategory(l, l.categories[0].body.name.toUpperCase(), set)).toBe(set);
  });

  test("a new category keeps its id until it is saved", () => {
    const made = (s: Store) => c.withCategory(s, "Pets", c.none()).puts[0] as Put<"category"> | undefined;
    const first = made(store)!;
    expect(made(store)!.id).toBe(first.id);
    const saved = apply(store, c.withCategory(store, "Pets", c.none()));
    expect(made(saved)).toBeUndefined();
    const renamed = apply(saved, { puts: [{ ...first, body: { ...first.body, name: "Animals" } }], deletes: [] });
    expect(made(renamed)!.id).not.toBe(first.id);
  });

  test("adding again with the same id changes what was added", () => {
    const start = apply(empty(), c.ensureCashConnection(empty())), connectionId = start.docs.connection![0].id;
    const id = c.newId(), photo = c.newId();
    const image = (byte: number) => ({ bytes: new Uint8Array([byte]), type: "image/png", id: photo });
    const conditions = [{ field: "description", op: "contains", value: "Bolt" }];
    const adds: Record<string, (s: Store, name: string) => c.Change> = {
      asset: (s, name) => c.createAsset({ store: s, ledger: buildLedger(s) }, { ...c.assetFields({ name, price: "5" }), id }, image(name.length)),
      rule: (s, name) => c.createRule(s, { id, name, conditions, setExcluded: true }),
      group: (s, name) => c.createGroup(s, { id, name }),
      category: (s, name) => c.createCategory(s, { id, name }),
      account: (s, title) => c.createCashAccount(s, { id, connectionId, title }),
      connection: (s, label) => c.createConnection(s, { id, provider: "monobank", label }),
    };
    for (const [kind, add] of Object.entries(adds)) {
      const count = (s: Store) => [kind, "photo"].map((k) => s.docs[k as "asset"]?.length ?? 0);
      const once = apply(start, add(start, "One"));
      for (const name of ["One", "Another"]) {
        const again = apply(once, add(once, name));
        expect([kind, count(again)]).toEqual([kind, count(once)]);
        expect(JSON.stringify(again.docs[kind as "asset"]!.find((d) => d.id === id)!.body)).toContain(name);
      }
      expect(add(once, "One").id).toBe(id);
    }
    const unnamed = apply(start, adds.connection(start, ""));
    expect((adds.connection(unnamed, "").puts[0] as Put<"connection">).body.label).toBe("Monobank");
  });

  test("rules: validation, counts and preview", () => {
    expect(tryMsg(() => c.createRule(l, { name: "", conditions: [] }))).toBe("Fill in a condition");
    expect(tryMsg(() => c.createRule(l, { name: "r", conditions: [{ field: "description", op: "contains", value: " " }] }))).toBe("Fill in a condition");
    expect(tryMsg(() => c.createRule(l, { name: "r", conditions: [{ field: "description", op: "contains", value: "x" }] }))).toBe("Choose what the rule does");
    expect(tryMsg(() => c.createRule(l, { name: "r", setExcluded: "on", conditions: [{ field: "description", op: "regex", value: "(a+)+" }] }))).toBe("This pattern is too complex");
    expect(tryMsg(() => c.createRule(l, { name: "r", setExcluded: "on", conditions: [{ field: "amount", op: "gt", value: "abc" }] }))).toBe("Enter a number");
    const applied = c.applyRules(l);
    expect(applied.message).toBe(`Rules match ${l.txs.filter((t) => t.rule).length.toLocaleString("en-GB")} of ${l.txs.length.toLocaleString("en-GB")} transactions`);
    const r = l.rules.find((x) => x.body.enabled)!;
    const off = c.toggleRule(l, { id: r.id, enabled: false });
    expect((off.puts[0] as Put<"rule">).body.enabled).toBe(false);
    const input = { name: "r", setExcluded: "on", conditions: [{ field: "description", op: "contains", value: "x" }] };
    expect((c.createRule(l, input).puts[0] as Put<"rule">).body.enabled).toBe(true);
    expect((c.createRule(l, { ...input, enabled: false }).puts[0] as Put<"rule">).body.enabled).toBe(false);
    expect((c.updateRule(l, { ...input, id: r.id }).puts[0] as Put<"rule">).body.enabled).toBe(true);
    expect((c.updateRule(l, { ...input, id: r.id, enabled: false }).puts[0] as Put<"rule">).body.enabled).toBe(false);
    const p = c.previewRule(l, { conditions: [{ field: "amount", op: "lt", value: "0" }] });
    expect(p.previewCount).toBe(l.txs.filter((t) => t.doc.body.amount < 0).length);
    expect(p.preview.length).toBeLessThanOrEqual(8);
    expect(p.preview.map((x) => x.day)).toEqual(p.preview.map((x) => x.day).sort().reverse());
  });

  test("rules: one without a name shows what it does", () => {
    const conditions = [{ field: "description", op: "contains", value: "zoo" }];
    const named = (input: object) => rules(apply(store, c.createRule(l, { name: " ", conditions, ...input }))).rules.find((r) => !r.typedName)!.name;
    expect(named({ setCategory: "Pets", setDescription: "Zoo" })).toBe("Pets");
    expect(named({ setDescription: "Zoo", setExcluded: true })).toBe("Zoo");
    expect(named({ setExcluded: true })).toBe("Left out");
  });

  test("rules: each one sees what the earlier ones changed", () => {
    const t = l.txs.find((x) => !x.rule && !x.doc.body.edit && x.description)!;
    const when = (value: string) => [{ field: "description", op: "equals", value }];
    const renamed = apply(store, c.createRule(l, { name: "Rename", priority: 1, conditions: when(t.description!), setDescription: "Shop two" }));
    const draft = { name: "Sort", priority: 2, conditions: when("shop two"), setCategory: "Pets" };
    const found = c.ruleTransactions(renamed, draft).rows;
    expect(found.map((r) => r.tx.id)).toContain(t.id);
    expect(found[0].payee).toBe("Shop two");
    const both = buildLedger(apply(renamed, c.createRule(renamed, draft)));
    expect(both.txById.get(t.id)).toMatchObject({ description: "Shop two", category: "Pets" });
    expect(both.txById.get(t.id)!.rule!.ruleIds).toHaveLength(2);
    const early = buildLedger(apply(renamed, c.createRule(renamed, { ...draft, priority: 0 })));
    expect(early.txById.get(t.id)!.category).toBe(t.category);
  });

  test("rules: the popup counts what the list counts", () => {
    const on = rules(l).rules.filter((r) => r.enabled);
    const does = (r: (typeof on)[number]) => ({ setCategory: r.set_category, setDescription: r.set_description, setExcluded: r.set_excluded });
    for (const r of on) expect(c.ruleTransactions(l, { ...r, ...does(r) }).rows.length).toBe(r.matched);
    const first = on.find((r) => r.matched)!;
    const copy = { conditions: first.conditions, match: first.match, ...does(first) };
    expect(c.ruleTransactions(l, { ...copy, priority: first.priority }).rows).toEqual([]);
    const ahead = c.ruleTransactions(l, { ...copy, priority: 0 });
    expect(ahead.rows.length + ahead.others).toBe(c.previewRule(l, { conditions: copy.conditions, match: copy.match, priority: 0 }).previewCount);
    expect(ahead.rows.length).toBeGreaterThanOrEqual(first.matched);
  });

  test("assets: create with purchases and photo, sell, unsell", () => {
    const t = l.txs.find((x) => x.amount < 0)!;
    const input = c.assetFields({ name: " Bike ", price: "1 000,50", currency: "980", transactionIds: [t.id, "junk"], note: "" });
    expect(input.price).toBe(100050);
    const ch = c.createAsset(l, input, { bytes: new Uint8Array([1, 2, 3]), type: "image/png" });
    const a = ch.puts.find((p) => p.kind === "asset") as Put<"asset">;
    const ph = ch.puts.find((p) => p.kind === "photo") as Put<"photo">;
    expect(a.body.purchases).toEqual([t.id]);
    expect(a.body.boughtOn).toBe(t.day);
    expect(a.body.photoType).toBe("image/png");
    expect(ph.parentId).toBe(a.id);
    const s2 = apply(store, ch);
    const sell = (soldPrice?: string, soldOn?: string) =>
      c.updateAsset(s2, { ...c.assetFields({ name: "Bike", price: "1000", soldPrice, soldOn }), id: a.id }).puts[0] as Put<"asset">;
    expect(sell("500", "2026-06-02").body).toMatchObject({ soldPrice: 50000, soldOn: "2026-06-02" });
    expect(sell("500").body.soldOn).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(sell("", "2026-06-02").body).toMatchObject({ soldPrice: null, soldOn: null });
    const s3 = apply(s2, { puts: [sell("500", "2026-06-02")], deletes: [] });
    expect((c.updateAsset(s3, { ...input, id: a.id }).puts[0] as Put<"asset">).body.soldPrice).toBe(50000);
    expect(tryMsg(() => sell("-1"))).toBe("A price can’t be negative");
    const cleared = c.updateAsset(s2, { ...input, id: a.id }, { url: null });
    expect(cleared.deletes).toEqual([ph.id]);
    expect(tryMsg(() => c.assetFields({ name: "x", price: "" }))).toBe("Enter a price");
    expect(tryMsg(() => c.assetFields({ name: "", price: "5" }))).toBe("Enter a name");
    expect(tryMsg(() => c.assetFields({ name: "x", price: "5", usedPrice: "cheap" }))).toBe("Enter a price");
    expect(c.deleteAsset(s2, { id: a.id }).deletes).toEqual([a.id]);
    expect(c.deleteAsset(l, { id: a.id })).toEqual(c.none("Deleted"));
  });
});

describe("dashboards", () => {
  const store = (() => {
    const first = apply(empty(), c.ensureDefaultDashboard(empty()));
    return apply(first, c.createDashboard(first, { name: "Second" }));
  })();
  const l = buildLedger(store);

  test("placement uniqueness, moves and reorder", () => {
    const p = l.placements.find((x) => l.widgetById.has(x.refId!) && l.dashboards.some((d) => d.id === x.parentId))!;
    const name = (id: string | null) => l.dashboards.find((d) => d.id === id)!.body.name;
    expect(tryMsg(() => c.placeWidget(l, { widgetId: p.refId, dashboardId: p.parentId }))).toBe(`Already on ${name(p.parentId)}`);
    const other = l.dashboards.find((d) => d.id !== p.parentId && !l.placements.some((x) => x.parentId === d.id && x.refId === p.refId));
    if (other) {
      const ch = c.placeWidget(l, { widgetId: p.refId, dashboardId: other.id, w: "4" });
      const np = ch.puts[0] as Put<"placement">;
      expect(np.parentId).toBe(other.id);
      expect(np.refId).toBe(p.refId);
      expect(np.ext).toBe(p.refId);
      expect(np.body.w).toBe(4);
      expect(tryMsg(() => c.placeWidget(apply(store, ch), { widgetId: p.refId, dashboardId: other.id }))).toBe(`Already on ${other.body.name}`);
      const mv = c.movePlacement(l, { id: p.id, dashboardId: other.id });
      expect(mv.puts[0].parentId).toBe(other.id);
    }
    const board = l.dashboards.find((d) => l.placements.filter((x) => x.parentId === d.id).length > 2)!;
    const ids = l.placements.filter((x) => x.parentId === board.id).sort((a, b) => a.body.sort - b.body.sort).map((x) => x.id).reverse();
    const ro = c.reorderPlacements(l, { dashboardId: board.id, ids: ids.join(",") });
    const after = buildLedger(apply(store, ro));
    const order = after.placements.filter((x) => x.parentId === board.id).sort((a, b) => a.body.sort - b.body.sort).map((x) => x.id);
    expect(order).toEqual(ids);
    const dup = c.duplicateOnBoard(l, { widgetId: p.refId, dashboardId: p.parentId, id: p.id, w: "6" });
    expect(kinds(dup).filter((k) => k === "widget").length).toBe(1);
    const d2 = buildLedger(apply(store, dup));
    const list = d2.placements.filter((x) => x.parentId === p.parentId).sort((a, b) => a.body.sort - b.body.sort).map((x) => x.refId);
    expect(list[list.indexOf(p.refId) + 1]).toBe(dup.id!);
    expect(tryMsg(() => c.deleteDashboard({ docs: { dashboard: [l.dashboards[0]] }, rates: [] }, { id: l.dashboards[0].id }))).toBe("You need at least one dashboard");
  });

  test("a new dashboard takes the currency of the first one", () => {
    const first = l.dashboards.find((d) => d.body.name === "Main")!;
    const czk = buildLedger(apply(store, c.setDashboardCurrency(l, { id: first.id, currency: "203" })));
    expect((c.createDashboard(czk, { name: "Third" }).puts[0] as Put<"dashboard">).body.currency).toBe(203);
    expect(tryMsg(() => c.createDashboard(czk, { name: "  " }))).toBe("Enter a name");
    const id = crypto.randomUUID();
    const once = apply(store, c.createDashboard(l, { id, name: "Third" }));
    expect(c.createDashboard(once, { id, name: "Third" })).toMatchObject({ puts: [], id });
    expect(c.createDashboard(once, { id, name: "Fourth" }).puts.map((p) => [p.id, (p as Put<"dashboard">).body.name])).toEqual([[id, "Fourth"]]);
  });

  test("an added widget gets the usual width of its chart", () => {
    const second = l.dashboards.find((d) => d.body.name === "Second")!;
    const added = (name: string) => {
      const widgetId = l.widgets.find((w) => w.body.name === name)!.id;
      const ch = c.placeWidget(l, { widgetId, dashboardId: second.id });
      expect(ch.message).toBe("Added to Second");
      return (ch.puts[0] as Put<"placement">).body.w;
    };
    expect(["Net", "Income vs spending", "Net by bank"].map(added)).toEqual([3, 12, 6]);
  });

  test("widgets: save report creates and places, edits keep placement", () => {
    const board = l.dashboards.find((d) => l.placements.some((p) => p.parentId === d.id))!;
    const created = c.saveReport(l, { id: "new", name: "Report", dashboardId: board.id, config: JSON.stringify({ chart: "donut" }), w: "" });
    expect(kinds(created).sort()).toEqual(["placement", "widget"]);
    expect((created.puts.find((p) => p.kind === "placement") as Put<"placement">).body.w).toBe(6);
    expect(tryMsg(() => c.saveReport(l, { id: "new", name: "", dashboardId: board.id, config: "{}" }))).toBe("Enter a name");
    expect(tryMsg(() => c.saveReport(l, { id: "new", name: "x", dashboardId: board.id, config: "{" }))).toBe("The widget couldn’t be read");
    const as = crypto.randomUUID();
    const input = { id: "new", as, name: "Once", dashboardId: board.id, config: { chart: "donut" }, w: "6" };
    const once = c.saveReport(l, input);
    const twice = c.saveReport(apply(store, once), { ...input, name: "Twice", w: "12" });
    expect([once.id, twice.id, ...twice.puts.map((p) => p.id)]).toEqual([as, as, ...once.puts.map((p) => p.id)]);
    expect(buildLedger(apply(apply(store, once), twice)).widgets.length).toBe(l.widgets.length + 1);
    const placed = l.placements.find((p) => p.parentId === board.id && l.widgetById.has(p.refId!))!;
    const w = placed.body.w === 12 ? 6 : 12;
    const edited = c.saveReport(l, { id: placed.refId!, name: "Edited", dashboardId: board.id, config: {}, w: String(w) });
    expect(kinds(edited).sort()).toEqual(["placement", "widget"]);
  });
});

describe("a bank's jars", () => {
  const added = (s: Store, provider: string) => {
    const ch = c.createConnection(s, { provider });
    return { id: ch.id!, store: apply(s, ch) };
  };
  const first = added(empty(), "monobank");
  const second = added(first.store, "monobank");
  const cash = c.ensureCashConnection(second.store);
  const jars = c.put("account", { title: "Банки", type: "CASH", currency: 980, externalId: "jars" }, { parentId: cash.id! });
  const store = apply(apply(second.store, cash), { puts: [jars], deletes: [] });

  test("go with the bank they are shown under", () => {
    const [shown, other] = buildLedger(store).accounts.find((a) => a.id === jars.id)!.connection.id === first.id ? [first, second] : [second, first];
    expect(c.deleteConnection(store, { id: shown.id }).deletes).toEqual([shown.id, jars.id]);
    expect(c.deleteConnection(store, { id: other.id }).deletes).toEqual([other.id]);
  });

  test("still take transactions entered by hand", () => {
    const typed = c.createManualTransaction(store, { accountId: jars.id, date: "2026-03-01T10:00:00Z", amount: "5" });
    expect(typed.puts[0]).toMatchObject({ parentId: jars.id, body: { amount: 500, currency: 980 } });
  });
});
