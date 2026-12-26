import { UAH } from "#lib/currency.ts";
import { MANUAL_PROVIDER } from "#lib/engine/transactions.ts";
import { PROVIDERS } from "#lib/engine/pages.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import { change, currency, fail, ledgerOf, patch, put, text, uuid, type Change, type Source } from "./util.ts";

const cashId = () => `cash-${crypto.randomUUID().slice(0, 8)}`;

function connectionOf(l: Ledger, id: string) {
  return l.connections.find((c) => c.id === id) ?? fail("Connection not found");
}

function accountOf(l: Ledger, id: string) {
  return l.accounts.find((a) => a.id === id) ?? fail("Account not found");
}

const cashAccount = (connectionId: string, title: string, cur: number) =>
  put(
    "account",
    { title, type: "CASH", currency: cur, externalId: cashId() },
    { parentId: connectionId },
  );

export function ensureCashConnection(s: Source): Change {
  const l = ledgerOf(s);
  const existing = l.connections.find((c) => c.body.provider === MANUAL_PROVIDER);
  if (existing) return change([], [], undefined, existing.id);
  const conn = put("connection", { provider: MANUAL_PROVIDER, label: "Cash", lastSyncedAt: null });
  return change([conn, cashAccount(conn.id, "Готівка", UAH)], [], undefined, conn.id);
}

export function renameAccount(s: Source, input: { id: unknown; title: unknown }): Change {
  const l = ledgerOf(s);
  const a = accountOf(l, uuid(input.id));
  const title = text(input.title);
  if (!title) fail("Name cannot be empty");
  return change([patch("account", a, { title })], [], "Renamed");
}

export function deleteAccount(s: Source, input: { id: unknown }): Change {
  const a = accountOf(ledgerOf(s), uuid(input.id));
  return change([], [a.id], "Account deleted");
}

export function createCashAccount(s: Source, input: { connectionId: unknown; title?: unknown; currency?: unknown }): Change {
  const id = uuid(input.connectionId);
  const cur = currency(input.currency);
  const conn = connectionOf(ledgerOf(s), id);
  if (conn.body.provider !== MANUAL_PROVIDER) fail("Manual accounts can only be created in the cash connection");
  const a = cashAccount(conn.id, text(input.title) || "Cash", cur);
  return change([a], [], "Account created", a.id);
}

export function createConnection(s: Source, input: { provider: unknown; label?: unknown }): Change {
  const provider = text(input.provider);
  if (!provider) fail("Bank is required");
  const bank = PROVIDERS.find((p) => p.id === provider) ?? fail("Unknown bank");
  const c = put("connection", { provider, label: text(input.label) || bank.label, lastSyncedAt: null });
  return change([c], [], "Connection added", c.id);
}

export function renameConnection(s: Source, input: { id: unknown; label: unknown }): Change {
  const c = connectionOf(ledgerOf(s), uuid(input.id));
  const label = text(input.label);
  if (!label) fail("Name cannot be empty");
  return change([patch("connection", c, { label })], [], "Renamed");
}

export function deleteConnection(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const c = connectionOf(l, uuid(input.id));
  if (c.body.provider === MANUAL_PROVIDER) fail("The cash connection cannot be deleted");
  const heldElsewhere = l.accounts.filter((a) => a.connection.id === c.id && a.parentId !== c.id).map((a) => a.id);
  return change([], [c.id, ...heldElsewhere], "Connection deleted");
}
