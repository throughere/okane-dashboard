import type { Bodies, Doc, Store } from "#lib/engine/model.ts";
import { buildLedger, type Tx } from "#lib/engine/ledger.ts";
import type { Account, Transaction } from "./accounts.ts";

export type PreviewStatus = "new" | "existing" | "edited" | "missing";

export type PreviewSource = { provider: string; label: string };

export type PreviewRow = { status: PreviewStatus; tx: Tx; was?: Tx; from?: PreviewSource | null };

export type PreviewCounts = Record<PreviewStatus, number>;

export function countRows(rows: { status: PreviewStatus }[]): PreviewCounts {
  const counts: PreviewCounts = { new: 0, existing: 0, edited: 0, missing: 0 };
  for (const r of rows) counts[r.status]++;
  return counts;
}

export function ledgerRows(store: Store, connection: Doc<Bodies["connection"]>[], account: Account, transaction: Transaction[]): Tx[] {
  const { category, group, rule } = store.docs;
  const { txs } = buildLedger({ rates: [], docs: { connection, account: [account], category, group, rule, transaction } });
  return txs.sort((a, b) => b.at - a.at);
}
