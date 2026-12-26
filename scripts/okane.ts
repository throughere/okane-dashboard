import { count } from "#lib/count.ts";
import { execSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { currencyAlpha, currencyCode, currencyExponent, fromMinor, UAH } from "#lib/currency.ts";
import {
  aggregate, categoryTree, crossRate, isGroupKey, pages, pgStamp, prettyKey, totals, where,
  type Filters, type GroupKey, type Ledger, type Tx,
} from "#lib/engine/index.ts";
import { deviceNow } from "#lib/time.ts";
import { ruleName } from "#lib/engine/ledger.ts";
import type { FilterCond } from "#lib/filters.ts";
import { FIELDS, OPS } from "#lib/rules/match.ts";
import {
  applyRules, clearOverride, CommandError, createCashAccount, createCategory, createConnection, createGroup,
  createManualTransaction, createRule, deleteAccount, deleteCategory, deleteConnection, deleteGroup, deleteRule,
  ensureCashConnection, fail, isDay, moveCategory, previewRule, renameAccount, renameCategory, renameConnection, saveOverride,
  toggleRule, updateGroup, type Change,
} from "#lib/client/commands/index.ts";
import {
  describeMirror, emptyPlan, planImport, planMirrors, PROVIDERS, readStatements, type MirrorName, type Statement,
} from "#lib/bank/index.ts";
import { b64u, handoffKeys, openHandoff, wipe } from "#lib/crypto/index.ts";
import { createApi } from "#lib/client/api.ts";
import { askPassword, errorText, listed, send, signIn, tokenLogout, tokenSession, UsageError, type Session } from "./_cli.ts";

const ME = process.env.OKANE_CLI_NAME || "bun run okane";
const SITE = process.env.OKANE_CLI_SITE || "http://localhost:5174";

const fieldName = (id: string) => ({ description: "payee", provider: "bank", categoryGroup: "group" })[id] ?? id;

const BY = ["month", "year", "weekday", "day", "category", "group", "payee", "account", "bank", "mcc", "currency"];

const HELP = `Okane for the terminal

Usage: ${ME} <command> [options]

Sign in
  login                  sign in for 30 days, through your browser
      --no-browser       only show the link
      --url <address>    another address of Okane
      --email <email>    sign in with your password instead, asked every time
      --password-command <command>   where to get the password from
  logout                 sign out on this computer
  status                 who is signed in

See
  overview               accounts, this month and the last one
      --currency USD
  accounts               accounts and balances
  connections            banks and imports
  tx [filters]           transactions, newest first
      --min 100 --max 500
      --all              also the ones left out
      --limit 50 --offset 0
  tx show <id>           one transaction
  summary <by> [filters]
                         income, spending and net by ${BY.slice(0, 5).join(", ")},
                         ${BY.slice(5).join(", ")}
      --currency USD --limit 30
  categories             categories
  groups                 groups of categories
  rules                  rules, in their order
  rates <currency>       exchange rate
      --to UAH --date 2026-12-01 --amount 100
  rates refresh          get the latest exchange rates

Change (add --dry to see what would change, without saving)
  tx set <id>            change a transaction
      --category <name> --payee <name> --note <text> --amount -120.50
      --date 2026-12-01 --left-out yes|no
  tx revert <id>         back to the bank’s values
  tx add                 add a cash entry
      --account <cash account> --amount -120.50
      --date 2026-12-01 --payee <name> --category <name>
  categories add <name> [--group <group>]
  categories rename <name> <new name>
                         a name that already exists merges the two
  categories move <name> [--group <group>]
                         without --group: in no group
  categories delete <name> [--move-to <category>] --yes
  groups add <name> [--kind spending|income|transfers]
  groups rename <name> <new name> [--kind spending|income|transfers]
  groups delete <name> --yes
  rules preview          transactions a rule would match
      --when "payee contains silpo" [--when ...] [--any]
  rules add              all conditions must match, or any of them with --any
      --name <name> --when "payee contains silpo" [--when ...] [--any]
      --category <name> --payee <new name> --left-out --order 100
  rules enable <id>
  rules disable <id>
  rules delete <id> --yes
  accounts rename <account> <new name>
  accounts add-cash <name> [--currency UAH]
  accounts delete <account> --yes
  connections add <bank> [--label <name>]
                         ${PROVIDERS.slice(0, 3).map((p) => p.id).join(", ")},
                         ${PROVIDERS.slice(3).map((p) => p.id).join(", ")}
  connections rename <connection> <new name>
  connections delete <connection> --yes
  import <file>          add transactions from a bank statement
      --connection <connection>
      --account <account> or --new-account <name>
      --part <card or currency>   if the file has several
  mirrors                update jars, deposits, bonds and investments

Filters for tx and summary
      --from 2026-12-01 --to 2026-12-31 --search <text in payee>
      --category <name> --uncategorised --account <account>
      --direction in|out

Conditions for --when: "<field> <test> <value>"
      fields  ${FIELDS.map((f) => fieldName(f.id)).join(", ")}
      tests   ${OPS.slice(0, 5).map((o) => o.id).join(", ")},
              ${OPS.slice(5).map((o) => o.id).join(", ")}

Accounts and connections go by name or ID. Names with spaces need quotes.
Minus is money out. --json prints JSON. Dates are in Kyiv time.

For scripts: OKANE_URL, OKANE_EMAIL, OKANE_PASSWORD, OKANE_PASSWORD_COMMAND.
Exit codes: 0 done, 1 error, 2 wrong usage, 3 an import needs --part or --account.`;

function helpFor(command: string) {
  const blocks: string[][] = [];
  let open = false;
  for (const line of HELP.split("\n")) {
    const named = /^ {2}(\S+)/.exec(line);
    if (named) open = named[1] === command;
    else if (!/^ {3}/.test(line)) open = false;
    if (open && named) blocks.push([line]);
    else if (open) blocks.at(-1)!.push(line);
  }
  const section = (title: string) => HELP.slice(HELP.indexOf(`\n${title}`)).split("\n\n")[0];
  return [
    `Usage\n${blocks.map((b) => b.join("\n")).join("\n")}`,
    ...(command === "tx" || command === "summary" ? [section("Filters")] : []),
    ...(command === "rules" ? [section("Conditions")] : []),
  ].join("\n");
}

type Config = { url?: string; email?: string; passwordCommand?: string; token?: string; key?: string };

const configFile = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "okane", "config.json");

function readConfig(): Config {
  try {
    const c = JSON.parse(readFileSync(configFile(), "utf8"));
    return c && typeof c === "object" ? (c as Config) : {};
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`Couldn’t read ${configFile()}. Delete it and sign in again.`);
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
  if (!/^https?:\/\/\w/.test(url)) throw new UsageError(`“${url}” isn’t a full address. It starts with https://`);
  const email = over.email ?? process.env.OKANE_EMAIL ?? c.email;
  const passwordCommand = process.env.OKANE_PASSWORD_COMMAND ?? c.passwordCommand;
  return { url, email, passwordCommand };
}

async function password(email: string, command: string | undefined): Promise<string> {
  if (process.env.OKANE_PASSWORD) return process.env.OKANE_PASSWORD;
  if (command) {
    let out = "";
    try {
      out = execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).replace(/\r?\n$/, "");
    } catch {}
    if (!out) throw new Error(`The password command gave no password: ${command}`);
    return out;
  }
  return askPassword(email);
}

const AGAIN = `Sign in: ${ME} login`;

const usePassword = (over: { email?: string }) =>
  Boolean(over.email || process.env.OKANE_PASSWORD || process.env.OKANE_PASSWORD_COMMAND || process.env.OKANE_EMAIL);

async function open(over: { url?: string; email?: string } = {}): Promise<Session> {
  const c = readConfig();
  const { url, email, passwordCommand } = settings(over);
  if (c.token && !usePassword(over)) {
    if (trimUrl(c.url ?? SITE) !== url) throw new UsageError(`Not signed in to ${url}. Sign in: ${ME} login --url ${url}`);
    return tokenSession({ base: url, token: c.token, secret: c.key ?? null, again: AGAIN });
  }
  if (!email) throw new UsageError(`Not signed in. ${AGAIN}`);
  return signIn(email, { base: url, password: await password(email, passwordCommand) });
}

const money = (minor: number | null, currency: number) => (minor == null ? null : fromMinor(minor, currency));
const signed = (n: number, currency: string) => {
  const digits = currencyExponent(currencyCode(currency) ?? UAH);
  return n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−");
};

type Row = Record<string, unknown>;

const MONEY = new Set(["amount", "balance", "income", "spending", "net"]);
const HEADERS: Record<string, string> = {
  id: "ID", last: "Last used", latest: "Last used", imported: "Last import", leftOut: "Left out",
  categoryGroup: "Group", provider: "Bank", mcc: "Shop type", count: "Transactions",
};
const EMPTY: Record<string, string> = { payee: "No payee", category: "Uncategorised", group: "No group" };

const PLAIN = /^[\x20-\u02ff\u0400-\u052f\u2010-\u2027\u2212]*$/;
const WIDE = /\p{Emoji_Presentation}|\ufe0f|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/u;
const letters = new Intl.Segmenter();
const sized = (s: string) => [...letters.segment(s)].map(({ segment }) => [segment, WIDE.test(segment) ? 2 : 1] as const);
const widthOf = (s: string) => (PLAIN.test(s) ? s.length : sized(s).reduce((n, [, w]) => n + w, 0));

function clip(s: string, room: number) {
  if (widthOf(s) <= room) return s;
  let out = "", used = 0;
  for (const [letter, w] of sized(s)) {
    if (used + w > room - 1) break;
    out += letter;
    used += w;
  }
  return `${out.trimEnd()}…`;
}

const isEmpty = (v: unknown) => v == null || v === "";

function cellText(key: string, row: Row): string {
  const v = row[key];
  if (isEmpty(v)) return EMPTY[key] ?? "—";
  if (MONEY.has(key) && typeof v === "number") {
    const { currency, unit } = row as { currency?: string; unit?: string };
    return currency ? `${signed(v, currency)} ${currency}` : signed(v, unit ?? "UAH");
  }
  if (typeof v === "number") return v.toLocaleString("en-GB");
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v).replace(/[\s\p{Cc}]+/gu, " ").trim();
}

export function table(rows: Row[], wanted: string[], room = process.stdout.columns || 200) {
  const keys = wanted.filter((k) => k in EMPTY || rows.some((r) => !isEmpty(r[k])));
  const right = keys.map((k) => rows.every((r) => isEmpty(r[k]) || typeof r[k] === "number"));
  const cells = [
    keys.map((k) => HEADERS[k] ?? `${k[0].toUpperCase()}${k.slice(1)}`),
    ...rows.map((r) => keys.map((k) => cellText(k, r))),
  ];
  const width = keys.map((_, i) => Math.max(...cells.map((c) => widthOf(c[i]))));
  const total = () => width.reduce((n, w) => n + w + 2, -2);
  while (total() > room) {
    const i = keys.reduce((best, k, i) => (right[i] || k === "id" || k === "date" || (best >= 0 && width[i] <= width[best]) ? best : i), -1);
    if (i < 0 || width[i] <= 12) break;
    width[i]--;
  }
  const line = (vals: string[]) =>
    vals.map((v, i) => {
      const text = clip(v, width[i]), gap = " ".repeat(width[i] - widthOf(text));
      return right[i] ? gap + text : text + gap;
    }).join("  ").trimEnd();
  return [line(cells[0]), width.map((w) => "─".repeat(w)).join("  "), ...cells.slice(1).map(line)].join("\n");
}

const day = (v: string | undefined, name: string) => {
  if (v !== undefined && !isDay(v)) throw new UsageError(`--${name} needs a date like 2026-12-01`);
  return v;
};

function numberOf(v: string | undefined, name: string): number | undefined {
  if (v === undefined) return undefined;
  const n = v.trim() === "" ? NaN : Number(v.replace("−", "-"));
  if (!Number.isFinite(n)) throw new UsageError(`--${name} needs a number`);
  return n;
}

function wholeOf(v: string | undefined, name: string, least: number): number | undefined {
  const n = numberOf(v, name);
  if (n !== undefined && (!Number.isInteger(n) || n < least)) throw new UsageError(`--${name} needs a whole number from ${least}`);
  return n;
}

function accountIds(l: Ledger, ref: string): string[] {
  const byId = l.accountById.get(ref);
  if (byId) return [byId.id];
  const name = ref.trim().toLowerCase();
  const hits = l.accounts.filter((a) => a.label.toLowerCase() === name || `${a.label} ${currencyAlpha(a.body.currency)}`.toLowerCase() === name);
  if (!hits.length) fail(`No account “${ref}”. See: ${ME} accounts`);
  return hits.map((a) => a.id);
}

function oneAccount(l: Ledger, ref: string) {
  const hits = accountIds(l, ref).map((id) => l.accountById.get(id)!);
  if (hits.length > 1) fail(`${hits.length} accounts are called “${ref}”. Use the ID instead. See: ${ME} accounts`);
  return hits[0];
}

function connectionOf(l: Ledger, ref: string) {
  const name = ref.trim().toLowerCase();
  const hits = l.connections.filter((c) => c.id === ref || c.body.label.toLowerCase() === name || c.body.provider === name);
  if (!hits.length) fail(`No connection “${ref}”. See: ${ME} connections`);
  if (hits.length > 1) fail(`“${ref}” fits ${hits.length} connections. Use the ID instead. See: ${ME} connections`);
  return hits[0];
}

function categoryOf(l: Ledger, name: string) {
  return l.categories.find((c) => c.body.name === name) ?? l.categories.find((c) => c.body.name.toLowerCase() === name.toLowerCase()) ?? fail(`No category “${name}”. See: ${ME} categories`);
}

function groupOf(l: Ledger, name: string) {
  return l.groups.find((g) => g.body.name.toLowerCase() === name.trim().toLowerCase()) ?? fail(`No group “${name}”. See: ${ME} groups`);
}

function txOf(l: Ledger, id: string) {
  return l.txById.get(id) ?? fail(`No transaction “${id}”. See: ${ME} tx`);
}

function ruleOf(l: Ledger, id: string) {
  return l.rules.find((r) => r.id === id) ?? fail(`No rule “${id}”. See: ${ME} rules`);
}

const KINDS: Record<string, string> = { spending: "expense", income: "income", transfers: "transfer" };

function kindOf(v: string | undefined) {
  if (v === undefined || Object.values(KINDS).includes(v)) return v;
  return KINDS[v.toLowerCase()] ?? (() => { throw new UsageError(`--kind can be ${listed(Object.keys(KINDS)).replace(" and ", " or ")}`); })();
}

function currencyOf(alpha: string | undefined, fallback = UAH): number {
  if (!alpha) return fallback;
  return currencyCode(alpha.trim().toUpperCase()) ?? fail(`Unknown currency “${alpha}”`);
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
  if (v.direction && v.direction !== "in" && v.direction !== "out") throw new UsageError("--direction can be in or out");
  if (v.uncategorised && v.category) throw new UsageError("Choose --category or --uncategorised, not both");
  const include: FilterCond[] = [];
  const used = (name: string) => l.txs.some((t) => t.categoryKey === name);
  const category = v.uncategorised ? "" : v.category && (used(v.category) ? v.category : categoryOf(l, v.category).body.name);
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

const TX = ["date", "amount", "payee", "category", "account", "note", "leftOut", "id"];

const txCells = (t: Tx): Row => ({ ...txRow(t), account: t.account.label, leftOut: t.excluded || null });

async function write(s: Session, c: Change, dry: boolean): Promise<string> {
  if (dry) return s.would(c);
  if (!emptyPlan(c)) await s.commit(c);
  return c.message ?? "Saved";
}

const said = (message: string, extra: Record<string, unknown> = {}): Out => ({ json: { message, ...extra }, text: message });

const yesNo = (v: string | undefined, name: string) => {
  if (v === undefined) return undefined;
  if (/^(yes|true|1|on)$/i.test(v)) return true;
  if (/^(no|false|0|off)$/i.test(v)) return false;
  throw new UsageError(`--${name} can be yes or no`);
};

const IDS: Record<string, string> = { payee: "description", bank: "provider", group: "categoryGroup" };
const fieldId = (name: string) => IDS[name] ?? name;
const jsonName = (id: string) => (id === "description" ? "payee" : id);

const EXAMPLE = 'For example: --when "payee contains silpo"';

function conditionsOf(whens: string[] | undefined) {
  if (!whens?.length) throw new UsageError(`Add a condition. ${EXAMPLE}`);
  return whens.map((w) => {
    const [, name, op, value] = /^\s*(\S+)\s+(\S+)\s*(.*)$/.exec(w) ?? [];
    if (!value) throw new UsageError(`“${w}” isn’t a full condition. ${EXAMPLE}`);
    const field = fieldId(name);
    if (!FIELDS.some((f) => f.id === field)) throw new UsageError(`No field “${name}”. Choose from ${FIELDS.map((f) => fieldName(f.id)).join(", ")}`);
    if (!OPS.some((o) => o.id === op)) throw new UsageError(`No test “${op}”. Choose from ${OPS.map((o) => o.id).join(", ")}`);
    return { field, op, value: value.replace(/^"(.*)"$/, "$1") };
  });
}

function conditionText(c: { field: string; op: string; value: string }) {
  const [field, op] = [FIELDS.find((f) => f.id === c.field)?.label ?? c.field, OPS.find((o) => o.id === c.op)?.label ?? c.op];
  const value = c.field === "provider" ? (pages.PROVIDER_LABELS[c.value] ?? c.value) : c.field === "amount" ? c.value.replace(/^-/, "−") : c.value;
  return `${field.replace(" (MCC)", "").toLowerCase()} ${op} ${value}`;
}

type Command = {
  options?: NonNullable<Parameters<typeof parseArgs>[0]>["options"];
  args?: number;
  more?: boolean;
  writes?: boolean;
  run: (o: { s: Session; values: Record<string, any>; positionals: string[]; dry: boolean }) => Promise<Out> | Out;
};

const ALIASES: Record<string, string> = { transactions: "tx", group: "groups", category: "categories", rule: "rules", account: "accounts", connection: "connections", rate: "rates", transaction: "tx" };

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
        days.length ? `${count(l.txs.length, "transaction")} from ${days[0]} to ${days.at(-1)}, ${json.uncategorised.toLocaleString("en-GB")} uncategorised` : "No transactions yet",
        table(months.map((m) => ({ ...m, unit: json.currency })), ["month", "income", "spending", "net", "transactions"]),
        `All in ${json.currency}`,
        accountTable(accounts),
      ].join("\n\n").replace("\n\nAll in", "\nAll in");
      return { json, text };
    },
  },

  accounts: {
    run: ({ s }) => {
      const rows = accountRows(s.ledger);
      return { json: rows, text: accountTable(rows) };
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
        if (dry) return said("Would add 1 connection and 1 account. Nothing saved.");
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
      if (!values.yes && !dry) fail(`Delete “${a.label}”${n ? ` with ${count(n, "transaction")}` : ""}? Add --yes`);
      return said(await write(s, deleteAccount(s.ledger, { id: a.id }), dry));
    },
  },

  connections: {
    run: ({ s }) => {
      const rows = pages.connections(s.ledger).connections.map((c) => ({
        name: c.label, bank: c.provider, accounts: c.accounts.length, transactions: c.transactions,
        currencies: c.currencies.map(currencyAlpha).join(" "), latest: c.lastAt?.slice(0, 10) ?? null,
        imported: c.importedAt ? pgStamp(Date.parse(c.importedAt)).slice(0, 16) : null, id: c.id,
      }));
      const shown = rows.map((r) => ({ ...r, bank: pages.PROVIDER_LABELS[r.bank] ?? r.bank, currencies: r.currencies.replaceAll(" ", ", ") }));
      return { json: rows, text: rows.length ? table(shown, ["name", "bank", "accounts", "transactions", "currencies", "latest", "imported", "id"]) : "No connections yet" };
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
      const accounts = s.ledger.accounts.filter((a) => a.connection.id === c.id).length;
      const n = s.ledger.txs.filter((t) => t.account.connection.id === c.id).length;
      const lost = [accounts && count(accounts, "account"), n && count(n, "transaction")].filter((x) => typeof x === "string");
      if (!values.yes && !dry) fail(`Delete “${c.body.label}”${lost.length ? ` with ${listed(lost)}` : ""}? Add --yes`);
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
      const min = numberOf(values.min, "min"), max = numberOf(values.max, "max");
      const limit = wholeOf(values.limit, "limit", 1) ?? 50, offset = wholeOf(values.offset, "offset", 0) ?? 0;
      const size = (t: Tx) => Math.abs(fromMinor(t.amount, t.currency));
      const hits = l.txs
        .filter((t) => ok(t) && (values.all || !t.excluded))
        .filter((t) => (min == null || size(t) >= min) && (max == null || size(t) <= max))
        .sort((a, b) => b.at - a.at);
      const page = hits.slice(offset, offset + limit);
      const next = offset + page.length;
      const found = page.length === hits.length
        ? count(hits.length, "transaction")
        : `${(offset + 1).toLocaleString("en-GB")}–${next.toLocaleString("en-GB")} of ${count(hits.length, "transaction")}${next < hits.length ? `. For more: --offset ${next}` : ""}`;
      return {
        json: { total: hits.length, offset, returned: page.length, items: page.map(txRow) },
        text: page.length ? `${table(page.map(txCells), TX)}\n${found}` : "Nothing found",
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
        rule: t.rule?.ruleId ? ruleName(ruleOf(s.ledger, t.rule.ruleId)) : null,
        edited: t.edited,
        bank: { date: pgStamp(Date.parse(b.date)), amount: money(b.amount, b.currency), payee: b.description, category: b.category, mcc: b.mcc, status: b.status },
        edit: b.edit && Object.fromEntries(Object.entries(b.edit).map(([k, v]) => [jsonName(k), v])),
      };
      const sum = (minor: number, currency: number) => `${signed(fromMinor(minor, currency), currencyAlpha(currency))} ${currencyAlpha(currency)}`;
      const other = <T,>(bank: T, now: T) => (bank === now || isEmpty(bank) ? null : bank);
      const lines: [string, unknown][] = [
        ["Date", json.date],
        ["Amount", sum(t.amount, t.currency)],
        ["Paid in", b.originalCurrency != null && b.originalCurrency !== t.currency ? sum(b.originalAmount ?? 0, b.originalCurrency) : null],
        ["Payee", json.payee || EMPTY.payee],
        ["Category", json.category ?? EMPTY.category],
        ["Rule", json.rule],
        ["Account", t.account.label],
        ["Note", json.note],
        ["Left out", t.excluded ? "yes" : null],
        ["Shop type", b.mcc],
        ["Bank’s date", other(pgStamp(Date.parse(b.date)).slice(0, 16), json.date)],
        ["Bank’s amount", other(sum(b.amount, b.currency), sum(t.amount, t.currency))],
        ["Bank’s payee", other(b.description, json.payee)],
        ["Bank’s category", other(b.category, json.category)],
        ["ID", t.id],
      ];
      return { json, text: lines.filter(([, v]) => !isEmpty(v)).map(([k, v]) => `${k.padEnd(15)}  ${String(v).replace(/[\s\p{Cc}]+/gu, " ")}`).join("\n") };
    },
  },
  "tx set": {
    args: 1, writes: true,
    options: {
      category: { type: "string" }, payee: { type: "string" }, note: { type: "string" },
      "left-out": { type: "string" }, amount: { type: "string" }, date: { type: "string" },
    },
    run: async ({ s, values, positionals: [id], dry }) => {
      const l = s.ledger;
      const t = txOf(l, id);
      const given = ["category", "payee", "note", "left-out", "amount", "date"];
      if (given.every((k) => values[k] === undefined)) throw new UsageError(`Add what to change: ${given.map((k) => `--${k}`).join(", ")}`);
      const msg = await write(s, saveOverride(l, {
        id: t.id,
        date: values.date ?? new Date(t.at).toISOString(),
        amount: values.amount ?? String(fromMinor(t.amount, t.currency)),
        description: values.payee ?? t.description ?? "",
        category: values.category ? categoryOf(l, values.category).body.name : (values.category ?? t.category ?? ""),
        status: t.status,
        note: values.note ?? t.doc.body.edit?.note ?? "",
        excluded: yesNo(values["left-out"], "left-out") ?? t.excluded,
      }), dry);
      const now = s.ledger.txById.get(t.id);
      return { json: { message: msg, transaction: now ? txRow(now) : null }, text: `${msg}${now && !dry ? `\n\n${table([txCells(now)], TX.slice(0, -1))}` : ""}` };
    },
  },
  "tx revert": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, clearOverride(s.ledger, { id: txOf(s.ledger, id).id }), dry)),
  },
  "tx add": {
    writes: true,
    options: { account: { type: "string" }, amount: { type: "string" }, date: { type: "string" }, payee: { type: "string" }, category: { type: "string" } },
    run: async ({ s, values, dry }) => {
      if (!values.account || values.amount === undefined) throw new UsageError("Add --account and --amount");
      const a = oneAccount(s.ledger, values.account);
      return said(await write(s, createManualTransaction(s.ledger, {
        accountId: a.id, amount: values.amount, date: values.date ?? deviceNow(),
        description: values.payee, category: values.category && categoryOf(s.ledger, values.category).body.name,
      }), dry));
    },
  },

  summary: {
    args: 1,
    options: { ...FILTERS, currency: { type: "string" }, limit: { type: "string" } },
    run: ({ s, values, positionals: [name] }) => {
      const by = fieldId(name);
      if (!isGroupKey(by)) throw new UsageError(`No summary by “${name}”. Choose from ${BY.join(", ")}`);
      const l = s.ledger;
      const to = currencyOf(values.currency);
      const time = ["month", "year", "weekday", "day"].includes(by);
      const rows = aggregate(l, by as GroupKey, filtersOf(l, values, to)).filter((r) => r.count);
      if (!time) rows.sort((a, b) => Math.abs(b.expense) + Math.abs(b.income) - (Math.abs(a.expense) + Math.abs(a.income)));
      const limit = wholeOf(values.limit, "limit", 1) ?? 30;
      const key = jsonName(by), unit = currencyAlpha(to);
      const shown = (time ? rows.slice(-limit) : rows.slice(0, limit)).map((r) => ({
        [key]: by === "account" || by === "description" ? r.key || "—" : prettyKey(by as GroupKey, r.key, "YYYY-MM-DD"),
        income: money(r.income, to), spending: money(r.expense, to), net: money(r.total, to), count: r.count,
        missingRates: r.missing || undefined,
      }));
      return {
        json: { currency: unit, groups: rows.length, rows: shown },
        text: !shown.length ? "Nothing found" : [
          table(shown.map((r) => ({ ...r, [key]: r[key] === "—" && key in EMPTY ? null : r[key], unit })), [key, "income", "spending", "net", "count"]),
          `All in ${unit}${shown.length < rows.length ? `. ${shown.length} of ${rows.length}, for more: --limit ${rows.length}` : ""}`,
          ...(shown.some((r) => r.missingRates) ? [`Some amounts have no exchange rate. Update rates: ${ME} rates refresh`] : []),
        ].join("\n"),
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
      const text = [
        rows.length ? table(rows.map((r) => ({ ...r, kind: kindName(r.kind) })), ["category", "group", "kind", "transactions", "rules"]) : "No categories yet",
        ...(t.stray.length ? [`Not in your categories: ${t.stray.map((x) => `${x.name} (${count(x.transactions, "transaction")})`).join(", ")}`] : []),
        `Uncategorised: ${count(t.uncategorised, "transaction")}`,
      ].join("\n");
      return { json, text };
    },
  },
  "categories add": {
    args: 1, writes: true, options: { group: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) =>
      said(await write(s, createCategory(s.ledger, { name, groupId: values.group ? groupOf(s.ledger, values.group).id : undefined }), dry)),
  },
  "categories rename": {
    args: 2, writes: true,
    run: async ({ s, positionals: [from, to], dry }) => {
      const { name } = categoryOf(s.ledger, from).body;
      const c = renameCategory(s.ledger, { from: name, to });
      const merging = dry && c.merged ? `“${to}” already exists, so “${name}” would be merged into it. ` : "";
      return said(merging + (await write(s, c, dry)));
    },
  },
  "categories move": {
    args: 1, writes: true, options: { group: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) =>
      said(await write(s, moveCategory(s.ledger, { id: categoryOf(s.ledger, name).id, groupId: values.group ? groupOf(s.ledger, values.group).id : undefined }), dry)),
  },
  "categories delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" }, "move-to": { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) => {
      const c = categoryOf(s.ledger, name);
      const to = values["move-to"] && categoryOf(s.ledger, values["move-to"]).body.name;
      if (to === c.body.name) fail("Choose another category");
      const tree = categoryTree(s.ledger);
      const { transactions, rules } = [...tree.groups.flatMap((g) => g.categories), ...tree.ungrouped].find((x) => x.id === c.id)!;
      if (!to && (transactions || rules)) fail(`“${c.body.name}” is in use. Add --move-to <category>`);
      const gone = to ? renameCategory(s.ledger, { from: c.body.name, to }) : deleteCategory(s.ledger, { id: c.id });
      if (!values.yes && !dry) fail(`Delete “${c.body.name}”? Add --yes`);
      return said(await write(s, gone, dry));
    },
  },

  groups: {
    run: ({ s }) => {
      const t = categoryTree(s.ledger);
      const rows = t.groups.map((g) => ({ group: g.name, kind: g.kind, categories: g.categories.length, transactions: g.categories.reduce((n, c) => n + c.transactions, 0) }));
      return { json: rows, text: rows.length ? table(rows.map((r) => ({ ...r, kind: kindName(r.kind) })), ["group", "kind", "categories", "transactions"]) : "No groups yet" };
    },
  },
  "groups add": {
    args: 1, writes: true, options: { kind: { type: "string" } },
    run: async ({ s, values, positionals: [name], dry }) => said(await write(s, createGroup(s.ledger, { name, kind: kindOf(values.kind) }), dry)),
  },
  "groups rename": {
    args: 2, writes: true, options: { kind: { type: "string" } },
    run: async ({ s, values, positionals: [name, next], dry }) => said(await write(s, updateGroup(s.ledger, { id: groupOf(s.ledger, name).id, name: next, kind: kindOf(values.kind) }), dry)),
  },
  "groups delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [name], dry }) => {
      const g = groupOf(s.ledger, name);
      if (!values.yes && !dry) fail(`Delete the group “${g.body.name}”? Its categories stay. Add --yes`);
      return said(await write(s, deleteGroup(s.ledger, { id: g.id }), dry));
    },
  },

  rules: {
    run: ({ s }) => {
      const r = pages.rules(s.ledger);
      const rows = r.rules.map((x) => ({
        name: x.name, on: x.enabled, priority: x.priority,
        when: x.conditions.map((c) => `${jsonName(c.field)} ${c.op} ${c.value}`).join(x.match === "any" ? " OR " : " AND "),
        sets: [x.set_category && `category ${x.set_category}`, x.set_description && `payee ${x.set_description}`, x.set_excluded && "left out"].filter(Boolean).join(", "),
        transactions: x.matched, id: x.id,
      }));
      const shown = r.rules.map((x) => ({
        rule: x.name, on: x.enabled, order: x.priority, transactions: x.matched, id: x.id,
        when: x.conditions.map(conditionText).join(x.match === "any" ? " or " : " and "),
        sets: [x.set_category, x.set_description && `payee ${x.set_description}`, x.set_excluded && "left out"].filter(Boolean).join(", "),
      }));
      return {
        json: { rules: rows, uncategorisedLeft: r.unmatched },
        text: `${rows.length ? table(shown, ["rule", "when", "sets", "transactions", "order", "on", "id"]) : "No rules yet"}\nUncategorised: ${count(r.unmatched, "transaction")}`,
      };
    },
  },
  "rules add": {
    writes: true,
    options: {
      name: { type: "string" }, when: { type: "string", multiple: true }, any: { type: "boolean" }, category: { type: "string" },
      payee: { type: "string" }, "left-out": { type: "string" }, order: { type: "string" },
    },
    run: async ({ s, values, dry }) => {
      if (!values.name) throw new UsageError("Add --name");
      return said(await write(s, createRule(s.ledger, {
        name: values.name, conditions: conditionsOf(values.when), match: values.any ? "any" : "all",
        setCategory: values.category && categoryOf(s.ledger, values.category).body.name, setDescription: values.payee,
        setExcluded: yesNo(values["left-out"], "left-out"), priority: values.order,
      }), dry));
    },
  },
  "rules preview": {
    options: { when: { type: "string", multiple: true }, any: { type: "boolean" } },
    run: ({ s, values }) => {
      const p = previewRule(s.ledger, { conditions: conditionsOf(values.when), match: values.any ? "any" : "all" });
      const preview = p.preview.map((x) => ({ date: x.day, amount: x.amount, currency: x.currency, payee: x.description }));
      const more = p.previewCount > preview.length ? `. The latest ${preview.length}:` : "";
      return {
        json: { ...p, preview },
        text: preview.length ? `${count(p.previewCount, "transaction")}${more}\n\n${table(preview.map((x) => ({ ...x, payee: x.payee === "—" ? null : x.payee })), ["date", "amount", "payee"])}` : "Nothing found",
      };
    },
  },
  "rules enable": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, toggleRule(s.ledger, { id: ruleOf(s.ledger, id).id, enabled: "true" }), dry)),
  },
  "rules disable": {
    args: 1, writes: true,
    run: async ({ s, positionals: [id], dry }) => said(await write(s, toggleRule(s.ledger, { id: ruleOf(s.ledger, id).id, enabled: "" }), dry)),
  },
  "rules delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [id], dry }) => {
      const r = ruleOf(s.ledger, id);
      if (!values.yes && !dry) fail(`Delete the rule “${ruleName(r)}”? Add --yes`);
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
      if (rate == null) fail(`No exchange rate from ${currencyAlpha(from)} to ${currencyAlpha(to)}. Update rates: ${ME} rates refresh`);
      const amount = numberOf(values.amount, "amount");
      const json = { date: on, from: currencyAlpha(from), to: currencyAlpha(to), rate: Number(rate.toPrecision(8)), converted: amount === undefined ? undefined : Number((amount * rate).toFixed(2)) };
      return { json, text: `1 ${json.from} = ${json.rate} ${json.to} on ${on}${amount === undefined ? "" : `\n${signed(amount, json.from)} ${json.from} = ${signed(json.converted!, json.to)} ${json.to}`}` };
    },
  },
  "rates refresh": {
    run: async ({ s }) => {
      const added = await s.refreshRates();
      return said(added ? `${count(added, "new exchange rate")}` : "Already up to date", { added });
    },
  },

  import: {
    args: 1, more: true, writes: true,
    options: { connection: { type: "string" }, part: { type: "string" }, account: { type: "string" }, "new-account": { type: "string" } },
    run: async ({ s, values, positionals: files, dry }) => {
      if (!values.connection) throw new UsageError(`Add --connection <connection>. See: ${ME} connections`);
      if (values.account && values["new-account"]) throw new UsageError("Choose --account or --new-account, not both");
      const conn = connectionOf(s.ledger, values.connection);
      const read: Statement[] = [];
      for (const path of files) {
        try {
          read.push(...(await readStatements(conn.body.provider, new Uint8Array(readFileSync(path)))));
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code ?? "";
          const problem = { ENOENT: "No such file", EISDIR: "This is a folder", EACCES: "Can’t open this file" }[code];
          fail(`${basename(path)}: ${problem ?? errorText(e)}`);
        }
      }
      if (!read.length) return said("No transactions in this file", { added: 0 });
      const partOf = (x: Statement) => [x.part, currencyAlpha(x.currency)].filter(Boolean).join(" ");
      const wanted = values.part?.toLowerCase();
      const statements = read.filter((x) => !wanted || partOf(x).toLowerCase().includes(wanted));
      const parts = [...Map.groupBy(statements.length ? statements : read, partOf)].map(([part, list]) => ({
        part, transactions: list.reduce((n, x) => n + x.rows.length, 0),
      }));
      if (!statements.length || parts.length > 1) {
        throw Object.assign(new CommandError(
          `${statements.length ? "This file has several cards or currencies. Choose one with --part" : `No “${values.part}” in this file. Choose --part`}\n\n${table(parts, ["part", "transactions"])}`,
        ), { exit: 3, data: { needsPart: true, parts } });
      }
      const { currency } = statements[0];
      const newAccount = values["new-account"];
      if (!values.account && newAccount === undefined) {
        const accounts = s.ledger.accounts
          .filter((a) => a.parentId === conn.id && a.body.currency === currency)
          .map((a) => ({ account: a.body.title ?? a.body.externalId, currency: currencyAlpha(currency), id: a.id }));
        throw Object.assign(new CommandError(
          `Which account is it for? Add ${accounts.length ? "--account <account> or " : ""}--new-account <name>` +
            (accounts.length ? `\n\n${table(accounts, ["account", "currency", "id"])}` : ""),
        ), { exit: 3, data: { needsAccount: true, currency: currencyAlpha(currency), accounts } });
      }
      const target = newAccount !== undefined ? { newAccount } : { accountId: oneAccount(s.ledger, values.account!).id };
      const { plan, accounts: [account], added } = await planImport(s.store, conn.id, statements.map((statement) => ({ statement, target })));
      if (!dry && added) await s.commitPlan(plan);
      const { counts } = account;
      const existing = counts.existing + counts.edited;
      return {
        json: { account: account.title, added, alreadyThere: existing, notInStatement: counts.missing, dryRun: dry || undefined },
        text: `${account.title}: ${added ? `${count(added, dry ? "new transaction" : "transaction")}${dry ? "" : " imported"}` : "nothing new"}` +
          (existing ? `, ${existing.toLocaleString("en-GB")} already there` : "") +
          (counts.missing ? `\n${count(counts.missing, "transaction")} in Okane ${counts.missing === 1 ? "isn’t in this file and stays" : "aren’t in this file and stay"}` : "") +
          (dry ? "\nNothing saved." : ""),
      };
    },
  },

  mirrors: {
    more: true, writes: true,
    run: async ({ s, positionals, dry }) => {
      const names: MirrorName[] = ["jars", "deposits", "bonds", "revolut"];
      const bad = positionals.filter((n) => !names.includes(n as MirrorName));
      if (bad.length) throw new UsageError(`No “${bad.join(" ")}”. Choose from ${names.join(", ")}`);
      const { plan, results } = planMirrors(s.store, positionals.length ? (positionals as MirrorName[]) : undefined, s.rates);
      const lines = results.map(describeMirror);
      if (!dry && !emptyPlan(plan)) await s.commitPlan(plan);
      return { json: { results: lines, dryRun: dry || undefined }, text: `${results.filter((r) => r.rows).map(describeMirror).join("\n") || "Nothing to update"}${dry ? `\n${s.would(plan)}` : ""}` };
    },
  },
};

function accountRows(l: Ledger) {
  return pages.accounts(l).accounts.map((a) => ({
    name: a.title ?? a.externalId, currency: currencyAlpha(a.currency), balance: money(a.net, a.currency),
    transactions: a.transactions, last: a.lastAt?.slice(0, 10) ?? null, connection: a.connectionLabel, bank: a.provider, id: a.id,
  }));
}

const accountTable = (rows: Row[]) =>
  rows.length ? table(rows, ["name", "balance", "transactions", "last", "connection", "id"]) : "No accounts yet";

const kindName = (kind: string | null) => Object.keys(KINDS).find((k) => KINDS[k] === kind) ?? kind;

const LOGIN = {
  "password-command": { type: "string" },
  "no-browser": { type: "boolean" },
} as const;

const GLOBAL = {
  json: { type: "boolean" },
  dry: { type: "boolean" },
  url: { type: "string" },
  email: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

const RENAMED: Record<string, string> = {
  "--hidden": "--left-out", "--hide": "--left-out", "--rename": "--payee", "--description": "--payee", "--priority": "--order",
};

const VALUED = new Set(Object.entries({ ...GLOBAL, ...LOGIN, ...Object.assign({}, ...Object.values(COMMANDS).map((c) => c.options ?? {})) })
  .filter(([, o]) => (o as { type: string }).type === "string")
  .map(([k]) => `--${k}`));

export function tidy(argv: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--") return [...out, ...argv.slice(i)];
    const [, name, value = ""] = /^(--[^=]+)(=[\s\S]*)?$/.exec(argv[i]) ?? [, argv[i]];
    const option = RENAMED[name!] ?? name!;
    const next = argv[i + 1];
    if (value || !VALUED.has(option)) out.push(option + value);
    else if (option === "--left-out") out.push(`${option}=${!next || /^(-|[0-9a-f]{8}-)/i.test(next) ? "yes" : argv[++i]}`);
    else if (next !== undefined && !/^--?[a-z]/i.test(next)) out.push(`${option}=${argv[++i]}`);
    else out.push(option);
  }
  return out;
}

function parsed(args: string[], options: NonNullable<Command["options"]>) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    const option = /'(?:-\w, )?(--?[\w-]+)/.exec(text)?.[1] ?? "";
    if (/^Unknown option/.test(text)) throw new UsageError(`No option ${option}. See: ${ME} --help`);
    throw new UsageError(/does not take/.test(text) ? `${option} takes no value` : `${option} needs a value`);
  }
}

export async function exec(raw: string[], connect = open): Promise<string> {
  const argv = tidy(raw);
  const at = argv.flatMap((a, i) => (a.startsWith("-") ? [] : [i]));
  const words = at.map((i) => argv[i]);
  const first = ALIASES[words[0]] ?? words[0];
  const known = first in COMMANDS || first === "login" || first === "logout" || first === "status";
  if (!first || first === "help" || argv.includes("--help") || argv.includes("-h"))
    return known ? helpFor(first.startsWith("log") ? "login" : first) : HELP;
  if (!known) throw new UsageError(`No command “${words[0]}”. See: ${ME} --help`);
  const see = `See: ${ME} ${first} --help`;

  const pair = `${first} ${words[1] ?? ""}`;
  const key = COMMANDS[pair] ? pair : first;
  const used = at.slice(0, key.split(" ").length);
  const rest = argv.filter((_, i) => !used.includes(i));

  if (first === "login" || first === "logout" || first === "status") {
    const { values, positionals } = parsed(rest, { ...GLOBAL, ...LOGIN });
    if (positionals.length) throw new UsageError(`Too many words: “${positionals.join(" ")}”`);
    return account(first, values);
  }

  const cmd = COMMANDS[key];
  const { values, positionals } = parsed(rest, { ...GLOBAL, ...(cmd.options ?? {}) }) as { values: Record<string, any>; positionals: string[] };
  const needs = cmd.args ?? 0;
  if (positionals.length < needs) throw new UsageError(`Something is missing after “${words.slice(0, used.length).join(" ")}”. ${see}`);
  if (positionals.length > needs && !cmd.more)
    throw new UsageError(needs ? `Too many words. Put a name with spaces in quotes: "${positionals.slice(needs - 1).join(" ")}"` : `No command “${words[0]} ${positionals[0]}”. ${see}`);
  if (values.dry && !cmd.writes) throw new UsageError("--dry is only for commands that change something");

  const s = await connect({ url: values.url, email: values.email });
  const out = await cmd.run({ s, values, positionals, dry: !!values.dry });
  return values.json ? JSON.stringify(out.json, null, 2) : out.text;
}

async function account(which: "login" | "logout" | "status", values: Record<string, any>): Promise<string> {
  const saved = readConfig();
  if (which === "logout") {
    const known = saved.token || saved.email;
    const told = !saved.token || !saved.url || (await tokenLogout(saved.url, saved.token).catch(() => false));
    rmSync(configFile(), { force: true });
    if (!known) return "You’re not signed in";
    return told ? "Signed out" : `Signed out here, but ${saved.url} didn’t answer. Sign out this device in Settings → Devices too.`;
  }
  if (which === "status") {
    const s = await open({ url: values.url, email: values.email });
    const via = saved.token && !usePassword(values) ? "browser" : "password";
    const json = { user: s.email, site: s.base, signIn: via, encryption: s.mode, accounts: s.ledger.accounts.length, transactions: s.ledger.txs.length };
    if (values.json) return JSON.stringify(json, null, 2);
    return `Signed in to ${s.base} as ${s.email}\n${count(json.accounts, "account")}, ${count(json.transactions, "transaction")}${s.mode === "standard" ? "" : ", encrypted"}`;
  }
  const { url } = settings({ url: values.url });
  if (!values.email && !values["password-command"] && !process.env.OKANE_PASSWORD && !process.env.OKANE_PASSWORD_COMMAND)
    return browserLogin(url, saved, { open: !values["no-browser"], json: values.json });
  const email = (values.email ?? process.env.OKANE_EMAIL ?? saved.email)?.trim().toLowerCase();
  if (!email) throw new UsageError("Add --email <email>");
  const passwordCommand = values["password-command"] ?? saved.passwordCommand;
  const s = await signIn(email, { base: url, password: await password(email, passwordCommand ?? process.env.OKANE_PASSWORD_COMMAND) });
  await forget(saved);
  writeConfig({ url, email, ...(passwordCommand ? { passwordCommand } : {}) });
  if (values.json) return JSON.stringify({ user: s.email, site: url, signIn: "password", encryption: s.mode }, null, 2);
  return `Signed in as ${s.email}${passwordCommand ? "" : ". Your password is asked every time."}`;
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
  const api = createApi({ base: url, fetch: send as typeof fetch });
  const name = hostname().split(".")[0] || "a computer";
  const start = await api.cli.start({ publicKey: keys.publicKey, name });
  const opened = opts.open && openBrowser(start.url);
  console.error(
    `${opened ? "Your browser should open. If not, open" : "Open"} this page:\n\n  ${start.url}\n\n` +
      `Check that it shows ${start.code}, then press Allow. Waiting…`,
  );
  const until = Date.now() + start.expiresIn * 1000;
  for (;;) {
    await sleep(start.interval * 1000);
    const r = await api.cli.poll(start.poll);
    if (r.status === "pending" && Date.now() < until) continue;
    if (r.status === "denied") throw new Error("Sign-in refused");
    if (r.status !== "approved") throw new Error(`This code has expired. ${AGAIN}`);
    let key: string | undefined;
    if (r.epk && r.sealed) {
      const secret = await openHandoff(keys, r.epk, r.sealed, start.code);
      key = b64u(secret);
      wipe(secret);
    }
    const s = await tokenSession({ base: url, token: r.token, secret: key ?? null, again: AGAIN });
    await forget(saved);
    writeConfig({ url, email: s.email, token: r.token, ...(key ? { key } : {}) });
    if (opts.json) return JSON.stringify({ user: s.email, site: url, signIn: "browser", encryption: s.mode }, null, 2);
    return `Signed in as ${s.email} for 30 days`;
  }
}

if (import.meta.main) {
  exec(process.argv.slice(2)).then(
    (text) => process.stdout.write(`${text}\n`, () => process.exit(0)),
    (e: unknown) => {
      const { exit, data } = e as { exit?: number; data?: unknown };
      if (data && process.argv.includes("--json")) console.log(JSON.stringify(data, null, 2));
      console.error(errorText(e));
      process.exit(exit ?? (e instanceof UsageError ? 2 : 1));
    },
  );
}
