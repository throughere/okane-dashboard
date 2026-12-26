import type { Store } from "#lib/engine/model.ts";
import type { Tx } from "#lib/engine/ledger.ts";
import { isMirror } from "#lib/engine/mirrors.ts";
import type { Transaction } from "./accounts.ts";
import { OWN_IN, OWN_OUT } from "./mirrors.ts";
import { Draft, type Plan } from "./plan.ts";
import { countRows, ledgerRows, type PreviewCounts, type PreviewRow } from "./preview.ts";

export type UndoneAccount = {
  id: string;
  title: string;
  currency: number;
  rows: PreviewRow[];
  counts: PreviewCounts;
  before: number;
  after: number | null;
};

export type UndoPlan = { at: string; plan: Plan; accounts: UndoneAccount[]; removed: number; changed: number };

const PAUSE = 10_000;

const latest = (times: string[]) => times.reduce<string | null>((a, b) => (a && a > b ? a : b), null);

function importTimes(transactions: Transaction[]) {
  const times = new Map<string, string>();
  let saved = { at: "", last: Infinity };
  const unmarked = transactions.filter((t) => !t.body.importedAt).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  for (const t of unmarked) {
    const last = Date.parse(t.createdAt);
    saved = { at: saved.at && saved.last - last <= PAUSE ? saved.at : t.createdAt, last };
    times.set(t.id, saved.at);
  }
  for (const t of transactions) if (t.body.importedAt) times.set(t.id, t.body.importedAt);
  return times;
}

const changedByHand = ({ body: { edit } }: Transaction) =>
  Object.entries(edit ?? {}).some(([key, v]) => v != null && !(key === "category" && (v === OWN_IN || v === OWN_OUT)));

const balanceOf = (txs: Tx[]) => txs.reduce((sum, t) => sum + (t.moved ? t.amount : 0), 0);

export function planUndo(store: Store, connectionId: string): UndoPlan | null {
  const draft = new Draft(store);
  const conn = draft.get("connection", connectionId);
  if (!conn) return null;
  const stored = draft
    .children("account", connectionId)
    .filter((a) => !isMirror(a.body.externalId))
    .map((account) => ({ account, all: draft.children("transaction", account.id) }));
  const times = importTimes(stored.flatMap(({ all }) => all.filter((t) => !t.body.externalId.startsWith("manual:"))));
  const at = latest([...times.values()]);
  if (!at) return null;
  const before = latest([...times.values()].filter((t) => t !== at));

  const accounts: UndoneAccount[] = [];
  let changed = 0;
  for (const { account, all } of stored) {
    const undone = new Set(all.filter((t) => times.get(t.id) === at).map((t) => t.id));
    const kept = all.filter((t) => !undone.has(t.id));
    if (undone.size) {
      const txs = ledgerRows(store, [conn], account, all);
      const rows = txs.filter((t) => undone.has(t.id)).map((tx) => ({ tx, status: "missing" as const }));
      changed += all.filter((t) => undone.has(t.id) && changedByHand(t)).length;
      accounts.push({
        id: account.id,
        title: account.body.title ?? account.body.externalId,
        currency: account.body.currency,
        rows,
        counts: countRows(rows),
        before: balanceOf(txs),
        after: kept.length ? balanceOf(txs.filter((t) => !undone.has(t.id))) : null,
      });
    }
    if (undone.size && !kept.length) {
      draft.remove(account.id);
      continue;
    }
    for (const id of undone) draft.remove(id);
    const { lastSyncedAt } = account.body;
    if (!lastSyncedAt || (before && lastSyncedAt <= before)) continue;
    const { parentId, refId, ext, body } = account;
    draft.put("account", { id: account.id, parentId, refId, ext, body: { ...body, lastSyncedAt: latest(kept.flatMap((t) => times.get(t.id) ?? [])) } });
  }
  draft.put("connection", { id: conn.id, parentId: null, ext: null, body: { ...conn.body, lastSyncedAt: before } });
  accounts.sort((a, b) => b.rows.length - a.rows.length);
  return { at, plan: draft.flush(), accounts, removed: accounts.reduce((n, a) => n + a.rows.length, 0), changed };
}
