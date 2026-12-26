import type { Bodies, Doc, Store } from "#lib/engine/model.ts";
import type { Tx } from "#lib/engine/ledger.ts";
import { pgStamp } from "#lib/engine/clock.ts";
import { currencyAlpha } from "#lib/currency.ts";
import { ensureAccount, sameName, type Account, type Transaction } from "./accounts.ts";
import { Draft, iso, type Plan } from "./plan.ts";
import { OWN_IN, OWN_OUT } from "./mirrors.ts";
import { countRows, ledgerRows, type PreviewCounts, type PreviewRow, type PreviewStatus } from "./preview.ts";
import { parseAirBank } from "./air-bank.ts";
import { parseCeskaSporitelna } from "./ceska-sporitelna.ts";
import { parseMonobank } from "./monobank.ts";
import { parseOtp } from "./otp.ts";
import { parsePrivatbank } from "./privatbank.ts";
import { parseRevolut } from "./revolut.ts";
import type { FileInput, Statement, StatementRow } from "./types.ts";

type Bank = { format: "CSV" | "Excel" | "PDF"; parse: (file: FileInput) => Promise<Statement[]> };

const BANKS: Record<string, Bank> = {
  monobank: { format: "CSV", parse: parseMonobank },
  privatbank: { format: "Excel", parse: parsePrivatbank },
  otp: { format: "Excel", parse: parseOtp },
  "ceska-sporitelna": { format: "CSV", parse: parseCeskaSporitelna },
  "air-bank": { format: "PDF", parse: parseAirBank },
  revolut: { format: "CSV", parse: parseRevolut },
};

export const statementFormat = (provider: string) => BANKS[provider]?.format ?? null;

export async function readStatements(provider: string, file: FileInput): Promise<Statement[]> {
  const bank = BANKS[provider];
  if (!bank) throw new Error("Choose a bank");
  return bank.parse(file);
}

export type ImportTarget = { accountId: string } | { newAccount: string };

export type AccountDraft = { id: string; title: string; currency: number };

export type ImportFile = { statement: Statement; target: ImportTarget };

export type AccountPreview = {
  id: string;
  title: string;
  currency: number;
  isNew: boolean;
  rows: PreviewRow[];
  counts: PreviewCounts;
};

export type ImportPlan = { plan: Plan; accounts: AccountPreview[]; added: number; removed: number; renamed: number };

const keyOf = (at: number, amount: number | bigint) => `${pgStamp(at).slice(0, 19)} ${amount}`;

async function idOf(provider: string, key: string, n: number) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${key} ${n}`));
  return `${provider}:${Array.from(new Uint8Array(digest, 0, 16), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const isEdited = ({ body: { edit } }: Transaction) =>
  !!edit && (edit.amount != null || edit.date != null || edit.description != null || !!edit.note || !!edit.excluded);

const bodyOf = (r: StatementRow, currency: number, externalId: string, importedAt?: string): Bodies["transaction"] => ({
  externalId,
  date: iso(r.date),
  amount: Number(r.amount),
  currency,
  originalAmount: r.originalAmount == null ? null : Number(r.originalAmount),
  originalCurrency: r.originalCurrency,
  description: r.description,
  mcc: r.mcc,
  category: r.category,
  status: "booked",
  commission: r.commission == null ? null : Number(r.commission),
  edit: r.ownTransfer ? { category: r.amount < 0n ? OWN_OUT : OWN_IN } : null,
  ...(importedAt && { importedAt }),
});

export function previewStatements(store: Store, connectionId: string, statements: Statement[]): Tx[] {
  const connection = store.docs.connection?.find((c) => c.id === connectionId);
  if (!connection) return [];
  const doc = <T>(id: string, parentId: string, body: T): Doc<T> =>
    ({ id, parentId, refId: null, ext: null, v: 1, body, createdAt: connection.createdAt, updatedAt: connection.createdAt });
  const account = doc("unassigned", connectionId, { externalId: "unassigned", type: "CARD", title: null, currency: statements[0]?.currency ?? 0 });
  const rows = statements.flatMap(({ currency, rows }, f) =>
    rows.map((r, n) => doc(`${f}:${n}`, account.id, bodyOf(r, currency, `${f}:${n}`))));
  return ledgerRows(store, [connection], account, rows);
}

export async function planImport(
  store: Store,
  connectionId: string,
  files: ImportFile[],
  opts: { accounts?: AccountDraft[]; removeMissing?: string[]; now?: Date } = {},
): Promise<ImportPlan> {
  const importedAt = iso(opts.now ?? new Date());
  const draft = new Draft(store);
  const conn = draft.get("connection", connectionId);
  if (!conn) throw new Error("Connection not found");
  const { provider } = conn.body;

  const fresh = new Map<string, AccountDraft>();
  const named = new Set<string>();
  let renamed = 0;
  for (const a of opts.accounts ?? []) {
    const stored = draft.get("account", a.id);
    const title = a.title.trim();
    if (!stored) fresh.set(a.id, a);
    else if (title && stored.parentId === connectionId && title !== (stored.body.title ?? stored.body.externalId)) {
      draft.put("account", { id: a.id, parentId: connectionId, refId: stored.refId, ext: stored.ext, body: { ...stored.body, title } });
      named.add(a.id);
      renamed++;
    }
  }

  const groups = new Map<string, { account: Account; isNew: boolean; statements: Statement[] }>();
  for (const { statement, target } of files) {
    const { currency } = statement;
    const planned = "accountId" in target ? fresh.get(target.accountId) : undefined;
    const title = ("newAccount" in target ? target.newAccount : planned?.title ?? "").trim();
    const key = "accountId" in target ? target.accountId : `new ${currency} ${title}`;
    let group = groups.get(key);
    if (!group && "accountId" in target && !planned) {
      const account = draft.get("account", target.accountId);
      if (!account || account.parentId !== connectionId) throw new Error("Choose an account");
      group = { account, isNew: false, statements: [] };
    } else if (!group) {
      if (!title) throw new Error("Enter a name");
      const externalId = `${provider}-${crypto.randomUUID().slice(0, 8)}`;
      group = { account: ensureAccount(draft, connectionId, { externalId, type: "CARD", title, currency: planned?.currency ?? currency }, planned?.id), isNew: true, statements: [] };
      named.add(group.account.id);
    }
    if (group.account.body.currency !== currency) {
      throw new Error(`This statement is in ${currencyAlpha(currency)}. Choose another account.`);
    }
    group.statements.push(statement);
    groups.set(key, group);
  }

  const own = draft.children("account", connectionId);
  for (const { id, body: { title } } of own) {
    if (named.has(id) && own.some((o) => o.id !== id && sameName(o.body.title ?? o.body.externalId, title!))) throw new Error(`“${title}” already exists`);
  }

  const accounts: AccountPreview[] = [];
  let removed = 0;
  for (const { account, isNew, statements } of groups.values()) {
    const { currency } = account.body;
    const stored = draft.children("transaction", account.id);
    const used = new Set(stored.map((t) => t.body.externalId));
    const slots = new Map<string, (Transaction | null)[]>();
    for (const t of stored) {
      const key = keyOf(Date.parse(t.body.date), t.body.amount);
      slots.set(key, [...(slots.get(key) ?? []), t]);
    }

    const statuses = new Map<string, PreviewStatus>();
    const shown: Transaction[] = [];
    const show = (t: Transaction, status: PreviewStatus) => {
      statuses.set(t.id, status);
      shown.push(t);
    };
    const found = new Set<string>();
    for (const statement of statements) {
      const seen = new Map<string, number>();
      for (const r of statement.rows) {
        const key = keyOf(r.date.getTime(), r.amount);
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        const slot = slots.get(key) ?? [];
        if (n < slot.length) {
          const t = slot[n];
          if (t && !found.has(t.id)) {
            found.add(t.id);
            show(t, isEdited(t) ? "edited" : "existing");
          }
          continue;
        }
        slots.set(key, [...slot, null]);

        let tries = n;
        let externalId = await idOf(provider, key, tries);
        while (used.has(externalId)) externalId = await idOf(provider, key, ++tries);
        used.add(externalId);
        const body = bodyOf(r, currency, externalId, importedAt);
        const id = draft.put("transaction", { parentId: account.id, ext: externalId, body });
        draft.put("raw", { parentId: id, ext: null, body: { payload: r.raw, fetchedAt: importedAt } });
        show(draft.get("transaction", id)!, "new");
      }
    }

    const periods = statements.map(({ rows }) => {
      const stamps = rows.map((r) => pgStamp(r.date.getTime()).slice(0, 19)).sort();
      return [stamps[0], stamps[stamps.length - 1]];
    });
    for (const t of stored) {
      const stamp = pgStamp(Date.parse(t.body.date)).slice(0, 19);
      if (found.has(t.id) || t.body.status === "information" || !periods.some(([from, to]) => stamp >= from && stamp <= to)) continue;
      show(t, "missing");
      if (!opts.removeMissing?.includes(account.id)) continue;
      draft.remove(t.id);
      removed++;
    }

    const rows = ledgerRows(store, [conn], account, shown).map((tx) => ({ tx, status: statuses.get(tx.id)! }));

    accounts.push({ id: account.id, title: account.body.title ?? account.body.externalId, currency, isNew, rows, counts: countRows(rows) });
    draft.put("account", { id: account.id, parentId: connectionId, refId: account.refId, ext: account.ext, body: { ...account.body, lastSyncedAt: importedAt } });
  }

  draft.put("connection", { id: conn.id, parentId: null, ext: null, body: { ...conn.body, lastSyncedAt: importedAt } });
  return { plan: draft.flush(), accounts, added: accounts.reduce((n, a) => n + a.counts.new, 0), removed, renamed };
}
