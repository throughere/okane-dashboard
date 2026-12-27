import { describe, expect, test } from "bun:test";
import { loadStore } from "./testkit.ts";
import type { Bodies, Doc, Store } from "#lib/engine/model.ts";
import { buildLedger } from "#lib/engine/ledger.ts";
import { OWN_IN, OWN_OUT } from "#lib/engine/mirrors.ts";
import type { Put } from "./plan.ts";
import {
  approveMirrors, numericDivide, pendingMirrorChanges, planMirrors, previewMirrors, usdRate,
} from "./mirrors.ts";

const loaded = await loadStore();

describe.skipIf(!loaded)("mirrors on the real store", () => {
  test("a second rebuild changes nothing", () => {
    const { store } = loaded!;
    const first = previewMirrors(store);
    const again = previewMirrors({ ...store, docs: applied(store, first.plan.puts, first.plan.deletes) });
    expect(again.plan).toEqual({ puts: [], deletes: [] });
    expect(again.accounts.map((a) => [a.title, a.before, a.after])).toEqual(first.accounts.map((a) => [a.title, a.after, a.after]));
  });
});

const NOW = "2024-06-01T00:00:00.000Z";

function doc<B>(id: string, parentId: string | null, body: B, ext: string | null = null): Doc<B> {
  return { id, parentId, refId: null, ext, v: 1, body, createdAt: NOW, updatedAt: NOW };
}

const tx = (over: Partial<Bodies["transaction"]>): Bodies["transaction"] => ({
  externalId: "x", date: NOW, amount: 0, currency: 980, originalAmount: null, originalCurrency: null,
  description: null, mcc: null, category: null, status: "booked", commission: null, edit: null, ...over,
});

const conn = (id: string, provider: string) => doc(id, null, { provider, label: provider, lastSyncedAt: null });
const acct = (id: string, parent: string, externalId: string, currency = 980) =>
  doc(id, parent, { title: externalId, type: "CACC", currency, externalId }, externalId);

describe("mirror planning", () => {
  const base = (): Store => ({
    rates: [
      { quote: 840, day: "2024-01-01", rate: 37.5 },
      { quote: 978, day: "2024-01-01", rate: 41.25 },
      { quote: 840, day: "2024-01-03", rate: 38 },
    ],
    docs: {
      connection: [conn("mono", "monobank"), conn("rev", "revolut")],
      account: [acct("m1", "mono", "card"), acct("r1", "rev", "revolut-EUR", 978)],
      transaction: [
        doc("s1", "m1", tx({ externalId: "1", date: "2024-01-01T10:00:00.000Z", amount: -1000, description: "Поповнення «Відпустка»" })),
        doc("s2", "m1", tx({ externalId: "2", date: "2024-01-02T10:00:00.000Z", amount: -500, description: "Округлення балансу «Відпустка»" })),
        doc("s3", "m1", tx({ externalId: "3", date: "2024-01-03T10:00:00.000Z", amount: 2000, description: "Часткове зняття банки «Відпустка»" })),
        doc("s4", "m1", tx({ externalId: "4", date: "2024-01-03T10:00:00.000Z", amount: -700, description: "Поповнення «Чужа банка»" })),
        doc("s5", "m1", tx({ externalId: "5", date: "2024-01-04T10:00:00.000Z", amount: -900, description: "Поповнення «Відпустка»", status: "information" })),
        doc("s6", "m1", tx({ externalId: "6", date: "2024-01-04T10:00:00.000Z", amount: -300, description: "ВІДКРИТТЯ ДЕПОЗИТУ" })),
        doc("s7", "m1", tx({ externalId: "7", date: "2024-01-05T10:00:00.000Z", amount: -400, description: "Купівля облігацій" })),
        doc("s8", "m1", tx({ externalId: "8", date: "2024-01-05T10:00:00.000Z", amount: 10, description: "Виплата процентів по облігаціях" })),
        doc("x1", "r1", tx({ externalId: "x1", date: "2024-01-02T22:30:00.000Z", amount: -1000, currency: 978, commission: 10, category: "Exchange", description: "Revolut Digital Assets Europe" })),
      ],
    },
  });

  test("creates the cash connection and mirror accounts, then converges", () => {
    const store = base();
    const { plan, results } = planMirrors(store, ["jars", "deposits", "bonds", "revolut"]);
    expect(results.map((r) => [r.title, r.rows, r.held])).toEqual([
      ["Jars", 3, 0n], ["Deposits", 1, 300n], ["Bonds", 1, 400n], ["Dollar bonds", 0, 0n], ["Investments", 1, 1075n],
    ]);
    const kinds = plan.puts.map((p) => `${p.kind}:${p.ext ?? ""}`);
    expect(kinds.slice(0, 3)).toEqual(["connection:", expect.stringMatching(/^account:cash-/), "account:jars"]);
    expect(kinds).not.toContain("account:bonds-usd");
    const jars = plan.puts.filter((p) => p.kind === "transaction" && p.ext!.startsWith("jar:"));
    expect(jars.map((p) => [p.ext, (p.body as Bodies["transaction"]).amount, (p.body as Bodies["transaction"]).edit])).toEqual([
      ["jar:s1", 1000, { category: OWN_IN }], ["jar:s2", 500, { category: OWN_IN }], ["jar:s3", -1500, { category: OWN_OUT }],
    ]);
    const next = { ...store, docs: applied(store, plan.puts) };
    expect(planMirrors(next, ["jars", "deposits", "bonds", "revolut"]).plan).toEqual({ puts: [], deletes: [] });
  });

  test("accounts with the old names keep them and are not made twice", () => {
    const store = base();
    const OLD: Record<string, string> = { jars: "Банки", deposits: "Депозит", bonds: "Облігації", "revolut-invest": "Revolut інвестиції" };
    const docs = applied(store, planMirrors(store).plan.puts.filter((p) => p.kind !== "transaction"));
    for (const a of docs.account!) a.body.title = OLD[a.body.externalId] ?? (a.body.externalId.startsWith("cash-") ? "Готівка" : a.body.title);
    const preview = previewMirrors({ ...store, docs });
    expect(preview.accounts.map((a) => [a.mirror, a.title, a.isNew])).toEqual(Object.entries(OLD).map(([id, title]) => [id, title, false]));
    expect(preview.plan.puts.map((p) => p.kind)).toEqual(Array(6).fill("transaction"));
    const next = applied({ ...store, docs }, preview.plan.puts);
    expect(next.account!.map((a) => a.body.title).sort()).toEqual(docs.account!.map((a) => a.body.title).sort());
    expect(previewMirrors({ ...store, docs: next }).plan).toEqual({ puts: [], deletes: [] });
  });

  test("deletes only stale rows with the mirror prefix and keeps manual rows", () => {
    const store = base();
    const first = planMirrors(store, ["jars"]).plan;
    const docs = applied(store, first.puts);
    const jarAccount = docs.account!.find((a) => a.body.externalId === "jars")!;
    docs.transaction!.push(
      doc("manual1", jarAccount.id, tx({ externalId: "manual:1", amount: 5 })),
      doc("stale1", jarAccount.id, tx({ externalId: "jar:gone", amount: 5 })),
    );
    const s2 = docs.transaction!.find((t) => t.body.externalId === "jar:s2")!;
    s2.body = { ...s2.body, edit: { category: OWN_IN, note: "x" } };
    const { plan } = planMirrors({ ...store, docs }, ["jars"]);
    expect(plan.deletes).toEqual(["stale1"]);
    expect(plan.puts.map((p) => p.id)).toEqual([s2.id]);
    expect((plan.puts[0].body as Bodies["transaction"]).edit).toEqual({ category: OWN_IN });
  });

  const monobank = (rows: [day: string, amount: number, description: string][]): Store => ({
    rates: [],
    docs: {
      connection: [conn("mono", "monobank")],
      account: [acct("m1", "mono", "card")],
      transaction: rows.map(([day, amount, description], i) =>
        doc(`s${i}`, "m1", tx({ externalId: `${i}`, date: `2025-01-${day}T10:00:00.000Z`, amount, description }))),
    },
  });
  const summary = (store: Store) => planMirrors(store).results.slice(0, 2).map((r) => [r.title, r.rows, r.held]);

  test("reads the names Monobank uses in English statements", () => {
    expect(summary(monobank([
      ["01", -1000, "Top up «Trip»"],
      ["02", -500, "Round up balance «Trip»"],
      ["03", -200, "Top up Banka number Trip"],
      ["04", -300, "Top-up of «Trip» from Someone"],
      ["05", -100, "Поповнення «Trip»"],
      ["06", 1500, "Partial cash out Banka «Trip»"],
      ["07", 550, "Cash out Banka «Trip»"],
      ["08", -700, "Top up «Someone else's jar»"],
      ["09", -800, 'Top up "Fundraiser"'],
      ["10", 900, "Top up Приват24"],
      ["11", -40000, "Opening a deposit"],
      ["12", 41500, "Deposit payout"],
    ]))).toEqual([["Jars", 7, 50n], ["Deposits", 2, 0n]]);
  });

  test("adds no account when nothing was ever put in", () => {
    const store = monobank([["01", 500, "Часткове зняття банки «Trip»"], ["02", 100, "Deposit payout"]]);
    expect(planMirrors(store).plan).toEqual({ puts: [], deletes: [] });
    expect(previewMirrors(store).accounts).toEqual([]);
  });

  const statuses = (rows: { status: string; tx: { description: string | null; amount: number }; was?: { amount: number } }[]) =>
    rows.map((r) => [r.status, r.tx.description, r.was ? [r.was.amount, r.tx.amount] : r.tx.amount]);

  test("the preview lists what a rebuild adds, changes, deletes and keeps", () => {
    const store = monobank([
      ["01", -1000, "Поповнення «Trip»"],
      ["03", 1500, "Часткове зняття банки «Trip»"],
      ["04", -300, "Поповнення «Trip»"],
    ]);
    const first = previewMirrors(store);
    expect(first.accounts.map((a) => [a.mirror, a.isNew, a.before, a.after, a.counts])).toEqual([
      ["jars", true, 0, 300, { new: 3, existing: 0, edited: 0, missing: 0 }],
    ]);
    expect(first.accounts[0].rows[0].from).toEqual({ provider: "monobank", label: "card" });

    const docs = applied(store, approveMirrors(first, first.accounts).puts);
    const jars = docs.account!.find((a) => a.body.externalId === "jars")!;
    docs.transaction!.push(
      doc("late", "m1", tx({ externalId: "late", date: "2025-01-02T10:00:00.000Z", amount: -200, description: "Top up «Trip»" })),
      doc("stale", jars.id, tx({ externalId: "jar:gone", date: "2025-01-05T10:00:00.000Z", amount: 50, description: "Gone" })),
      doc("hand", jars.id, tx({ externalId: "manual:1", date: "2025-01-06T10:00:00.000Z", amount: 7, description: "By hand" })),
    );
    const [again] = previewMirrors({ ...store, docs }).accounts;
    expect(statuses(again.rows)).toEqual([
      ["existing", "By hand", 7],
      ["missing", "Gone", 50],
      ["existing", "Поповнення «Trip»", 300],
      ["edited", "Часткове зняття банки «Trip»", [-1000, -1200]],
      ["new", "Top up «Trip»", 200],
      ["existing", "Поповнення «Trip»", 1000],
    ]);
    expect(again.counts).toEqual({ new: 1, existing: 3, edited: 1, missing: 1 });
    expect([again.isNew, again.before, again.after]).toEqual([false, 357, 307]);
    expect(again.rows.map((r) => r.from?.label ?? null)).toEqual([null, null, "card", "card", "card", "card"]);
  });

  test("approving one account saves only that account", () => {
    const store = base();
    const preview = previewMirrors(store);
    expect(preview.accounts.map((a) => a.mirror)).toEqual(["jars", "deposits", "bonds", "revolut-invest"]);
    const plan = approveMirrors(preview, preview.accounts.filter((a) => a.mirror === "deposits"));
    expect(plan.puts.map((p) => (p.kind === "account" ? p.ext!.replace(/^cash-.*/, "cash") : p.kind === "transaction" ? p.ext : p.kind)))
      .toEqual(["connection", "cash", "deposits", "deposit:s6"]);
    expect(approveMirrors(preview, preview.accounts)).toEqual(preview.plan);

    const docs = applied(store, plan.puts);
    const left = previewMirrors({ ...store, docs }).accounts.filter((a) => a.counts.existing !== a.rows.length);
    expect(left.map((a) => a.mirror)).toEqual(["jars", "bonds", "revolut-invest"]);
  });

  test("jars, bonds and investments are shown under their bank, and under Cash without it", () => {
    const store = base();
    const docs = applied(store, planMirrors(store).plan.puts);
    const shown = (connection: Store["docs"]["connection"]) => {
      const l = buildLedger({ ...store, docs: { ...docs, connection } });
      return Object.fromEntries(l.accounts.filter((a) => a.manual).map((a) => [a.body.externalId.replace(/^cash-.*/, "cash"), a.connection.body.provider]));
    };
    expect(shown(docs.connection)).toEqual({ cash: "manual", jars: "monobank", deposits: "monobank", bonds: "monobank", "revolut-invest": "revolut" });
    expect(shown(docs.connection!.filter((c) => c.id !== "mono"))).toEqual({ cash: "manual", jars: "manual", deposits: "manual", bonds: "manual", "revolut-invest": "revolut" });
    const l = buildLedger({ ...store, docs });
    const cash = l.connections.find((c) => c.body.provider === "manual")!;
    expect(l.accounts.filter((a) => a.manual).every((a) => a.parentId === cash.id)).toBe(true);
    expect(l.accounts.filter((a) => !a.manual).map((a) => a.id).sort()).toEqual(["m1", "r1"]);
    expect(new Set(l.txs.filter((t) => t.doc.body.externalId.startsWith("jar:")).map((t) => t.provider))).toEqual(new Set(["monobank"]));
  });

  test("counts the changes that wait for approval", () => {
    const store = base();
    const { puts } = planMirrors(store).plan;
    expect(pendingMirrorChanges(store)).toBe(puts.filter((p) => p.kind === "transaction").length);
    expect(pendingMirrorChanges(store)).toBe(6);
    const docs = applied(store, puts);
    expect(pendingMirrorChanges({ ...store, docs })).toBe(0);
    docs.transaction = docs.transaction!.filter((t) => t.id !== "s6");
    expect(pendingMirrorChanges({ ...store, docs })).toBe(1);
    expect(pendingMirrorChanges({ ...store, rates: [] })).toBe(null);
  });

  test("revolut holdings use NUMERIC division of the day's rates", () => {
    expect(numericDivide({ n: 412500000000n, scale: 10 }, { n: 375000000000n, scale: 10 })).toBe(1.1);
    expect(numericDivide({ n: 1n, scale: 0 }, { n: 380000000000n, scale: 10 })).toBe(0.02631578947368421);
    const rate = usdRate(base().rates);
    expect(rate(840, NOW)).toBe(1);
    expect(rate(978, "2024-01-02T22:30:00.000Z")).toBe(numericDivide({ n: 412500000000n, scale: 10 }, { n: 380000000000n, scale: 10 }));
    expect(() => rate(978, "2023-12-31T10:00:00.000Z")).toThrow("No exchange rate for EUR on 2023.12.31");
    expect(() => usdRate(base().rates, "DD.MM.YYYY")(978, "2023-12-31T10:00:00.000Z")).toThrow("No exchange rate for EUR on 31.12.2023");
  });
});

function applied(store: Store, puts: Put[], deletes: string[] = []) {
  const docs = structuredClone(store.docs) as Record<string, Doc<unknown>[]>;
  for (const p of puts) {
    const list = (docs[p.kind] ??= []);
    const i = list.findIndex((d) => d.id === p.id);
    const d = doc(p.id, p.parentId, p.body, p.ext);
    if (i < 0) list.push(d);
    else list[i] = d;
  }
  for (const kind in docs) docs[kind] = docs[kind].filter((d) => !deletes.includes(d.id));
  return docs as Store["docs"];
}
