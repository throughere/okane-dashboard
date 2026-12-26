import { execSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { currencyAlpha, currencyCode, fromMinor, UAH } from "#lib/currency.ts";
import {
  aggregate, categoryTree, crossRate, isGroupKey, pages, pgStamp, prettyKey, totals, where,
  type Filters, type GroupKey, type Ledger, type Tx,
} from "#lib/engine/index.ts";
import { deviceNow } from "#lib/time.ts";
import type { FilterCond } from "#lib/filters.ts";
import { FIELDS, OPS } from "#lib/rules/match.ts";
import {
  applyRules, clearOverride, CommandError, createCashAccount, createCategory, createConnection, createGroup,
  createManualTransaction, createRule, deleteAccount, deleteCategory, deleteConnection, deleteGroup, deleteRule,
  ensureCashConnection, moveCategory, previewRule, renameAccount, renameCategory, renameConnection, saveOverride,
  toggleRule, updateGroup, type Change,
} from "#lib/client/commands/index.ts";
import {
  describeMirror, emptyPlan, planImport, planMirrors, readStatements, type MirrorName, type Statement,
} from "#lib/bank/index.ts";
import { b64u, handoffKeys, openHandoff, wipe } from "#lib/crypto/index.ts";
import { createApi } from "#lib/client/api.ts";
import { askPassword, main, signIn, tokenLogout, tokenSession, UsageError, type Session } from "./_cli.ts";

const ME = process.env.OKANE_CLI_NAME || "bun run okane";
const SITE = process.env.OKANE_CLI_SITE || "http://localhost:5174";

const HELP = `okane: the Okane website from the command line

usage: ${ME} <command> [options]

Account
  login [--url <url>] [--no-browser]
                                 sign in by allowing this computer in the browser; it stays signed in
                                 for 30 days and never sees your password
  login --email <email> [--password-command <cmd>]
                                 sign in with the password instead, asked each time or read from the command
  logout                         sign this computer out and forget the saved login
  status                         who you are signed in as and what is there

Reading
  overview [--currency USD]      accounts, balances, this and last month, uncategorised count
  accounts                       accounts with balance, transactions and last activity
  connections                    banks and where their transactions come from
  tx [filters] [--min N] [--max N] [--all] [--limit 50] [--offset 0]
                                 transactions, newest first (--all includes hidden ones)
  tx show <id>                   one transaction with the bank's original values
  summary <by> [filters] [--currency UAH] [--limit 30]
                                 income, spending and net per group, converted at each day's rate
                                 <by>: month year weekday day category categoryGroup payee
                                       account provider mcc currency
  categories                     groups and categories with how often they are used
  rules                          rules in priority order with how many transactions each sets
  rates <CUR> [--to UAH] [--date YYYY-MM-DD] [--amount N]
                                 official NBU rate, optionally converting an amount
  rates refresh                  fetch the latest rates

Changing (add --dry to see the change without saving)
  tx set <id> [--category C] [--payee P] [--note N] [--hidden yes|no] [--amount N] [--date D]
  tx revert <id>                 back to the bank's values
  tx add --account <cash account> --amount -120.50 [--date D] [--payee P] [--category C]
  categories add <name> [--group G]
  categories rename <from> <to>  renaming onto an existing category merges them
  categories move <name> [--group G]   no --group leaves it ungrouped
  categories delete <name> --yes
  groups add <name> [--kind expense|income|transfer]
  groups rename <name> <new name> [--kind K]
  groups delete <name> --yes
  rules add --name N --when "<field> <op> <value>" [--when ...] [--any]
            [--category C] [--rename D] [--hide] [--priority 100]
  rules preview --when "<field> <op> <value>" [--when ...] [--any]
  rules enable|disable <id>
  rules delete <id> --yes
  accounts rename <account> <name>
  accounts add-cash <name> [--currency UAH]
  accounts delete <account> --yes
  connections add <bank> [--label L]   banks: ${pages.PROVIDERS.map((p) => p.id).join(", ")}
  connections rename <connection> <name>
  connections delete <connection> --yes
  import <file> [<file>...] --connection <connection> [--part <card or currency>]
         [--account <account> | --new-account <name>]
                                 statements the bank's app exports; say which account. A file with
                                 several cards or currencies is imported one --part at a time
  mirrors [jars|deposits|bonds|revolut...]   update jars, deposits, bonds and Revolut investments

Filters: --from YYYY-MM-DD --to YYYY-MM-DD --search <text in description> --category <name> --uncategorised
         --account <account> --direction in|out
Rule fields: ${FIELDS.map((f) => f.id).join(", ")}
Rule ops:    ${OPS.map((o) => o.id).join(", ")}
Accounts and connections can be given by id or by name.

Output is a table; add --json for JSON. Amounts are in the account's currency, negative = money out;
dates are in the account owner's time zone.

Environment: OKANE_URL, OKANE_EMAIL, OKANE_PASSWORD or OKANE_PASSWORD_COMMAND override the saved login
and sign in with the password.
Exit codes: 0 done, 1 error, 2 bad usage, 3 an import needs --part or --account (the choices are printed).`;

type Config = { url?: string; email?: string; passwordCommand?: string; token?: string; key?: string };

const configFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "okane", "config.json");

function readConfig(): Config {
  try {
    const c = JSON.parse(readFileSync(configFile(), "utf8"));
    return c && typeof c === "object" ? (c as Config) : {};
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Cannot read ${configFile()}: ${e instanceof Error ? e.message : e}`);
  }
}

function writeConfig(c: Config) {
  const file = configFile();
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

const trimUrl = (u: string) => u.trim().replace(/\/+$/, "");

function settings(over: { url?: string; email?: string } = {}) {
  const c = readConfig();
  const url = trimUrl(over.url ?? process.env.OKANE_URL ?? c.url ?? SITE);
  const email = over.email ?? process.env.OKANE_EMAIL ?? c.email;
  const passwordCommand = process.env.OKANE_PASSWORD_COMMAND ?? c.passwordCommand;
  return { url, email, passwordCommand };
}

async function password(email: string, command: string | undefined): Promise<string> {
  if (process.env.OKANE_PASSWORD) return process.env.OKANE_PASSWORD;
  if (command) {
    const out = execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).replace(/\r?\n$/, "");
    if (!out) throw new Error(`The password command printed nothing: ${command}`);
    return out;
  }
  return askPassword(email);
}

const AGAIN = `Run: ${ME} login`;

const usePassword = (over: { email?: string }) =>
  Boolean(over.email || process.env.OKANE_PASSWORD || process.env.OKANE_PASSWORD_COMMAND || process.env.OKANE_EMAIL);

async function open(over: { url?: string; email?: string } = {}): Promise<Session> {
  const c = readConfig();
  const { url, email, passwordCommand } = settings(over);
  if (c.token && !usePassword(over) && trimUrl(c.url ?? SITE) === url)
    return tokenSession({ base: url, token: c.token, secret: c.key ?? null, quiet: true, again: AGAIN });
  if (!email) throw new UsageError(`Not logged in. ${AGAIN}`);
  return signIn(email, { base: url, password: await password(email, passwordCommand), quiet: true });
}

const fail = (msg: string): never => {
  throw new CommandError(msg);
};

const money = (minor: number | null, currency: number) => (minor == null ? null : fromMinor(minor, currency));
const fmt = (n: number | null | undefined, currency?: number) =>
  n == null ? "—" : `${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency != null ? ` ${currencyAlpha(currency)}` : ""}`;

function table(rows: Record<string, unknown>[], cols?: string[]) {
  if (!rows.length) return "(none)";
  const keys = cols ?? Object.keys(rows[0]);
  const cell = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "boolean" ? (v ? "yes" : "") : String(v));
  const numeric = keys.map((k) => rows.every((r) => r[k] == null || typeof r[k] === "number"));
  const width = keys.map((k, i) => Math.min(48, Math.max(k.length, ...rows.map((r) => cell(r[keys[i]]).length))));
  const clip = (s: string, w: number) => (s.length > w ? `${s.slice(0, w - 1)}…` : s);
  const line = (vals: string[]) =>
    vals.map((v, i) => (numeric[i] ? clip(v, width[i]).padStart(width[i]) : clip(v, width[i]).padEnd(width[i]))).join("  ").trimEnd();
  return [line(keys), line(keys.map((_, i) => "─".repeat(width[i]))), ...rows.map((r) => line(keys.map((k) => cell(r[k]))))].join("\n");
}

const day = (v: string | undefined, name: string) => {
  if (v !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new UsageError(`--${name} must be YYYY-MM-DD`);
  return v;
};

function accountIds(l: Ledger, ref: string): string[] {
  const byId = l.accountById.get(ref);
  if (byId) return [byId.id];
  const name = ref.trim().toLowerCase();
  const hits = l.accounts.filter((a) => a.label.toLowerCase() === name || `${a.label} ${currencyAlpha(a.body.currency)}`.toLowerCase() === name);
  if (!hits.length) fail(`No account “${ref}”. See: ${ME} accounts`);
  return hits.map((a) => a.id);
}

function oneAccount(l: Ledger, ref: string) {
  const ids = accountIds(l, ref);
  if (ids.length > 1) {
    fail(`“${ref}” matches ${ids.length} accounts; use the id or add the currency, e.g. "${l.accountById.get(ids[0])!.label} ${currencyAlpha(l.accountById.get(ids[0])!.body.currency)}"`);
  }
  return l.accountById.get(ids[0])!;
}

function connectionOf(l: Ledger, ref: string) {
  const name = ref.trim().toLowerCase();
  const hits = l.connections.filter((c) => c.id === ref || c.body.label.toLowerCase() === name || c.body.provider === name);
  if (!hits.length) fail(`No connection “${ref}”. See: ${ME} connections`);
  if (hits.length > 1) fail(`“${ref}” matches ${hits.length} connections; use the id`);
  return hits[0];
}

function categoryOf(l: Ledger, name: string) {
  return l.categories.find((c) => c.body.name === name) ?? l.categories.find((c) => c.body.name.toLowerCase() === name.toLowerCase()) ?? fail(`No category “${name}”. See: ${ME} categories`);
}

function groupOf(l: Ledger, name: string) {
  return l.groups.find((g) => g.body.name.toLowerCase() === name.trim().toLowerCase()) ?? fail(`No category group “${name}”`);
}

function txOf(l: Ledger, id: string) {
  return l.txById.get(id) ?? fail(`No transaction ${id}`);
}

function currencyOf(alpha: string | undefined, fallback = UAH): number {
  if (!alpha) return fallback;
  return currencyCode(alpha.trim().toUpperCase()) ?? fail(`Unknown currency ${alpha}`);
}

const FILTERS = {
  from: { type: "string" },
  to: { type: "string" },
  search: { type: "string" },
  category: { type: "string" },
  account: { type: "string" },
  direction: { type: "string" },
  uncategorised: { type: "boolean" },
} as const;

type FilterValues = {
  from?: string; to?: string; search?: string; category?: string; account?: string; direction?: string; uncategorised?: boolean;
};

function filtersOf(l: Ledger, v: FilterValues, convertTo?: number): Filters {
  if (v.direction && v.direction !== "in" && v.direction !== "out") throw new UsageError("--direction must be in or out");
  if (v.uncategorised && v.category) throw new UsageError("Give --category or --uncategorised, not both");
  const include: FilterCond[] = [];
  const category = v.uncategorised ? "" : v.category;
  if (category !== undefined) include.push({ field: "category", values: [category] });
  if (v.account) include.push({ field: "account", values: accountIds(l, v.account) });
  return {
    from: day(v.from, "from"), to: day(v.to, "to"), search: v.search || null,
    direction: (v.direction as "in" | "out" | undefined) ?? "all", include, convertTo,
  };
}

const txRow = (t: Tx) => {
  const b = t.doc.body;
  return {
    id: t.id,
    date: pgStamp(t.at).slice(0, 16),
    account: `${t.account.label} ${currencyAlpha(t.account.body.currency)}`,
    amount: money(t.amount, t.currency),
    currency: currencyAlpha(t.currency),
    original: b.originalCurrency != null && b.originalAmount != null ? `${fromMinor(b.originalAmount, b.originalCurrency)} ${currencyAlpha(b.originalCurrency)}` : null,
    payee: t.description,
    category: t.category || null,
    note: b.edit?.note ?? null,
    status: t.status,
    hidden: t.excluded,
  };
};

type Out = { json: unknown; text: string };

async function write(s: Session, c: Change, dry: boolean): Promise<string> {
  const plan = { puts: c.puts, deletes: c.deletes };
  if (emptyPlan(plan)) return c.message ?? "Nothing to change";
  if (dry) return `${c.message ?? "Would save"} (dry run, would write: ${s.summary(plan)})`;
  await s.commit(c);
  return c.message ?? "Saved";
}

const said = (message: string, extra: Record<string, unknown> = {}): Out => ({ json: { message, ...extra }, text: message });

const yesNo = (v: string | undefined, name: string) => {
  if (v === undefined) return undefined;
  if (/^(yes|true|1|on)$/i.test(v)) return true;
  if (/^(no|false|0|off)$/i.test(v)) return false;
  throw new UsageError(`--${name} must be yes or no`);
};

const fieldId = (name: string) => (name === "payee" ? "description" : name);
const fieldName = (id: string) => (id === "description" ? "payee" : id);

function conditionsOf(whens: string[] | undefined) {
  if (!whens?.length) throw new UsageError(`Give at least one --when "<field> <op> <value>", e.g. --when "payee contains silpo"`);
  return whens.map((w) => {
    const m = /^\s*(\S+)\s+(\S+)\s*(.*)$/.exec(w);
    if (!m) throw new UsageError(`Cannot read --when "${w}"; use "<field> <op> <value>"`);
    const [, name, op, value] = m;
    const field = fieldId(name);
    if (!FIELDS.some((f) => f.id === field)) throw new UsageError(`Unknown rule field ${name}; fields: ${FIELDS.map((f) => fieldName(f.id)).join(", ")}`);
    if (!OPS.some((o) => o.id === op)) throw new UsageError(`Unknown rule op ${op}; ops: ${OPS.map((o) => o.id).join(", ")}`);
    return { field, op, value: value.replace(/^"(.*)"$/, "$1") };
  });
}

type Command = {
  options?: NonNullable<Parameters<typeof parseArgs>[0]>["options"];
  args?: number;
  writes?: boolean;
  run: (o: { s: Session; values: Record<string, any>; positionals: string[]; dry: boolean }) => Promise<Out> | Out;
};

const ALIASES: Record<string, string> = { transactions: "tx", group: "groups", category: "categories", rule: "rules", account: "accounts", connection: "connections" };

const COMMANDS: Record<string, Command> = {
  overview: {
    options: { currency: { type: "string" } },
    run: ({ s, values }) => {
      const l = s.ledger;
      const to = currencyOf(values.currency);
      const month = l.today.slice(0, 7);
      const prev = new Date(`${month}-01T00:00:00Z`);
      prev.setUTCMonth(prev.getUTCMonth() - 1);
      const sum = (m: string) => {
        const [y, mo] = m.split("-").map(Number);
        const [r] = totals(l, { from: `${m}-01`, to: new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10), convertTo: to });
        return { month: m, income: money(r?.income ?? 0, to), spending: money(r?.expense ?? 0, to), net: money(r?.net ?? 0, to), transactions: r?.count ?? 0 };
      };
      const months = [sum(month), sum(prev.toISOString().slice(0, 7))];
      const days = l.txs.map((t) => t.day).sort();
      const accounts = accountRows(l);
      const json = {
        user: s.email, site: s.base, encryption: s.mode, today: l.today, transactions: l.txs.length,
        range: days.length ? { from: days[0], to: days.at(-1) } : null,
        uncategorised: l.txs.filter((t) => !t.categoryKey && t.counts).length,
        currency: currencyAlpha(to), months, accounts,
      };
      const text = [
        `${s.email} on ${s.base} · ${s.mode === "standard" ? "standard" : "encrypted"} · ${l.txs.length.toLocaleString("en-GB")} transactions${days.length ? ` from ${days[0]} to ${days.at(-1)}` : ""} · ${json.uncategorised} uncategorised`,
        "",
        table(months.map((m) => ({ ...m, currency: currencyAlpha(to) }))),
        "",
        table(accounts, ["name", "currency", "balance", "transactions", "last", "connection", "id"]),
      ].join("\n");
      return { json, text };
    },
  },

  accounts: {
    run: ({ s }) => {
      const rows = accountRows(s.ledger);
      return { json: rows, text: table(rows, ["name", "currency", "balance", "transactions", "last", "connection", "id"]) };
    },
  },
  "accounts rename": {
    args: 2, writes: true,
    run: async ({ s, positionals: [ref, title], dry }) => said(await write(s, renameAccount(s.ledger, { id: oneAccount(s.ledger, ref).id, title }), dry)),
  },
  "accounts add-cash": {
    args: 1, writes: true, options: { currency: { type: "string" } },
    run: async ({ s, values, positionals: [title], dry }) => {
      let cash = s.ledger.connections.find((c) => c.body.provider === "manual");
      if (!cash) {
        const made = ensureCashConnection(s.ledger);
        if (dry) return said(`Would create the cash connection and a ${currencyAlpha(currencyOf(values.currency))} account “${title}” (dry run)`);
        await s.commit(made);
        cash = s.ledger.connections.find((c) => c.body.provider === "manual")!;
      }
      return said(await write(s, createCashAccount(s.ledger, { connectionId: cash.id, title, currency: String(currencyOf(values.currency)) }), dry));
    },
  },
  "accounts delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const a = oneAccount(s.ledger, ref);
      const n = s.ledger.txs.filter((t) => t.account.id === a.id).length;
      if (!values.yes && !dry) fail(`Deleting “${a.label}” removes ${n} transactions. Add --yes to confirm.`);
      return said(await write(s, deleteAccount(s.ledger, { id: a.id }), dry));
    },
  },

  connections: {
    run: ({ s }) => {
      const rows = pages.connections(s.ledger).connections.map((c) => ({
        name: c.label, bank: c.provider, accounts: c.accounts.length, transactions: c.transactions,
        currencies: c.currencies.map(currencyAlpha).join(" "), latest: c.lastAt?.slice(0, 10) ?? null,
        imported: c.importedAt?.slice(0, 16).replace("T", " ") ?? null, id: c.id,
      }));
      return { json: rows, text: table(rows) };
    },
  },
  "connections add": {
    args: 1, writes: true, options: { label: { type: "string" } },
    run: async ({ s, values, positionals: [bank], dry }) => said(await write(s, createConnection(s.ledger, { provider: bank, label: values.label }), dry)),
  },
  "connections rename": {
    args: 2, writes: true,
    run: async ({ s, positionals: [ref, label], dry }) => said(await write(s, renameConnection(s.ledger, { id: connectionOf(s.ledger, ref).id, label }), dry)),
  },
  "connections delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const c = connectionOf(s.ledger, ref);
      const n = s.ledger.txs.filter((t) => t.account.connection.id === c.id).length;
      if (!values.yes && !dry) fail(`Deleting “${c.body.label}” removes its accounts and ${n} transactions. Add --yes to confirm.`);
      return said(await write(s, deleteConnection(s.ledger, { id: c.id }), dry));
    },
  },

  tx: {
    options: {
      ...FILTERS, min: { type: "string" }, max: { type: "string" }, all: { type: "boolean" },
      limit: { type: "string" }, offset: { type: "string" },
    },
    run: ({ s, values }) => {
      const l = s.ledger;
      const ok = where(filtersOf(l, values));
      const num = (v: string | undefined, name: string) => {
        if (v === undefined) return undefined;
        const n = Number(v);
        if (!Number.isFinite(n)) throw new UsageError(`--${name} must be a number`);
        return n;
      };
      const min = num(values.min, "min"), max = num(values.max, "max");
      const limit = num(values.limit, "limit") ?? 50, offset = num(values.offset, "offset") ?? 0;
      const size = (t: Tx) => Math.abs(fromMinor(t.amount, t.currency));
      const hits = l.txs
        .filter((t) => ok(t) && (values.all || !t.excluded))
        .filter((t) => (min == null || size(t) >= min) && (max == null || size(t) <= max))
        .sort((a, b) => b.at - a.at);
      const rows = hits.slice(offset, offset + limit).map(txRow);
      const more = hits.length - offset - rows.length;
      return {
        json: { total: hits.length, offset, returned: rows.length, items: rows },
        text: `${table(rows, ["date", "amount", "currency", "payee", "category", "account", "note", "id"])}\n${hits.length} matching${more > 0 ? `, ${more} more (--offset ${offset + rows.length})` : ""}`,
      };
    },
  },
  "tx show": {
    args: 1,
    run: ({ s, positionals: [id] }) => {
      const t = txOf(s.ledger, id);
      const b = t.doc.body;
      const json = {
        ...txRow(t),
        rule: t.rule?.ruleId ? s.ledger.rules.find((r) => r.id === t.rule!.ruleId)?.body.name ?? t.rule.ruleId : null,
        edited: t.edited,
        bank: { date: pgStamp(Date.parse(b.date)), amount: money(b.amount, b.currency), payee: b.description, category: b.category, mcc: b.mcc, status: b.status },
        edit: b.edit && Object.fromEntries(Object.entries(b.edit).map(([k, v]) => [fieldName(k), v])),
      };
      return { json, text: Object.entries(json).map(([k, v]) => `${k.padEnd(12)} ${v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : v}`).join("\n") };
    },
  },
  "tx set": {
    args: 1, writes: true,
    options: {
      category: { type: "string" }, payee: { type: "string" }, description: { type: "string" }, note: { type: "string" },
      hidden: { type: "string" }, amount: { type: "string" }, date: { type: "string" },
    },
    run: async ({ s, values, positionals: [id], dry }) => {
      const l = s.ledger;
      const t = txOf(l, id);
      if (values.category && !l.categoryByName.has(values.category)) {
        fail(`“${values.category}” is not a category. See: ${ME} categories, or add it: ${ME} categories add "${values.category}"`);
      }
      const msg = await write(s, saveOverride(l, {
        id: t.id,
        date: values.date ?? new Date(t.at).toISOString(),
        amount: values.amount ?? String(fromMinor(t.amount, t.currency)),
        description: values.payee ?? values.description ?? t.description ?? "",
        category: values.category ?? t.category ?? "",
        status: t.status,
        note: values.note ?? t.doc.body.edit?.note ?? "",
        excluded: yesNo(values.hidden, "hidden") ?? t.excluded,
      }), dry);
      const now = s.ledger.txById.get(t.id);
      return { json: { message: msg, transaction: now ? txRow(now) : null }, text: `${msg}${now && !dry ? `\n${table([txRow(now)], ["date", "amount", "payee", "category", "note", "hidden"])}` : ""}` };
    },
  },
  "tx revert": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, clearOverride(s.ledger, { id: txOf(s.ledger, id).id }), dry)),
  },
  "tx add": {
    writes: true,
    options: { account: { type: "string" }, amount: { type: "string" }, date: { type: "string" }, payee: { type: "string" }, description: { type: "string" }, category: { type: "string" } },
    run: async ({ s, values, dry }) => {
      if (!values.account || values.amount === undefined) throw new UsageError("tx add needs --account and --amount");
      const a = oneAccount(s.ledger, values.account);
      if (values.category && !s.ledger.categoryByName.has(values.category)) fail(`“${values.category}” is not a category`);
      return said(await write(s, createManualTransaction(s.ledger, {
        accountId: a.id, amount: values.amount, date: values.date ?? deviceNow(),
        description: values.payee ?? values.description, category: values.category,
      }), dry));
    },
  },

  summary: {
    args: 1,
    options: { ...FILTERS, currency: { type: "string" }, limit: { type: "string" } },
    run: ({ s, values, positionals: [name] }) => {
      const by = fieldId(name);
      if (!isGroupKey(by)) throw new UsageError(`Unknown group ${name}; one of: month year weekday day category categoryGroup payee account provider mcc currency`);
      const l = s.ledger;
      const to = currencyOf(values.currency);
      const time = ["month", "year", "weekday", "day"].includes(by);
      const rows = aggregate(l, by as GroupKey, filtersOf(l, values, to)).filter((r) => r.count);
      if (!time) rows.sort((a, b) => Math.abs(b.expense) + Math.abs(b.income) - (Math.abs(a.expense) + Math.abs(a.income)));
      const limit = Number(values.limit ?? 30);
      const shown = (time ? rows.slice(-limit) : rows.slice(0, limit)).map((r) => ({
        [fieldName(by)]: by === "account" || by === "description" ? r.key || "—" : prettyKey(by as GroupKey, r.key, "YYYY-MM-DD"),
        income: money(r.income, to), spending: money(r.expense, to), net: money(r.total, to), count: r.count,
        missingRates: r.missing || undefined,
      }));
      return {
        json: { currency: currencyAlpha(to), groups: rows.length, rows: shown },
        text: `${table(shown, [fieldName(by), "income", "spending", "net", "count"])}\n${currencyAlpha(to)} · ${shown.length} of ${rows.length} groups${shown.some((r) => r.missingRates) ? " · some rates missing: run rates refresh" : ""}`,
      };
    },
  },

  categories: {
    run: ({ s }) => {
      const t = categoryTree(s.ledger);
      const rows = [
        ...t.groups.flatMap((g) => g.categories.map((c) => ({ category: c.name, group: g.name, kind: g.kind, transactions: c.transactions, rules: c.rules }))),
        ...t.ungrouped.map((c) => ({ category: c.name, group: null, kind: null, transactions: c.transactions, rules: c.rules })),
      ];
      const json = { groups: t.groups.map((g) => ({ name: g.name, kind: g.kind, categories: g.categories.map((c) => c.name) })), categories: rows, notACategory: t.stray, uncategorised: t.uncategorised };
      const stray = t.stray.length ? `\nUsed by transactions but not a category: ${t.stray.map((x) => `${x.name} (${x.transactions})`).join(", ")}` : "";
      return { json, text: `${table(rows)}${stray}\nUncategorised: ${t.uncategorised}` };
    },
  },
  "categories add": {
    args: 1, writes: true, options: { group: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) =>
      said(await write(s, createCategory(s.ledger, { name, groupId: values.group ? groupOf(s.ledger, values.group).id : undefined }), dry)),
  },
  "categories rename": {
    args: 2, writes: true,
    run: async ({ s, positionals: [from, to], dry }) => said(await write(s, renameCategory(s.ledger, { from: categoryOf(s.ledger, from).body.name, to }), dry)),
  },
  "categories move": {
    args: 1, writes: true, options: { group: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) =>
      said(await write(s, moveCategory(s.ledger, { id: categoryOf(s.ledger, name).id, groupId: values.group ? groupOf(s.ledger, values.group).id : undefined }), dry)),
  },
  "categories delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [name], dry }) => {
      const c = categoryOf(s.ledger, name);
      if (!values.yes && !dry) fail(`Add --yes to delete “${c.body.name}”.`);
      return said(await write(s, deleteCategory(s.ledger, { id: c.id }), dry));
    },
  },

  groups: {
    run: ({ s }) => {
      const t = categoryTree(s.ledger);
      const rows = t.groups.map((g) => ({ group: g.name, kind: g.kind, categories: g.categories.length, transactions: g.categories.reduce((n, c) => n + c.transactions, 0) }));
      return { json: rows, text: table(rows) };
    },
  },
  "groups add": {
    args: 1, writes: true, options: { kind: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) => said(await write(s, createGroup(s.ledger, { name, kind: values.kind }), dry)),
  },
  "groups rename": {
    args: 2, writes: true, options: { kind: { type: "string" } },
    run: async ({ s, values, positionals: [name, next], dry }) => said(await write(s, updateGroup(s.ledger, { id: groupOf(s.ledger, name).id, name: next, kind: values.kind }), dry)),
  },
  "groups delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [name], dry }) => {
      const g = groupOf(s.ledger, name);
      if (!values.yes && !dry) fail(`Add --yes to delete the group “${g.body.name}”; its categories stay, ungrouped.`);
      return said(await write(s, deleteGroup(s.ledger, { id: g.id }), dry));
    },
  },

  rules: {
    run: ({ s }) => {
      const r = pages.rules(s.ledger);
      const rows = r.rules.map((x) => ({
        name: x.name, on: x.enabled, priority: x.priority,
        when: x.conditions.map((c) => `${fieldName(c.field)} ${c.op} ${c.value}`).join(x.match === "any" ? " OR " : " AND "),
        sets: [x.set_category && `category ${x.set_category}`, x.set_description && `payee ${x.set_description}`, x.set_excluded && "hidden"].filter(Boolean).join(", "),
        transactions: x.matched, id: x.id,
      }));
      return { json: { rules: rows, uncategorisedLeft: r.unmatched }, text: `${table(rows)}\nUncategorised after rules: ${r.unmatched}` };
    },
  },
  "rules add": {
    writes: true,
    options: {
      name: { type: "string" }, when: { type: "string", multiple: true }, any: { type: "boolean" }, category: { type: "string" },
      rename: { type: "string" }, hide: { type: "boolean" }, priority: { type: "string" },
    },
    run: async ({ s, values, dry }) => {
      if (!values.name) throw new UsageError("rules add needs --name");
      if (values.category && !s.ledger.categoryByName.has(values.category)) fail(`“${values.category}” is not a category`);
      return said(await write(s, createRule(s.ledger, {
        name: values.name, conditions: conditionsOf(values.when), match: values.any ? "any" : "all",
        setCategory: values.category, setDescription: values.rename, setExcluded: values.hide ? "true" : undefined, priority: values.priority,
      }), dry));
    },
  },
  "rules preview": {
    options: { when: { type: "string", multiple: true }, any: { type: "boolean" } },
    run: ({ s, values }) => {
      const p = previewRule(s.ledger, { conditions: conditionsOf(values.when), match: values.any ? "any" : "all" });
      const preview = p.preview.map((x) => ({ payee: x.description, amount: x.amount }));
      return { json: { ...p, preview }, text: `${p.previewCount} transactions match\n${table(preview)}` };
    },
  },
  "rules enable": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, toggleRule(s.ledger, { id, enabled: "true" }), dry)),
  },
  "rules disable": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, toggleRule(s.ledger, { id, enabled: "" }), dry)),
  },
  "rules delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [id], dry }) => {
      const r = s.ledger.rules.find((x) => x.id === id) ?? fail(`No rule ${id}`);
      if (!values.yes && !dry) fail(`Add --yes to delete the rule “${r.body.name}”.`);
      return said(await write(s, deleteRule(s.ledger, { id }), dry));
    },
  },
  "rules apply": {
    run: ({ s }) => said(applyRules(s.ledger).message ?? "Applied"),
  },

  rates: {
    args: 1,
    options: { to: { type: "string" }, date: { type: "string" }, amount: { type: "string" } },
    run: ({ s, values, positionals: [cur] }) => {
      const l = s.ledger;
      const from = currencyOf(cur), to = currencyOf(values.to);
      const on = day(values.date, "date") ?? l.today;
      const rate = crossRate(l.fx, from, to, on);
      if (rate == null) fail(`No rate for ${currencyAlpha(from)} → ${currencyAlpha(to)} on ${on}. Try: ${ME} rates refresh`);
      const amount = values.amount === undefined ? undefined : Number(values.amount);
      if (amount !== undefined && !Number.isFinite(amount)) throw new UsageError("--amount must be a number");
      const json = { date: on, from: currencyAlpha(from), to: currencyAlpha(to), rate: Number(rate.toPrecision(8)), converted: amount === undefined ? undefined : Number((amount * rate).toFixed(2)) };
      return { json, text: `${on}: 1 ${json.from} = ${json.rate} ${json.to}${amount === undefined ? "" : ` · ${amount} ${json.from} = ${fmt(json.converted!)} ${json.to}`}` };
    },
  },
  "rates refresh": {
    run: async ({ s }) => {
      const r = await s.api.rates.refresh();
      await s.reloadRates();
      return said(r.added ? `${r.added} new rates` : "Already up to date", { added: r.added });
    },
  },

  import: {
    args: 1, writes: true,
    options: { connection: { type: "string" }, part: { type: "string" }, account: { type: "string" }, "new-account": { type: "string" } },
    run: async ({ s, values, positionals: files, dry }) => {
      if (!values.connection) throw new UsageError(`import needs --connection; see: ${ME} connections`);
      if (values.account && values["new-account"]) throw new UsageError("Give --account or --new-account, not both");
      const conn = connectionOf(s.ledger, values.connection);
      const read: Statement[] = [];
      for (const path of files) {
        try {
          read.push(...(await readStatements(conn.body.provider, new Uint8Array(readFileSync(path)))));
        } catch (e) {
          fail(`${basename(path)}: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (!read.length) return said("Nothing to import: no transactions in the statement", { added: 0 });
      const partOf = (x: Statement) => [x.part, currencyAlpha(x.currency)].filter(Boolean).join(" ");
      const wanted = values.part?.toLowerCase();
      const statements = read.filter((x) => !wanted || partOf(x).toLowerCase().includes(wanted));
      const parts = [...Map.groupBy(statements.length ? statements : read, partOf)].map(([part, list]) => ({
        part, transactions: list.reduce((n, x) => n + x.rows.length, 0),
      }));
      if (!statements.length || parts.length > 1) {
        throw Object.assign(new CommandError(
          `${statements.length ? "The statement has several cards or currencies. Import them one at a time with --part" : `The statement has no ${values.part}. Choose a --part`}\n${table(parts)}`,
        ), { exit: 3, data: { needsPart: true, parts } });
      }
      const { currency } = statements[0];
      const newAccount = values["new-account"];
      if (!values.account && newAccount === undefined) {
        const accounts = s.ledger.accounts
          .filter((a) => a.parentId === conn.id && a.body.currency === currency)
          .map((a) => ({ account: a.body.title ?? a.body.externalId, currency: currencyAlpha(currency), id: a.id }));
        throw Object.assign(new CommandError(
          "Which account is this statement for? Pass --account <id> or --new-account <name>." +
            (accounts.length ? `\n${table(accounts)}` : ""),
        ), { exit: 3, data: { needsAccount: true, currency: currencyAlpha(currency), accounts } });
      }
      const target = newAccount !== undefined ? { newAccount } : { accountId: oneAccount(s.ledger, values.account!).id };
      const { plan, accounts: [account], added } = await planImport(s.store, conn.id, statements.map((statement) => ({ statement, target })));
      if (!dry && added) await s.commitPlan(plan);
      const { counts } = account;
      const existing = counts.existing + counts.edited;
      return {
        json: { account: account.title, added, alreadyThere: existing, notInStatement: counts.missing, dryRun: dry || undefined },
        text: `${account.title}: ${added} new, ${existing} already there` +
          (counts.missing ? `, ${counts.missing} in Okane but not in the statement (kept)` : "") +
          (dry ? " (dry run, nothing saved)" : ""),
      };
    },
  },

  mirrors: {
    writes: true,
    run: async ({ s, positionals, dry }) => {
      const names: MirrorName[] = ["jars", "deposits", "bonds", "revolut"];
      const bad = positionals.filter((n) => !names.includes(n as MirrorName));
      if (bad.length) throw new UsageError(`Unknown mirror ${bad.join(", ")}; one of ${names.join(", ")}`);
      const { plan, results } = planMirrors(s.store, positionals.length ? (positionals as MirrorName[]) : undefined, s.rates);
      const lines = results.map(describeMirror);
      if (!dry && !emptyPlan(plan)) await s.commitPlan(plan);
      return { json: { results: lines, dryRun: dry || undefined }, text: `${lines.join("\n")}${dry ? `\n(dry run, would write: ${s.summary(plan)})` : ""}` };
    },
  },
};

function accountRows(l: Ledger) {
  return pages.accounts(l).accounts.map((a) => ({
    name: a.title ?? a.externalId, currency: currencyAlpha(a.currency), balance: money(a.net, a.currency),
    transactions: a.transactions, last: a.lastAt?.slice(0, 10) ?? null, connection: a.connectionLabel, bank: a.provider, id: a.id,
  }));
}

const GLOBAL = {
  json: { type: "boolean" },
  dry: { type: "boolean" },
  url: { type: "string" },
  email: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

const VALUED = new Set(Object.entries({ ...GLOBAL, ...Object.assign({}, ...Object.values(COMMANDS).map((c) => c.options ?? {})) })
  .filter(([, o]) => (o as { type: string }).type === "string")
  .map(([k]) => `--${k}`));

function negatives(argv: string[]) {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (VALUED.has(argv[i]) && /^-\d/.test(argv[i + 1] ?? "")) out.push(`${argv[i]}=${argv[++i]}`);
    else out.push(argv[i]);
  }
  return out;
}

async function run(raw: string[]) {
  const argv = negatives(raw);
  const words = argv.filter((a) => !a.startsWith("-"));
  const first = ALIASES[words[0]] ?? words[0];
  if (!first || argv.includes("--help") || argv.includes("-h") || first === "help") {
    console.log(HELP);
    return;
  }

  if (first === "login" || first === "logout" || first === "status") return account(first, argv.slice(argv.indexOf(words[0]) + 1));

  const pair = `${first} ${words[1] ?? ""}`;
  const key = COMMANDS[pair] ? pair : first;
  const cmd = COMMANDS[key] ?? (() => { throw new UsageError(`Unknown command ${words.slice(0, 2).join(" ")}. Run: ${ME} --help`); })();
  const rest = [...argv];
  rest.splice(rest.indexOf(words[0]), 1);
  if (key.includes(" ")) rest.splice(rest.indexOf(words[1]), 1);

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({ args: rest, options: { ...GLOBAL, ...(cmd.options ?? {}) }, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError(`${e instanceof Error ? e.message : e}. Run: ${ME} --help`);
  }
  const values = parsed.values as Record<string, any>;
  if ((cmd.args ?? 0) > parsed.positionals.length) throw new UsageError(`${key} needs ${cmd.args} argument${cmd.args === 1 ? "" : "s"}. Run: ${ME} --help`);
  if (values.dry && !cmd.writes) throw new UsageError(`--dry only applies to commands that change data`);

  const s = await open({ url: values.url, email: values.email });
  const out = await cmd.run({ s, values, positionals: parsed.positionals, dry: !!values.dry });
  console.log(values.json ? JSON.stringify(out.json, null, 2) : out.text);
}

async function account(which: "login" | "logout" | "status", args: string[]) {
  const { values } = parseArgs({
    args, allowPositionals: false, strict: true,
    options: { url: { type: "string" }, email: { type: "string" }, "password-command": { type: "string" }, "no-browser": { type: "boolean" }, json: { type: "boolean" } },
  });
  const saved = readConfig();
  if (which === "logout") {
    let note = "";
    if (saved.token && saved.url) {
      try {
        if (!(await tokenLogout(saved.url, saved.token))) note = " The site didn't confirm; sign it out under Settings → Active sessions.";
      } catch {
        note = ` Couldn't reach ${saved.url}; sign it out under Settings → Active sessions.`;
      }
    }
    rmSync(configFile(), { force: true });
    console.log(`${saved.token ? "Signed out and forgot" : "Forgot"} the saved login.${note}`);
    return;
  }
  if (which === "status") {
    const s = await open({ url: values.url, email: values.email });
    const via = saved.token && !usePassword(values) ? "browser" : "password";
    const json = { user: s.email, site: s.base, signIn: via, encryption: s.mode, accounts: s.ledger.accounts.length, transactions: s.ledger.txs.length };
    console.log(values.json ? JSON.stringify(json, null, 2) : `${s.email} on ${s.base} · signed in with ${via} · ${s.mode} · ${json.accounts} accounts · ${json.transactions} transactions`);
    return;
  }
  const url = trimUrl(values.url ?? saved.url ?? SITE);
  if (!values.email && !values["password-command"] && !process.env.OKANE_PASSWORD && !process.env.OKANE_PASSWORD_COMMAND)
    return browserLogin(url, saved, { open: !values["no-browser"], json: values.json });
  const email = (values.email ?? saved.email)?.trim().toLowerCase();
  if (!email) throw new UsageError("Signing in with a password needs --email");
  const passwordCommand = values["password-command"] ?? saved.passwordCommand;
  const s = await signIn(email, { base: url, password: await password(email, passwordCommand ?? process.env.OKANE_PASSWORD_COMMAND), quiet: true });
  await forget(saved);
  writeConfig({ url, email, ...(passwordCommand ? { passwordCommand } : {}) });
  console.log(`Logged in to ${url} as ${s.email} (${s.mode}). Saved to ${configFile()}; the password is asked each time${passwordCommand ? " through your password command" : ""}.`);
}

async function forget(saved: Config) {
  if (saved.token && saved.url) await tokenLogout(saved.url, saved.token).catch(() => false);
}

function openBrowser(url: string) {
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : process.env.DISPLAY || process.env.WAYLAND_DISPLAY ? ["xdg-open", [url]]
    : [null, []];
  if (!cmd) return false;
  try {
    const child = spawn(cmd, args as string[], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function browserLogin(url: string, saved: Config, opts: { open: boolean; json?: boolean }) {
  const keys = await handoffKeys();
  const api = createApi({ base: url });
  const name = hostname().split(".")[0] || "a computer";
  const start = await api.cli.start({ publicKey: keys.publicKey, name });
  const opened = opts.open && openBrowser(start.url);
  console.error(
    `${opened ? "Opened your browser. If it didn't open, go to" : "To sign in, open"}:\n\n  ${start.url}\n\n` +
      `Check that the page shows ${start.code}, then allow it. Waiting… (Ctrl-C to stop)`,
  );
  const until = Date.now() + start.expiresIn * 1000;
  for (;;) {
    await sleep(start.interval * 1000);
    const r = await api.cli.poll(start.poll);
    if (r.status === "pending" && Date.now() < until) continue;
    if (r.status === "denied") throw new Error("The sign-in was refused in the browser.");
    if (r.status !== "approved") throw new Error(`The sign-in request expired. ${AGAIN}`);
    let key: string | undefined;
    if (r.epk && r.sealed) {
      const secret = await openHandoff(keys, r.epk, r.sealed, start.code);
      key = b64u(secret);
      wipe(secret);
    }
    const s = await tokenSession({ base: url, token: r.token, secret: key ?? null, quiet: true, again: AGAIN });
    await forget(saved);
    writeConfig({ url, email: s.email, token: r.token, ...(key ? { key } : {}) });
    if (opts.json) console.log(JSON.stringify({ user: s.email, site: url, signIn: "browser", encryption: s.mode }, null, 2));
    else console.log(`Logged in to ${url} as ${s.email} (${s.mode}). This computer stays signed in for 30 days; sign it out with ${ME} logout or under Settings → Active sessions.`);
    return;
  }
}

if (import.meta.main) {
  run(process.argv.slice(2)).then(
    () => process.exit(0),
    (e: unknown) => {
      const exit = (e as { exit?: number }).exit;
      const data = (e as { data?: unknown }).data;
      if (exit && process.argv.includes("--json") && data) console.log(JSON.stringify(data, null, 2));
      if (exit) {
        console.error(e instanceof Error ? e.message : String(e));
        process.exit(exit);
      }
      main(() => Promise.reject(e));
    },
  );
}
