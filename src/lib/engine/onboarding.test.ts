import { describe, expect, test } from "bun:test";
import { buildLedger } from "./ledger.ts";
import { checklist, needsWelcome, onboardingOf } from "./onboarding.ts";
import type { Docs, Store } from "./model.ts";
import type { Put } from "#lib/client/codec.ts";
import {
  createConnection, dismissChecklist, ensureCashConnection, ensureDefaultDashboard, ensureSettings, keepStandard, markAccountsReviewed, markWelcomeSeen,
  merge, put, resetOnboarding, type Change,
} from "#lib/client/commands/index.ts";

function apply(s: Store, ch: Change): Store {
  const byId = new Map<string, Put>();
  for (const list of Object.values(s.docs)) for (const d of list ?? []) byId.set(d.id, d as Put);
  for (const p of ch.puts) byId.set(p.id, p);
  for (const id of ch.deletes) byId.delete(id);
  const docs: Docs = {};
  for (const d of byId.values()) ((docs[d.kind] ??= []) as Put[]).push(d);
  return { ...s, docs };
}

const empty: Store = { docs: {}, rates: [] };
const step = (s: Store, id: string, encrypted = false) => checklist(buildLedger(s), encrypted).steps.find((x) => x.id === id)!.done;

describe("onboarding", () => {
  test("a new user gets the welcome and the checklist", () => {
    let s = empty;
    s = apply(s, merge(ensureDefaultDashboard(buildLedger(s)), ensureCashConnection(buildLedger(s)), ensureSettings(buildLedger(s))));
    const l = buildLedger(s);
    expect(l.settings).not.toBeNull();
    expect(needsWelcome(l)).toBe(true);
    const c = checklist(l, false);
    expect(c.show).toBe(true);
    expect(c.done).toBe(0);
    expect(ensureSettings(l).puts).toHaveLength(0);
  });

  test("an existing user is marked as seen without a checklist", () => {
    let s = apply(empty, ensureCashConnection(buildLedger(empty)));
    const account = s.docs.account![0];
    s = apply(s, {
      puts: [
        put("transaction", {
          externalId: "t1", date: "2026-01-01T10:00:00.000Z", amount: -100, currency: 980, originalAmount: null, originalCurrency: null,
          description: "Coffee", mcc: null, category: null, status: "booked", commission: null, edit: null,
        }, { parentId: account.id }),
      ],
      deletes: [],
    });
    s = apply(s, ensureSettings(buildLedger(s)));
    const l = buildLedger(s);
    expect(needsWelcome(l)).toBe(false);
    expect(checklist(l, false).show).toBe(false);
  });

  test("steps tick from data and state", async () => {
    let s = apply(empty, merge(ensureDefaultDashboard(buildLedger(empty)), ensureSettings(buildLedger(empty))));
    expect(step(s, "widget")).toBe(false);
    expect(step(s, "encryption", true)).toBe(true);
    s = apply(s, keepStandard(buildLedger(s)));
    expect(step(s, "encryption")).toBe(true);
    expect(markAccountsReviewed(buildLedger(s)).puts).toHaveLength(0);
    const bank = put("connection", { provider: "otp", label: "Salary", lastSyncedAt: null });
    const card = put("account", { title: "Card", type: "CARD", currency: 980, externalId: "card" }, { parentId: bank.id });
    const coffee = put("transaction", {
      externalId: "t1", date: "2026-01-01T10:00:00.000Z", amount: -100, currency: 980, originalAmount: null, originalCurrency: null,
      description: "Coffee", mcc: null, category: null, status: "booked", commission: null, edit: null,
    }, { parentId: card.id });
    s = apply(s, { puts: [bank, card, coffee], deletes: [] });
    expect([step(s, "bank"), step(s, "accounts")]).toEqual([true, false]);
    s = apply(s, markAccountsReviewed(buildLedger(s)));
    expect(step(s, "accounts")).toBe(true);
    expect(markAccountsReviewed(buildLedger(s)).puts).toHaveLength(0);
    await Bun.sleep(5);
    const w = s.docs.widget![0];
    s = apply(s, { puts: [{ ...w, kind: "widget", body: { ...w.body, updatedAt: new Date().toISOString() } } as Put], deletes: [] });
    expect(step(s, "widget")).toBe(true);
  });

  test("the first step adds a bank, then leads to it", () => {
    const href = (s: Store) => checklist(buildLedger(s), false).steps[0].href;
    const cash = apply(empty, ensureCashConnection(buildLedger(empty)));
    expect(href(cash)).toBe("/connections#new");
    expect(href(apply(cash, createConnection(buildLedger(cash), { provider: "monobank" })))).toBe("/connections");
  });

  test("welcome, dismiss and reset", () => {
    let s = apply(empty, ensureSettings(buildLedger(empty)));
    s = apply(s, markWelcomeSeen(buildLedger(s)));
    expect(needsWelcome(buildLedger(s))).toBe(false);
    s = apply(s, dismissChecklist(buildLedger(s)));
    expect(checklist(buildLedger(s), false).show).toBe(false);
    s = apply(s, resetOnboarding(buildLedger(s)));
    const o = onboardingOf(buildLedger(s));
    expect(o.welcomeSeenAt).toBeNull();
    expect(o.checklistDismissedAt).toBeNull();
    expect(o.startedAt).toBeTruthy();
    expect(s.docs.settings).toHaveLength(1);
  });
});
