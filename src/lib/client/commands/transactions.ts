import type { TxEdit } from "#lib/engine/model.ts";
import { isOwnTransfer } from "#lib/engine/mirrors.ts";
import { isCashEntry, STATUSES } from "#lib/engine/transactions.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import { change, fail, instant, ledgerOf, newId, none, parseAmount, patch, put, same, text, uuid, type Change, type Source } from "./util.ts";

export type OverrideInput = {
  id: unknown;
  date: unknown;
  amount?: unknown;
  description?: unknown;
  category?: unknown;
  status?: unknown;
  note?: unknown;
  excluded?: unknown;
};

function txOf(l: Ledger, id: string) {
  return l.txById.get(id) ?? fail("Transaction not found");
}

const squash = (v: string | null) => (v ?? "").replace(/\s+/g, "");
const minute = (d: Date) => Math.floor(d.getTime() / 60000);

export function saveOverride(s: Source, input: OverrideInput): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const date = instant(input.date);
  const values = {
    amount: text(input.amount),
    description: text(input.description),
    category: text(input.category),
    status: text(input.status),
    note: text(input.note),
    excluded: input.excluded === true || input.excluded === "true",
  };
  const t = txOf(l, id);
  const b = t.doc.body;
  const base = {
    date: b.date,
    amount: b.amount,
    description: t.rule?.description ?? b.description,
    category: (t.rule?.category ?? b.category) || null,
    status: b.status,
    excluded: t.rule?.excluded ?? false,
    locked: b.edit?.category != null,
  };

  const amount = input.amount === undefined ? null : parseAmount(values.amount, b.currency);
  if (amount === 0 && t.amount) fail("Enter an amount", "amount");
  if (values.status && values.status !== base.status && !STATUSES.includes(values.status)) fail("Unknown status");

  const changed: Record<keyof TxEdit, unknown> = {
    date: minute(date) !== minute(new Date(base.date)) ? date.toISOString() : null,
    amount: amount != null && amount !== base.amount ? amount : null,
    description: (values.description || isCashEntry(t)) && squash(values.description) !== squash(base.description) ? values.description : null,
    category: base.locked || values.category !== (base.category ?? "") ? values.category : null,
    status: values.status && values.status !== base.status ? values.status : null,
    note: values.note || null,
    excluded: values.excluded !== base.excluded ? values.excluded : null,
  };
  const kept = Object.entries(changed).filter(([, v]) => v !== null);
  const edit = kept.length ? (Object.fromEntries(kept) as TxEdit) : null;
  if (same(edit, b.edit)) return none("Saved");
  return change([patch("transaction", t.doc, { edit })], [], "Saved");
}

export function setCategory(s: Source, input: { id: unknown; category: unknown }): Change {
  const t = txOf(ledgerOf(s), uuid(input.id));
  const category = text(input.category);
  if (category === (t.category ?? "")) return none("Saved");
  return change([patch("transaction", t.doc, { edit: { ...t.doc.body.edit, category } })], [], "Saved");
}

export function setCategories(s: Source, input: { ids: string[]; category: string }): Change {
  const l = ledgerOf(s);
  const puts = input.ids.flatMap((id) => {
    const t = l.txById.get(id);
    return t && t.category !== input.category ? [patch("transaction", t.doc, { edit: { ...t.doc.body.edit, category: input.category } })] : [];
  });
  return puts.length ? change(puts, [], "Saved") : none("Saved");
}

export function restoreEdits(s: Source, input: { before: { id: string; edit: TxEdit | null }[]; category: string }): Change {
  const l = ledgerOf(s);
  const puts = input.before.flatMap(({ id, edit }) => {
    const t = l.txById.get(id);
    return t?.doc.body.edit?.category === input.category ? [patch("transaction", t.doc, { edit })] : [];
  });
  return puts.length ? change(puts, [], "Undone") : none("Undone");
}

export function clearOverride(s: Source, input: { id: unknown }): Change {
  const t = txOf(ledgerOf(s), uuid(input.id));
  if (!t.edited) return none("Edits undone");
  const { edit, category } = t.doc.body;
  const own = category ?? edit?.category;
  return change([patch("transaction", t.doc, { edit: isOwnTransfer(own) ? { category: own } : null })], [], "Edits undone");
}

export function createManualTransaction(
  s: Source,
  input: { id?: string; accountId: unknown; date: unknown; amount: unknown; description?: unknown; category?: unknown },
): Change {
  const l = ledgerOf(s);
  if (!text(input.accountId)) fail("Choose an account", "account");
  if (!text(input.amount)) fail("Enter an amount", "amount");
  const accountId = uuid(input.accountId);
  const date = instant(input.date);
  const a = l.accountById.get(accountId);
  if (!a?.manual) fail("Choose one of your cash accounts");
  const amount = parseAmount(text(input.amount), a!.body.currency);
  if (!amount) fail("Enter an amount", "amount");
  const id = input.id ?? newId();
  const t = put(
    "transaction",
    {
      externalId: `manual:${id}`,
      date: date.toISOString(),
      amount,
      currency: a!.body.currency,
      originalAmount: null,
      originalCurrency: null,
      description: text(input.description) || null,
      mcc: null,
      category: text(input.category) || null,
      status: "booked",
      commission: null,
      edit: null,
    },
    { id, parentId: a!.id },
  );
  return change([t], [], "Added", id);
}

export function deleteManualTransaction(s: Source, input: { id: unknown }): Change {
  const t = ledgerOf(s).txById.get(uuid(input.id));
  if (!t) return none("Deleted");
  if (!isCashEntry(t)) fail("Only cash entries can be deleted");
  return change([], [t.id], "Deleted");
}
