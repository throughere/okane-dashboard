import type { Ledger } from "./ledger.ts";
import { isMirror } from "./mirrors.ts";

export const STATUSES = ["booked", "pending", "information"];

export const MANUAL_PROVIDER = "manual";

export function listTransactions(l: Ledger) {
  return l.txs
    .slice()
    .sort((a, b) => b.at - a.at)
    .map((t) => {
      const b = t.doc.body;
      return {
        id: t.id,
        date: new Date(t.at).toISOString(),
        day: t.day,
        moved: t.moved,
        amount: t.amount,
        description: t.description,
        category: t.category,
        status: t.status,
        excluded: t.excluded,
        currency: t.currency,
        originalAmount: b.originalAmount ?? null,
        originalCurrency: b.originalCurrency ?? null,
        mcc: b.mcc ?? null,
        commission: b.commission ?? null,
        note: b.edit?.note ?? null,
        edited: t.edited,
        ruled: t.rule != null,
        provider: t.provider,
        connection: t.account.connection.body.label,
        account: t.account.label,
        accountId: t.account.id,
        importedAmount: b.amount,
        importedDescription: b.description,
      };
    });
}

export function manualAccounts(l: Ledger) {
  return l.accounts
    .filter((a) => a.manual)
    .sort((a, b) => Number(isMirror(a.body.externalId)) - Number(isMirror(b.body.externalId)))
    .map((a) => ({ id: a.id, title: a.body.title, externalId: a.body.externalId, currency: a.body.currency }));
}

export function cashConnection(l: Ledger) {
  return l.connections.find((c) => c.body.provider === MANUAL_PROVIDER) ?? null;
}
