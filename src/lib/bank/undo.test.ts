import { expect, test } from "bun:test";
import type { Bodies, Doc, Store } from "#lib/engine/model.ts";
import { planImport, readStatements } from "./import.ts";
import { OWN_IN } from "#lib/engine/mirrors.ts";
import type { Plan } from "./plan.ts";
import { planUndo } from "./undo.ts";

const HEAD = `"Date and time",Description,MCC,"Card currency amount, (UAH)","Operation amount","Operation currency","Exchange rate","Commission, (UAH)","Cashback amount, (UAH)",Balance`;
const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 0, 1, 10, minute, second)).toISOString();

const doc = <B>(id: string, parentId: string | null, body: B, createdAt = at(0)): Doc<B> =>
  ({ id, parentId, refId: null, ext: null, v: 1, body, createdAt, updatedAt: createdAt });
const conn = (id: string, provider: string) => doc(id, null, { provider, label: id, lastSyncedAt: null as string | null });
const acct = (id: string, parentId: string, externalId = id) => doc(id, parentId, { title: id, type: "CARD", currency: 980, externalId });
const row = (id: string, parentId: string, amount: number, createdAt: string, over: Partial<Bodies["transaction"]> = {}) =>
  doc<Bodies["transaction"]>(id, parentId, {
    externalId: id, date: "2025-06-01T10:00:00.000Z", amount, currency: 980, originalAmount: null, originalCurrency: null,
    description: "Shop", mcc: null, category: null, status: "booked", commission: null, edit: null, ...over,
  }, createdAt);

function applied(store: Store, { puts, deletes }: Plan, savedAt = at(0)): Store {
  const docs = structuredClone(store.docs) as Record<string, Doc<unknown>[]>;
  for (const p of puts) {
    const list = (docs[p.kind] ??= []);
    const i = list.findIndex((d) => d.id === p.id);
    const next = { ...doc(p.id, p.parentId, p.body, list[i]?.createdAt ?? savedAt), ext: p.ext };
    if (i < 0) list.push(next);
    else list[i] = next;
  }
  const gone = new Set(deletes);
  for (const kind of ["connection", "account", "transaction", "raw"]) {
    docs[kind] = (docs[kind] ?? []).filter((d) => !(gone.has(d.id) || gone.has(d.parentId ?? "")) || !gone.add(d.id));
  }
  return { ...store, docs: docs as Store["docs"] };
}

type File = { account: string; rows: [day: string, amount: number][] };

async function imported(store: Store, minute: number, ...files: File[]) {
  const read = await Promise.all(files.map(async ({ account, rows }) => {
    const text = [HEAD, ...rows.map(([day, amount]) => `"${day}.2025 10:00:00",Shop,5411,${amount},${amount},UAH,—,—,—,1.0`)].join("\n");
    const [statement] = await readStatements("monobank", new TextEncoder().encode(text));
    const known = store.docs.account?.find((a) => a.body.title === account);
    return { statement, target: known ? { accountId: known.id } : { newAccount: account } };
  }));
  return applied(store, (await planImport(store, "m", read, { now: new Date(at(minute)) })).plan, at(minute, 1));
}

const empty = (): Store => ({ rates: [], docs: { connection: [conn("m", "monobank")] } });
const figures = (u: ReturnType<typeof planUndo>) => u!.accounts.map((a) => [a.title, a.rows.length, a.before, a.after]);
const state = (s: Store) => ({
  rows: (s.docs.transaction ?? []).map((t) => t.body.amount).sort((a, b) => a - b),
  raw: (s.docs.raw ?? []).length,
  accounts: (s.docs.account ?? []).map((a) => [a.body.title, a.body.lastSyncedAt]),
  connection: s.docs.connection![0].body.lastSyncedAt,
});

test("takes back the newest import, then the one before it", async () => {
  const one = await imported(empty(), 1, { account: "Black", rows: [["01.02", 10], ["02.02", -4]] });
  const two = await imported(one, 2,
    { account: "Black", rows: [["01.02", 10], ["02.02", -4], ["03.02", -1], ["04.02", -2]] }, { account: "White", rows: [["01.02", 7]] });
  expect(state(two)).toMatchObject({ rows: [-400, -200, -100, 700, 1000], raw: 5, connection: at(2) });

  const last = planUndo(two, "m")!;
  expect(last).toMatchObject({ at: at(2), removed: 3, changed: 0 });
  expect(figures(last)).toEqual([["Black", 2, 300, 600], ["White", 1, 700, null]]);
  expect(last.accounts.flatMap((a) => a.rows.map((r) => r.status))).toEqual(["missing", "missing", "missing"]);
  const left = applied(two, last.plan);
  expect(state(left)).toEqual(state(one));

  const first = planUndo(left, "m")!;
  expect(first).toMatchObject({ at: at(1), removed: 2 });
  expect(figures(first)).toEqual([["Black", 2, 600, null]]);
  const nothing = applied(left, first.plan);
  expect(state(nothing)).toEqual({ rows: [], raw: 0, accounts: [], connection: null });
  expect(planUndo(nothing, "m")).toBeNull();
  expect(planUndo(two, "gone")).toBeNull();
});

test("an import that added nothing is not the last one", async () => {
  const file: File = { account: "Black", rows: [["01.02", 10]] };
  const again = await imported(await imported(empty(), 1, file), 2, file);
  expect(state(again)).toMatchObject({ rows: [1000], connection: at(2) });
  expect(planUndo(again, "m")).toMatchObject({ at: at(1), removed: 1 });
});

test("an account forgets which file was its own when an import is taken back", async () => {
  const one = await imported(empty(), 1, { account: "Black", rows: [["01.02", 10]] });
  one.docs.account![0].body.part = "Card *1111";
  const two = await imported(one, 2, { account: "Black", rows: [["03.02", -7]] });
  two.docs.account![0].body.part = "Card *1111";
  expect(applied(two, planUndo(two, "m")!.plan).docs.account![0].body.part).toBeUndefined();
});

test("rows saved before imports were marked are told apart by the time they were saved", () => {
  const store = empty();
  store.docs.account = [acct("black", "m"), acct("white", "m")];
  store.docs.transaction = [
    row("a", "black", 1, at(1)), row("b", "black", 2, at(1, 8)), row("c", "white", 3, at(1, 16)),
    row("d", "black", 4, at(5)), row("e", "white", 5, at(5, 9)),
  ];
  const last = planUndo(store, "m")!;
  expect(last).toMatchObject({ at: at(5, 9), removed: 2 });
  expect(last.accounts.flatMap((a) => a.rows.map((r) => r.tx.id)).sort()).toEqual(["d", "e"]);
  const before = planUndo(applied(store, last.plan), "m")!;
  expect(before).toMatchObject({ at: at(1, 16), removed: 3 });
  expect(before.plan.deletes.sort()).toEqual(["black", "white"]);
});

test("leaves jars, rows typed in by hand and other connections alone", () => {
  const store = empty();
  store.docs.connection!.push(conn("other", "monobank"), conn("cash", "manual"));
  store.docs.account = [acct("black", "m"), acct("theirs", "other"), acct("jars", "cash"), acct("kept", "m", "bonds")];
  store.docs.transaction = [
    row("a", "black", 1, at(1)), row("typed", "black", 2, at(9), { externalId: "manual:1" }),
    row("b", "theirs", 3, at(9)), row("c", "jars", 4, at(9)), row("d", "kept", 5, at(9)),
  ];
  const { plan, accounts } = planUndo(store, "m")!;
  expect(plan.deletes).toEqual(["a"]);
  expect(accounts.map((a) => [a.id, a.before, a.after])).toEqual([["black", 3, 2]]);
  expect(planUndo(store, "cash")).toBeNull();
});

test("counts the rows changed by hand", () => {
  const store = empty();
  store.docs.account = [acct("black", "m")];
  const edits: Bodies["transaction"]["edit"][] = [null, {}, { category: OWN_IN }, { note: null }, { category: "Food" }, { note: "x" }, { category: OWN_IN, amount: 5 }];
  store.docs.transaction = edits.map((edit, i) => row(`t${i}`, "black", 1, at(1), { edit }));
  expect(planUndo(store, "m")).toMatchObject({ removed: 7, changed: 3 });
});
