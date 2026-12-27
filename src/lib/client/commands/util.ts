import { parseLocal } from "#lib/time.ts";
import { fromMinor, isKnownCurrency, toMinor, typedNumber } from "#lib/currency.ts";
import { buildLedger, type Ledger } from "#lib/engine/ledger.ts";
import type { Bodies, Doc, Docs, Kind, Store } from "#lib/engine/model.ts";
import { isDay, isUuid } from "#lib/engine/clock.ts";
import { version } from "#lib/docs/upgrade.ts";
import { extOf, type Put } from "../codec.ts";
import type { Plan } from "#lib/bank/plan.ts";
import { formatNumber } from "#lib/numbers.ts";

export type { Put };

export type Change = { puts: Put[]; deletes: string[]; message?: string; id?: string };

export type Source = Store | Ledger | { ledger: Ledger; store: Store };

export class CommandError extends Error {}

export { isDay, isUuid };

const fields = new Map<string, string>();

export const fieldOf = (message: string) => fields.get(message);

export function fail(message: string, field?: string): never {
  if (field) fields.set(message, field);
  throw new CommandError(message);
}

export const ledgerOf = (s: Source): Ledger => ("ledger" in s ? s.ledger : "txs" in s ? s : buildLedger(s));

export const docsOf = (s: Source): Docs | null => ("store" in s ? s.store.docs : "docs" in s ? s.docs : null);

export const newId = () => crypto.randomUUID();

export const now = () => new Date().toISOString();

export const none = (message?: string): Change => ({ puts: [], deletes: [], message });

export function change(puts: Put[] = [], deletes: string[] = [], message?: string, id?: string): Change {
  const out: Change = { puts, deletes };
  if (message !== undefined) out.message = message;
  if (id !== undefined) out.id = id;
  return out;
}

export function merge(...parts: Change[]): Change {
  const puts = new Map<string, Put>();
  const deletes = new Set<string>();
  let message: string | undefined;
  let id: string | undefined;
  for (const p of parts) {
    for (const x of p.puts) puts.set(x.id, x);
    for (const d of p.deletes) deletes.add(d);
    message = p.message ?? message;
    id = p.id ?? id;
  }
  for (const d of deletes) puts.delete(d);
  return change([...puts.values()], [...deletes], message, id);
}

export function put<K extends Kind>(
  kind: K,
  body: Bodies[K],
  o: { id?: string; parentId?: string | null; refId?: string | null; ext?: string | null } = {},
): Put<K> {
  const at = now();
  const refId = o.refId ?? null;
  return {
    kind,
    id: o.id ?? newId(),
    parentId: o.parentId ?? null,
    refId,
    ext: o.ext !== undefined ? o.ext : extOf(kind, body, refId),
    v: version(kind),
    body,
    createdAt: at,
    updatedAt: at,
  };
}

export function edit<K extends Kind>(
  kind: K,
  d: Doc<Bodies[K]>,
  body: Bodies[K],
  o: { parentId?: string | null; refId?: string | null } = {},
): Put<K> {
  const parentId = o.parentId !== undefined ? o.parentId : d.parentId;
  const refId = o.refId !== undefined ? o.refId : d.refId;
  return {
    kind,
    id: d.id,
    parentId,
    refId,
    ext: extOf(kind, body, refId) ?? d.ext,
    v: version(kind),
    body,
    createdAt: d.createdAt,
    updatedAt: now(),
  };
}

export function patch<K extends Kind>(kind: K, d: Doc<Bodies[K]>, p: Partial<Bodies[K]>, o?: { parentId?: string | null; refId?: string | null }): Put<K> {
  return edit(kind, d, { ...(d.body as object), ...(p as object) } as Bodies[K], o);
}

export const clean = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ");

export const text = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

export function parseAmount(raw: string, code: number, field = "amount"): number {
  let minor: number;
  try {
    minor = Number(toMinor(typedNumber(raw), code));
  } catch {
    return fail("Enter an amount", field);
  }
  if (Math.abs(fromMinor(minor, code)) >= 1e12) fail("This amount is too big", field);
  return minor;
}

export function amount(v: unknown, code: number, field?: string): number | null {
  const s = text(v);
  return s ? parseAmount(s, code, field) : null;
}

export function currency(v: unknown, fallback?: number): number {
  const s = text(v);
  if (!s) return fallback ?? fail("Choose a currency", "currency");
  const n = Number(s);
  if (!Number.isInteger(n) || !isKnownCurrency(n)) fail("Unknown currency");
  return n;
}

export function int(v: unknown, key: string, opts: { fallback: number; min?: number; max?: number }): number {
  const s = text(v);
  if (s === "") return opts.fallback;
  const n = Number(s);
  if (!Number.isInteger(n)) fail(`${key} must be a whole number`, key.toLowerCase());
  if (opts.min != null && n < opts.min) fail(`${key} can’t be less than ${formatNumber(opts.min)}`, key.toLowerCase());
  if (opts.max != null && n > opts.max) fail(`${key} can’t be more than ${formatNumber(opts.max)}`, key.toLowerCase());
  return n;
}

export function day(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  if (!isDay(s)) fail("Enter a date");
  return s;
}

export function instant(v: unknown): Date {
  const typed = text(v);
  const d = v instanceof Date ? v : (parseLocal(typed) ?? new Date(/^[\d-]{10}([ T][\d:]*)?$/.test(typed) ? NaN : typed));
  const dated = isDay(typed.slice(0, 10));
  if (Number.isNaN(d.getTime())) fail(dated ? "Enter a time like 09:30" : "Enter a date", dated ? "time" : "date");
  return d;
}

export function uuid(v: unknown, message = "Not found"): string {
  const s = text(v);
  if (!isUuid(s)) fail(message);
  return s.toLowerCase();
}

export function optionalUuid(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  if (!isUuid(s)) fail("Not found");
  return s.toLowerCase();
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function planChange(plan: Plan, createdOf: (id: string) => string | undefined): Change {
  const at = new Date().toISOString();
  return {
    puts: plan.puts.map((p) => ({ ...p, v: version(p.kind), createdAt: createdOf(p.id) ?? at, updatedAt: at }) as Put),
    deletes: plan.deletes,
  };
}
