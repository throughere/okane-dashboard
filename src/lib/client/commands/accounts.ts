import { UAH } from "#lib/currency.ts";
import { MANUAL_PROVIDER } from "#lib/engine/transactions.ts";
import { sameName } from "#lib/bank/accounts.ts";
import { CASH, PROVIDERS } from "#lib/bank/banks.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import { change, currency, fail, ledgerOf, newId, none, patch, put, text, uuid, type Change, type Source } from "./util.ts";

function connectionOf(l: Ledger, id: string) {
  return l.connections.find((c) => c.id === id) ?? fail("Connection not found");
}

function accountOf(l: Ledger, id: string) {
  return l.accounts.find((a) => a.id === id) ?? fail("Account not found");
}

function accountName(l: Ledger, connectionId: string, v: unknown, id?: string) {
  const title = text(v);
  if (!title) fail("Enter a name", "title");
  const taken = l.accounts.find((a) => a.connection.id === connectionId && a.id !== id && sameName(a.label, title));
  if (taken) fail(`“${taken.label}” already exists`, "title");
  return title;
}

function connectionName(l: Ledger, v: unknown, field: string, id?: string) {
  const label = text(v);
  if (!label) fail("Enter a name", field);
  const taken = l.connections.find((c) => c.id !== id && sameName(c.body.label, label));
  if (taken) fail(`“${taken.body.label}” already exists`, field);
  return label;
}

export function newConnectionName(s: Source, provider: string, id?: string) {
  const { label } = PROVIDERS.find((p) => p.id === provider) ?? fail(provider ? "Unknown bank" : "Choose a bank");
  const taken = (name: string) => ledgerOf(s).connections.some((c) => c.id !== id && sameName(c.body.label, name));
  let name: string = label;
  for (let n = 2; taken(name); n++) name = `${label} ${n}`;
  return name;
}

const cashAccount = (connectionId: string, title: string, cur: number, id: string = newId()) =>
  put(
    "account",
    { title, type: "CASH", currency: cur, externalId: `cash-${id.slice(0, 8)}` },
    { id, parentId: connectionId },
  );

export function ensureCashConnection(s: Source): Change {
  const l = ledgerOf(s);
  const existing = l.connections.find((c) => c.body.provider === MANUAL_PROVIDER);
  if (existing) return change([], [], undefined, existing.id);
  const conn = put("connection", { provider: MANUAL_PROVIDER, label: CASH, lastSyncedAt: null });
  return change([conn, cashAccount(conn.id, CASH, UAH)], [], undefined, conn.id);
}

export function renameAccount(s: Source, input: { id: unknown; title: unknown }): Change {
  const l = ledgerOf(s);
  const a = accountOf(l, uuid(input.id));
  const title = accountName(l, a.connection.id, input.title, a.id);
  return change([patch("account", a, { title })], [], "Renamed");
}

export function deleteAccount(s: Source, input: { id: unknown }): Change {
  const id = uuid(input.id);
  return change([], ledgerOf(s).accounts.some((a) => a.id === id) ? [id] : [], "Account deleted");
}

export function createCashAccount(s: Source, input: { id?: string; connectionId: unknown; title?: unknown; currency?: unknown }): Change {
  const cur = currency(input.currency);
  const l = ledgerOf(s);
  const conn = connectionOf(l, uuid(input.connectionId));
  if (conn.body.provider !== MANUAL_PROVIDER) fail("Choose Cash");
  const a = cashAccount(conn.id, accountName(l, conn.id, input.title, input.id), cur, input.id);
  return change([a], [], "Account added", a.id);
}

export function createConnection(s: Source, input: { id?: string; provider: unknown; label?: unknown }): Change {
  const provider = text(input.provider);
  const name = newConnectionName(s, provider, input.id);
  const label = text(input.label) ? connectionName(ledgerOf(s), input.label, "label", input.id) : name;
  const c = put("connection", { provider, label, lastSyncedAt: null }, { id: input.id });
  return change([c], [], "Connection added", c.id);
}

export function renameConnection(s: Source, input: { id: unknown; label: unknown }): Change {
  const l = ledgerOf(s), c = connectionOf(l, uuid(input.id));
  const label = connectionName(l, input.label, "name", c.id);
  return change([patch("connection", c, { label })], [], "Renamed");
}

export function deleteConnection(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const c = l.connections.find((x) => x.id === id);
  if (!c) return none("Connection deleted");
  if (c.body.provider === MANUAL_PROVIDER) fail("Cash can’t be deleted");
  const heldElsewhere = l.accounts.filter((a) => a.connection.id === c.id && a.parentId !== c.id).map((a) => a.id);
  return change([], [c.id, ...heldElsewhere], "Connection deleted");
}
