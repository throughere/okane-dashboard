import { count } from "#lib/count.ts";
import { execSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { countryName, countryOptions } from "#lib/countries.ts";
import { currencyAlpha, currencyCode, currencyExponent, fromMinor, isDisplayCurrency } from "#lib/currency.ts";
import {
  aggregate, boardCurrency, categoryTree, crossRate, DEFAULT_CONFIG, isGroupKey, listAssets, listDashboards, listLibrary, listPlacements, pages, parseConfig,
  pgStamp, prettyKey, runReport, STATUSES, totals, where, windowOf, boardRange, EVERY, EVERY_LABEL, isEvery,
  type Filters, type GroupKey, type Ledger, type Regular, type Tx,
} from "#lib/engine/index.ts";
import { listRegular, payeeKey } from "#lib/engine/regular.ts";
import { deviceNow } from "#lib/time.ts";
import { ruleName } from "#lib/engine/ledger.ts";
import { CATEGORY_COLORS, categoryColor, oneEmoji } from "#lib/category-look.ts";
import { DATE_FORMATS, WEEK_STARTS, weekdayName, weekPlace } from "#lib/dates.ts";
import { NUMBER_FORMATS } from "#lib/numbers.ts";
import { hasWords } from "#lib/fold.ts";
import type { FilterCond, FilterField } from "#lib/filters.ts";
import { FIELDS, OPS } from "#lib/rules/match.ts";
import {
  applyRules, assetFields, clearOverride, CommandError, createAsset, createCashAccount, createCategory, createConnection, createDashboard,
  createGroup, createManualTransaction, createRule, deleteAccount, deleteAsset, deleteCategory, deleteConnection, deleteDashboard,
  deleteGroup, deleteManualTransaction, deleteRegular, deleteRule, deleteWidget, duplicateOnBoard, duplicateWidget, ensureCashConnection, fail, isDay,
  keepCurrency, merge, moveCategory, now, ownCurrency, patch, photoChange, placeWidget, previewRule, renameAccount, renameCategory, renameConnection, restoreRegular,
  saveOverride, saveReport, setRegular, setSettings, toggleRule, unplaceWidget, updateAsset, updateCategory, updateGroup, updateRule,
  type Change, type PhotoChange, type Put,
} from "#lib/client/commands/index.ts";
import {
  emptyPlan, planImport, planMirrors, planUndo, PROVIDERS, readStatements, type MirrorName, type MirrorResult, type Statement,
} from "#lib/bank/index.ts";
import { sameName } from "#lib/bank/accounts.ts";
import { b64u, handoffKeys, openHandoff, wipe } from "#lib/crypto/index.ts";
import { createApi } from "#lib/client/api.ts";
import { askPassword, errorText, listed, send, signIn, tokenLogout, tokenSession, UsageError, type Session } from "./_cli.ts";
import {
  BOARD_OPTIONS, CHART_WORDS, periodOf, periodWord, SHOW_WORDS, SORT_WORDS, WIDGET_OPTIONS, widgetConfig, widgetWords, WIDTH_WORDS, widthFrom, widthWord,
} from "./_widgets.ts";

const ME = process.env.OKANE_CLI_NAME || "bun run okane";
const NO_RATES = `Some amounts have no exchange rate. Update rates: ${ME} rates refresh`;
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
  rules show <rule>      one rule
  regular                subscriptions and regular payments, the next one first
      --all              also the stopped ones
      --currency USD
  regular show <payment> one of them, with everything paid
  regular ignored        deleted ones that Okane won’t find again
  things                 things you own
      --currency USD
  things show <thing>    one thing
  dashboards             dashboards
  dashboards show <dashboard>   its widgets, in their order
  widgets                all widgets
  widgets show <widget>  its settings and numbers
      --on <dashboard>   with the period and currency of this dashboard
  settings               settings
  rates <currency>       exchange rate
      --to EUR --date 2026-12-01 --amount 100
  rates refresh          get the latest exchange rates

Change (add --dry to see what would change, without saving)
  tx set <id> [<id> ...]
                         change one or several transactions
      --category <name> --payee <name> --note <text> --amount -120.50
      --date "2026-12-01 14:30" --left-out yes|no
      --status completed|pending|info-only
  tx revert <id> [<id> ...]
                         undo your edits
  tx add                 add a cash entry
      --account <cash account> --amount -120.50
      --date 2026-12-01 --payee <name> --category <name> --note <text>
  tx delete <id> [<id> ...] --yes
                         only cash entries
  categories add <name> [--group <group>] [--icon 🛒] [--colour green]
  categories set <name>  only what you add changes
      --name <new name> --group <group> --icon 🛒 --colour green|#4f9d69
  categories rename <name> <new name>
                         a name that already exists merges the two
  categories move <name> [--group <group>]
                         without --group: in no group
  categories delete <name> [--move-to <category>] --yes
  groups add <name> [--kind spending|income|transfers]
  groups set <name> [--name <new name>] [--kind spending|income|transfers]
  groups rename <name> <new name>
  groups delete <name> --yes
  rules preview          transactions a rule would match
      --when "payee contains silpo" [--when ...] [--any]
  rules add              all conditions must match, or any of them with --any
      --name <name> --when "payee contains silpo" [--when ...] [--any]
      --category <name> --payee <new name> --left-out --priority 100 --on no
  rules set <rule>       only what you add changes
      --name <name> --priority 10 --on yes|no --any|--all
      --when "payee contains silpo" [--when ...]   replaces all conditions
      --category <name> --payee <new name> --left-out yes|no
  rules enable <rule>
  rules disable <rule>
  rules delete <rule> --yes
  accounts rename <account> <new name>
  accounts add-cash <name> [--currency EUR]
  accounts delete <account> --yes
  connections add <bank> [--name <name>]
                         ${PROVIDERS.slice(0, 3).map((p) => p.id).join(", ")},
                         ${PROVIDERS.slice(3).map((p) => p.id).join(", ")}
  connections rename <connection> <new name>
  connections undo <connection> --yes
                         undo the last import
  connections delete <connection> --yes
  import <file>          add transactions from a bank statement
      --connection <connection>
      --account <account> or --new-account <name>
      --part <card or currency>   if the file has several
  mirrors                update jars, deposits, bonds and investments
  regular add <payee> --every month
                         a payment Okane didn’t find itself
  regular set <payment> --every year
                         how often: ${EVERY.join(", ")}
  regular delete <payment> --yes
                         its transactions stay, Okane won’t find it again
  regular bring-back <payment>
  things add <name> --price 1200
  things set <thing>     only what you add changes
      --name <new name> --price 1200 --currency USD --bought 2026-12-01
      --new-today 900 --used-today 600 --note <text>
      --photo <file or https link>
      --tx <id> [--tx ...]   the transactions it was paid with
      --sold 500 --sold-on 2026-12-01   only for things set
  things delete <thing> --yes
  dashboards add <name>
  dashboards set <dashboard>
      --name <new name> --currency USD --period 12m
      --from 2026-01-01 --to 2026-12-31   instead of --period
  dashboards delete <dashboard> --yes
                         its widgets stay in widgets
  widgets add <name> --on <dashboard> [settings] [--width half]
  widgets set <widget> [--name <new name>] [settings]
                         changes on every dashboard that has it
  widgets copy <widget> [--on <dashboard>]
  widgets place <widget> --on <dashboard> [--width half] [--position 1]
                         add it, or change its width or place
  widgets remove <widget> --on <dashboard>
                         off this dashboard, it stays in widgets
  widgets delete <widget> --yes
  settings set --country Czechia --currency CZK --second-currency EUR
      --date-format DD.MM.YYYY --number-format "1 234,56" --week-start Monday

Filters for tx and summary
      --from 2026-12-01 --to 2026-12-31 --search <text in payee>
      --category <name> --uncategorised --account <account>
      --direction in|out

Settings of a widget
      --chart    ${CHART_WORDS.slice(0, 6).join(", ")},
                 ${CHART_WORDS.slice(6).join(", ")}
      --show     ${SHOW_WORDS.join(", ")}
      --by       ${BY.slice(0, 6).join(", ")},
                 ${BY.slice(6).join(", ")}
      --split    for stacked and area, the same words as --by
      --period   dashboard, this-month, last-month, this-year, last-year,
                 all, 12m, 2y or 2026-11, or --from and --to
      --compare  none, previous, year
      --sort     ${SORT_WORDS.join(", ")}
      --limit 10|all --currency USD|dashboard --running-total yes|no
      --columns both|net --amounts yes|no
      --shift -5,-5         move the start and end of the period, days
      --month-shift -5,-5   move the start and end of each month, days
      --search <text in payee>
      --only "category Groceries" [--only ...]     category, group,
      --except "account Black" [--except ...]      bank or account
                 --only joins different kinds with and, --except with or.
                 To change that: --only "or account Black"
      --width    ${WIDTH_WORDS.join(", ")}

Conditions for --when: "<field> <test> <value>"
      fields  ${FIELDS.map((f) => fieldName(f.id)).join(", ")}
      tests   ${OPS.slice(0, 5).map((o) => o.id).join(", ")},
              ${OPS.slice(5).map((o) => o.id).join(", ")}

Everything goes by name or ID, transactions only by ID. Names with spaces
need quotes. An empty value clears: --note "", --group "", --icon "".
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
    ...(command === "widgets" ? [section("Settings of a widget")] : []),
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
  const digits = currencyExponent(currencyCode(currency) ?? 0);
  return n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace("-", "−");
};

type Row = Record<string, unknown>;

const MONEY = new Set(["amount", "balance", "income", "spending", "net", "price", "newToday", "usedToday", "leftToPay", "sold", "perMonth", "perYear"]);
const SHOWN = new Set(["perMonth", "perYear"]);
const HEADERS: Record<string, string> = {
  id: "ID", last: "Last used", latest: "Last used", imported: "Last import", leftOut: "Left out",
  newToday: "New today", usedToday: "Used today", leftToPay: "Left to pay", every: "How often", perMonth: "Per month", perYear: "Per year", categoryGroup: "Group", provider: "Bank", mcc: "Shop type", count: "Transactions", kind: "Type", icon: "Emoji", sets: "Then",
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
    return currency && !SHOWN.has(key) ? `${signed(v, currency)} ${currency}` : signed(v, unit ?? "");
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

const dayAndTime = (v: string | undefined) => (day(v?.slice(0, 10), "date"), v);

const bankOf = (name: string) =>
  PROVIDERS.find((p) => p.id === name.toLowerCase() || sameName(p.label, name))?.id ?? fail(`No bank “${name}”. Choose from ${PROVIDERS.map((p) => p.id).join(", ")}`);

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

function named<T extends { id: string }>(list: T[], ref: string, nameOf: (x: T) => string, word: string, where = `${word}s`): T {
  const name = ref.trim().toLowerCase();
  const byId = list.find((x) => x.id === name);
  const hits = byId ? [byId] : list.filter((x) => nameOf(x).trim().toLowerCase() === name);
  if (!hits.length) fail(`No ${word} “${ref}”. See: ${ME} ${where}`);
  if (hits.length > 1) fail(`${count(hits.length, word)} are called “${ref}”. Use the ID instead. See: ${ME} ${where}`);
  return hits[0];
}

const ruleOf = (l: Ledger, ref: string) => named(l.rules, ref, ruleName, "rule");
const thingOf = (l: Ledger, ref: string) => named(l.assets, ref, (a) => a.body.name, "thing");
const boardOf = (l: Ledger, ref: string) => named(l.dashboards, ref, (d) => d.body.name, "dashboard");
const widgetOf = (l: Ledger, ref: string) => named(l.widgets, ref, (w) => w.body.name, "widget");

const KINDS: Record<string, string> = { spending: "expense", income: "income", transfers: "transfer" };

function kindOf(v: string | undefined) {
  if (v === undefined || Object.values(KINDS).includes(v)) return v;
  return KINDS[v.toLowerCase()] ?? (() => { throw new UsageError(`--kind can be ${listed(Object.keys(KINDS)).replace(" and ", " or ")}`); })();
}

function currencyOf(alpha: string): number {
  return currencyCode(alpha.trim().toUpperCase()) ?? fail(`No currency “${alpha}”. Use a code like EUR`);
}

function displayCurrency(alpha: string): number {
  const code = currencyOf(alpha);
  return isDisplayCurrency(code) ? code : fail(`No exchange rates for ${currencyAlpha(code)}`);
}

function oneOf<T extends string>(known: readonly T[], typed: string | undefined, name: string): T | undefined {
  if (typed === undefined) return undefined;
  return known.find((k) => k.toLowerCase() === typed.trim().toLowerCase()) ?? (() => { throw new UsageError(`--${name} can be ${known.join(", ")}`); })();
}

const countryOf = (name: string) =>
  countryOptions().find((c) => c.value === name.trim().toUpperCase() || sameName(c.label, name))?.value ?? fail(`No country “${name}”`);

const shownIn = (l: Ledger, alpha: string | undefined) => (alpha ? displayCurrency(alpha) : l.currency);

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

function ruleRowOf(x: ReturnType<typeof pages.rules>["rules"][number]) {
  return {
    name: x.name, on: x.enabled, priority: x.priority,
    when: x.conditions.map((c) => `${jsonName(c.field)} ${c.op} ${c.value}`).join(x.match === "any" ? " OR " : " AND "),
    sets: [x.set_category && `category ${x.set_category}`, x.set_description && `payee ${x.set_description}`, x.set_excluded && "left out"].filter(Boolean).join(", "),
    transactions: x.matched, id: x.id,
  };
}

const matchOf = (v: Record<string, any>) => {
  if (v.any && v.all) throw new UsageError("Choose --any or --all, not both");
  return v.any ? "any" : v.all ? "all" : undefined;
};

function lookOf(v: Record<string, any>) {
  if (v.colour && !categoryColor(v.colour)) throw new UsageError(`No colour “${v.colour}”. Choose from ${Object.keys(CATEGORY_COLORS).join(", ")}, or a code like #4f9d69`);
  if (v.icon && oneEmoji(v.icon) !== v.icon.trim()) throw new UsageError("--icon needs one emoji");
  return { color: v.colour, icon: v.icon };
}

const details = (lines: [string, unknown][]) =>
  lines.filter(([, v]) => !isEmpty(v)).map(([k, v]) => `${k.padEnd(15)}  ${String(v).replace(/[\s\p{Cc}]+/gu, " ")}`).join("\n");

const mirrorLine = (r: MirrorResult) => `${r.title}: ${count(r.rows, "transaction")}, ${sumText(Number(r.held), r.currency)}`;

const sumText = (minor: number, currency: number) => `${signed(fromMinor(minor, currency), currencyAlpha(currency))} ${currencyAlpha(currency)}`;

const changes = (options: Record<string, unknown>, values: Record<string, any>) => {
  if (Object.keys(options).every((k) => values[k] === undefined)) throw new UsageError(`Add what to change: ${Object.keys(options).map((k) => `--${k}`).join(", ")}`);
};

const PHOTOS: [type: string, start: RegExp][] = [["image/jpeg", /^ffd8ff/], ["image/png", /^89504e47/], ["image/webp", /^52494646.{8}57454250/]];

async function photoOf(v: string | undefined): Promise<PhotoChange | undefined> {
  if (v === undefined) return undefined;
  if (!v.trim() || /^https?:/i.test(v)) return photoChange({ url: v });
  let bytes: Buffer;
  try {
    bytes = readFileSync(v);
  } catch {
    return fail(`Can’t open ${basename(v)}`);
  }
  const type = PHOTOS.find(([, start]) => start.test(bytes.subarray(0, 12).toString("hex")))?.[0];
  if (!type) fail("The photo must be JPEG, PNG or WebP");
  if (bytes.length > 1_500_000) fail("This photo is too big. It can be up to 1.5 MB.");
  return photoChange({ file: new Blob([new Uint8Array(bytes)], { type }) });
}

const THING = {
  name: { type: "string" }, price: { type: "string" }, currency: { type: "string" }, bought: { type: "string" }, "new-today": { type: "string" },
  "used-today": { type: "string" }, note: { type: "string" }, tx: { type: "string", multiple: true }, photo: { type: "string" },
} as const;

const SOLD = { sold: { type: "string" }, "sold-on": { type: "string" } } as const;

function thingFields(l: Ledger, v: Record<string, any>, old?: Ledger["assets"][number]["body"]) {
  const plain = (minor: number | null | undefined) => (minor == null ? "" : String(fromMinor(minor, old!.currency)));
  const dated = (name: string) => (v[name] ? day(v[name], name) : v[name]);
  const sold = v.sold ?? plain(old?.soldPrice);
  if (v["sold-on"] && !sold) throw new UsageError("Add --sold <price>");
  return assetFields({
    name: v.name ?? old?.name, price: v.price ?? plain(old?.price), currency: v.currency ? displayCurrency(v.currency) : (old?.currency ?? l.currency),
    boughtOn: dated("bought") ?? old?.boughtOn, currentPrice: v["new-today"] ?? plain(old?.currentPrice), usedPrice: v["used-today"] ?? plain(old?.usedPrice),
    note: v.note ?? old?.note, transactionIds: v.tx ? v.tx.filter((id: string) => id.trim()).map((id: string) => txOf(l, id).id) : old?.purchases,
    ...(old ? { soldPrice: sold, soldOn: dated("sold-on") ?? old.soldOn } : {}),
  });
}

function thingRows(l: Ledger, show: number) {
  const { items } = listAssets(l, show);
  return items.map((t) => ({
    name: t.name, price: money(t.price, t.currency), currency: currencyAlpha(t.currency), bought: t.boughtOn,
    newToday: money(t.currentPrice, t.currency), usedToday: money(t.usedPrice, t.currency), leftToPay: money(t.left, t.currency) || null,
    sold: money(t.soldPrice, t.currency), soldOn: t.soldOn, note: t.note, photo: t.photoId ? "file" : t.photo,
    transactions: t.purchases.map((p) => p.id), id: t.id, worth: t.priceShown,
  }));
}

const REGULAR = { every: { type: "string" } } as const;

const regularOf = (l: Ledger, ref: string, show = l.currency) => named(listRegular(l, show).items, ref, (r) => r.payee, "regular payment", "regular --all");

function everyOf(v: string | undefined) {
  if (v !== undefined && !isEvery(v)) throw new UsageError(`--every can be ${listed([...EVERY]).replace(" and ", " or ")}`);
  return v;
}

const regularRow = (r: Regular, show: number) => ({
  payee: r.payee, next: r.next, late: r.late, every: r.every, amount: money(r.amount, r.currency), currency: currencyAlpha(r.currency),
  perMonth: money(r.perMonth, show), perYear: money(r.perYear, show), category: r.category, account: r.account.label,
  state: r.state, id: r.id,
});

const widgetReader = (l: Ledger) => ({
  valuesOf: (field: FilterField, name: string): string[] => {
    const typed = name.toLowerCase();
    if (field === "category") return [typed === "uncategorised" ? "" : categoryOf(l, name).body.name];
    if (field === "categoryGroup") return [typed === "none" ? "" : groupOf(l, name).body.name];
    if (field === "account") return accountIds(l, name);
    const bank = Object.entries(pages.PROVIDER_LABELS).find(([id, label]) => id === typed || label.toLowerCase() === typed);
    return [bank?.[0] ?? fail(`No bank “${name}”`)];
  },
  currency: displayCurrency,
  yesNo: (v: string, name: string) => yesNo(v, name)!,
});

const widgetSettings = (l: Ledger, config: ReturnType<typeof parseConfig>) =>
  widgetWords(config, (field, value) =>
    field === "account" ? (l.accountById.get(value)?.label ?? value)
    : field === "provider" ? (pages.PROVIDER_LABELS[value] ?? value)
    : value || (field === "category" ? "uncategorised" : "none"));

function onBoard(l: Ledger, ref: string | undefined) {
  if (ref) return boardOf(l, ref);
  if (l.dashboards.length === 1) return l.dashboards[0];
  throw new UsageError("Add --on <dashboard>");
}

function placed(l: Ledger, widgetId: string, dashboardId: string, v: Record<string, any>): Change {
  const w = widthFrom(v.width), position = wholeOf(v.position, "position", 1);
  const docs = new Map(l.placements.map((p) => [p.id, p]));
  const list = listPlacements(l, dashboardId);
  const at = list.findIndex((p) => p.widgetId === widgetId);
  const added = at < 0 ? placeWidget(l, { widgetId, dashboardId, w }) : null;
  if (!added && w === undefined && position === undefined) fail(`Already on ${l.dashboards.find((d) => d.id === dashboardId)!.body.name}. Add --width or --position`);
  const id = added?.id ?? list[at].id;
  const order = list.map((p) => p.id).filter((x) => x !== id);
  order.splice(position === undefined ? (at < 0 ? order.length : at) : position - 1, 0, id);
  const puts = order.flatMap((x, sort): Put[] => {
    if (x === id && added) return [{ ...added.puts[0], body: { ...(added.puts[0] as Put<"placement">).body, sort } } as Put];
    const doc = docs.get(x)!;
    const body = { sort, w: x === id ? (w ?? doc.body.w) : doc.body.w };
    return body.sort === doc.body.sort && body.w === doc.body.w ? [] : [patch("placement", doc, body)];
  });
  return { puts, deletes: [], message: added?.message ?? "Saved" };
}

type Command = {
  options?: NonNullable<Parameters<typeof parseArgs>[0]>["options"];
  args?: number;
  more?: boolean;
  writes?: boolean;
  run: (o: { s: Session; values: Record<string, any>; positionals: string[]; dry: boolean }) => Promise<Out> | Out;
};

const ALIASES: Record<string, string> = { transactions: "tx", group: "groups", category: "categories", rule: "rules", account: "accounts", connection: "connections", rate: "rates", transaction: "tx", thing: "things", dashboard: "dashboards", widget: "widgets", subscriptions: "regular", subscription: "regular" };

const STATUS_WORDS: Record<string, string> = { completed: "booked", pending: "pending", "info-only": "information" };
const wordOf = (status: string) => Object.keys(STATUS_WORDS).find((k) => STATUS_WORDS[k] === status)!.replace("-", " ");

const TX_SET = {
  category: { type: "string" }, payee: { type: "string" }, note: { type: "string" }, "left-out": { type: "string" },
  amount: { type: "string" }, date: { type: "string" }, status: { type: "string" },
} as const;

const CATEGORY = { name: { type: "string" }, group: { type: "string" }, icon: { type: "string" }, colour: { type: "string" } } as const;

const RULE = {
  name: { type: "string" }, when: { type: "string", multiple: true }, any: { type: "boolean" }, all: { type: "boolean" }, category: { type: "string" },
  payee: { type: "string" }, "left-out": { type: "string" }, priority: { type: "string" }, on: { type: "string" },
} as const;

const SETTINGS = {
  country: { type: "string" }, currency: { type: "string" }, "second-currency": { type: "string" },
  "date-format": { type: "string" }, "number-format": { type: "string" }, "week-start": { type: "string" },
} as const;

const COMMANDS: Record<string, Command> = {
  overview: {
    options: { currency: { type: "string" } },
    run: ({ s, values }) => {
      const l = s.ledger;
      const to = shownIn(s.ledger, values.currency);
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
      return said(await write(s, createCashAccount(s.ledger, { connectionId: cash.id, title, currency: values.currency && String(currencyOf(values.currency)) }), dry));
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
    args: 1, writes: true, options: { name: { type: "string" }, label: { type: "string" } },
    run: async ({ s, values, positionals: [bank], dry }) => said(await write(s, createConnection(s.ledger, { provider: bankOf(bank), label: values.name ?? values.label }), dry)),
  },
  "connections rename": {
    args: 2, writes: true,
    run: async ({ s, positionals: [ref, label], dry }) => said(await write(s, renameConnection(s.ledger, { id: connectionOf(s.ledger, ref).id, label }), dry)),
  },
  "connections undo": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const c = connectionOf(s.ledger, ref);
      const undo = planUndo(s.store, c.id);
      if (!undo) return said("Nothing to undo");
      const edited = undo.changed ? `, ${undo.changed.toLocaleString("en-GB")} of them edited` : "";
      if (dry) return said(s.would(undo.plan));
      if (!values.yes) fail(`Undo the last import of “${c.body.label}”? It deletes ${count(undo.removed, "transaction")}${edited}. Add --yes`);
      await s.commitPlan(undo.plan);
      return said("Import undone", { removed: undo.removed });
    },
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
        rules: s.ledger.rules.filter((r) => t.rule?.ruleIds.includes(r.id)).map(ruleName),
        edited: t.edited,
        bank: { date: pgStamp(Date.parse(b.date)), amount: money(b.amount, b.currency), payee: b.description, category: b.category, mcc: b.mcc, status: b.status },
        edit: b.edit && Object.fromEntries(Object.entries(b.edit).map(([k, v]) => [jsonName(k), v])),
      };
      const other = <T,>(bank: T, now: T) => (bank === now || isEmpty(bank) ? null : bank);
      const lines: [string, unknown][] = [
        ["Date", json.date],
        ["Amount", sumText(t.amount, t.currency)],
        ["Original amount", b.originalCurrency != null && b.originalCurrency !== t.currency ? sumText(b.originalAmount ?? 0, b.originalCurrency) : null],
        ["Payee", json.payee || EMPTY.payee],
        ["Category", json.category ?? EMPTY.category],
        [json.rules.length > 1 ? "Rules" : "Rule", json.rules.join(", ")],
        ["Account", t.account.label],
        ["Note", json.note],
        ["Left out", t.excluded ? "yes" : null],
        ["Status", t.status === "booked" ? null : wordOf(t.status)],
        ["Shop type", b.mcc],
        ["Bank’s date", other(pgStamp(Date.parse(b.date)).slice(0, 16), json.date)],
        ["Bank’s amount", other(sumText(b.amount, b.currency), sumText(t.amount, t.currency))],
        ["Bank’s payee", other(b.description, json.payee)],
        ["Bank’s category", other(b.category, json.category)],
        ["ID", t.id],
      ];
      return { json, text: details(lines) };
    },
  },
  "tx set": {
    args: 1, more: true, writes: true,
    options: TX_SET,
    run: async ({ s, values, positionals, dry }) => {
      changes(TX_SET, values);
      const l = s.ledger;
      const status = values.status && (STATUS_WORDS[values.status] ?? values.status);
      if (status !== undefined && !STATUSES.includes(status)) throw new UsageError(`--status can be ${Object.keys(STATUS_WORDS).join(", ")}`);
      const category = values.category ? categoryOf(l, values.category).body.name : values.category;
      const leftOut = yesNo(values["left-out"], "left-out");
      const ids = [...new Set(positionals)].map((id) => txOf(l, id).id);
      const msg = await write(s, merge(...ids.map((id) => {
        const t = l.txById.get(id)!;
        return saveOverride(l, {
          id,
          date: dayAndTime(values.date) ?? new Date(t.at).toISOString(),
          amount: values.amount ?? String(fromMinor(t.amount, t.currency)),
          description: values.payee ?? t.description ?? "",
          category: category ?? t.category ?? "",
          status: status ?? t.status,
          note: values.note ?? t.doc.body.edit?.note ?? "",
          excluded: leftOut ?? t.excluded,
        });
      })), dry);
      const saved = ids.flatMap((id) => s.ledger.txById.get(id) ?? []);
      return {
        json: { message: msg, ...(ids.length > 1 ? { transactions: saved.map(txRow) } : { transaction: saved[0] ? txRow(saved[0]) : null }) },
        text: `${msg}${dry ? "" : `\n\n${table(saved.map(txCells), TX.slice(0, -1))}`}`,
      };
    },
  },
  "tx revert": {
    args: 1, more: true, writes: true,
    run: async ({ s, positionals, dry }) => said(await write(s, merge(...positionals.map((id) => clearOverride(s.ledger, { id: txOf(s.ledger, id).id }))), dry)),
  },
  "tx delete": {
    args: 1, more: true, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals, dry }) => {
      const ids = [...new Set(positionals)].map((id) => txOf(s.ledger, id).id);
      const gone = merge(...ids.map((id) => deleteManualTransaction(s.ledger, { id })));
      if (!values.yes && !dry) fail(`Delete ${count(ids.length, "transaction")}? Add --yes`);
      return said(await write(s, gone, dry));
    },
  },
  "tx add": {
    writes: true,
    options: { account: { type: "string" }, amount: { type: "string" }, date: { type: "string" }, payee: { type: "string" }, category: { type: "string" }, note: { type: "string" } },
    run: async ({ s, values, dry }) => {
      if (!values.account || values.amount === undefined) throw new UsageError("Add --account and --amount");
      const a = oneAccount(s.ledger, values.account);
      const c = createManualTransaction(s.ledger, {
        accountId: a.id, amount: values.amount, date: dayAndTime(values.date) ?? deviceNow(),
        description: values.payee, category: values.category && categoryOf(s.ledger, values.category).body.name,
      });
      if (values.note?.trim()) (c.puts[0] as Put<"transaction">).body.edit = { note: values.note.trim() };
      return said(await write(s, c, dry), dry ? {} : { id: c.id });
    },
  },

  summary: {
    args: 1,
    options: { ...FILTERS, currency: { type: "string" }, limit: { type: "string" } },
    run: ({ s, values, positionals: [name] }) => {
      const by = fieldId(name);
      if (!isGroupKey(by)) throw new UsageError(`No summary by “${name}”. Choose from ${BY.join(", ")}`);
      const l = s.ledger;
      const to = shownIn(s.ledger, values.currency);
      const time = ["month", "year", "weekday", "day"].includes(by);
      const rows = aggregate(l, by as GroupKey, filtersOf(l, values, to)).filter((r) => r.count);
      if (by === "weekday") rows.sort((a, b) => weekPlace(+a.key, l.weekStart) - weekPlace(+b.key, l.weekStart));
      if (!time) rows.sort((a, b) => Math.abs(b.expense) + Math.abs(b.income) - (Math.abs(a.expense) + Math.abs(a.income)));
      const limit = wholeOf(values.limit, "limit", 1) ?? 30;
      const key = jsonName(by), unit = currencyAlpha(to);
      const shown = (time ? rows.slice(-limit) : rows.slice(0, limit)).map((r) => ({
        [key]: by === "month" ? r.key : by === "account" || by === "description" ? r.key || "—" : prettyKey(by as GroupKey, r.key, "YYYY-MM-DD"),
        income: money(r.income, to), spending: money(r.expense, to), net: money(r.total, to), count: r.count,
        missingRates: r.missing || undefined,
      }));
      return {
        json: { currency: unit, groups: rows.length, rows: shown },
        text: !shown.length ? "Nothing found" : [
          table(shown.map((r) => ({ ...r, [key]: r[key] === "—" && key in EMPTY ? null : r[key], unit })), [key, "income", "spending", "net", "count"]),
          `All in ${unit}${shown.length < rows.length ? `. ${shown.length} of ${rows.length}, for more: --limit ${rows.length}` : ""}`,
          ...(shown.some((r) => r.missingRates) ? [NO_RATES] : []),
        ].join("\n"),
      };
    },
  },

  categories: {
    run: ({ s }) => {
      const t = categoryTree(s.ledger);
      const rows = [
        ...t.groups.flatMap((g) => g.categories.map((c) => ({ category: c.name, group: g.name, kind: g.kind, icon: c.icon, colour: c.color, transactions: c.transactions, rules: c.rules }))),
        ...t.ungrouped.map((c) => ({ category: c.name, group: null, kind: null, icon: c.icon, colour: c.color, transactions: c.transactions, rules: c.rules })),
      ];
      const json = { groups: t.groups.map((g) => ({ name: g.name, kind: g.kind, categories: g.categories.map((c) => c.name) })), categories: rows, notACategory: t.stray, uncategorised: t.uncategorised };
      const text = [
        rows.length ? table(rows.map((r) => ({ ...r, kind: kindName(r.kind) })), ["category", "group", "kind", "icon", "colour", "transactions", "rules"]) : "No categories yet",
        ...(t.stray.length ? [`Not in your list: ${t.stray.map((x) => `${x.name} (${count(x.transactions, "transaction")})`).join(", ")}`] : []),
        `Uncategorised: ${count(t.uncategorised, "transaction")}`,
      ].join("\n");
      return { json, text };
    },
  },
  "categories add": {
    args: 1, writes: true, options: { group: CATEGORY.group, icon: CATEGORY.icon, colour: CATEGORY.colour },
    run: async ({ s, values, positionals: [name], dry }) =>
      said(await write(s, createCategory(s.ledger, { name, groupId: values.group ? groupOf(s.ledger, values.group).id : undefined, ...lookOf(values) }), dry)),
  },
  "categories set": {
    args: 1, writes: true, options: CATEGORY,
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes(CATEGORY, values);
      const l = s.ledger;
      const c = categoryOf(l, ref);
      const look = lookOf(values);
      const set = updateCategory(l, {
        id: c.id, name: values.name ?? c.body.name, groupId: values.group === undefined ? c.body.groupId : values.group && groupOf(l, values.group).id,
        color: look.color ?? c.body.color, icon: look.icon ?? c.body.icon,
      });
      if (set.deletes.length) fail(`“${values.name}” already exists. To merge them: ${ME} categories rename`);
      return said(await write(s, set, dry));
    },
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
  "groups set": {
    args: 1, writes: true, options: { name: { type: "string" }, kind: { type: "string" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes({ name: 1, kind: 1 }, values);
      return said(await write(s, updateGroup(s.ledger, { id: groupOf(s.ledger, ref).id, name: values.name, kind: kindOf(values.kind) }), dry));
    },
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
      const rows = r.rules.map(ruleRowOf);
      const shown = r.rules.map((x) => ({
        rule: x.name, on: x.enabled, priority: x.priority, transactions: x.matched, id: x.id,
        when: x.conditions.map(conditionText).join(x.match === "any" ? " or " : " and "),
        sets: [x.set_category, x.set_description && `payee ${x.set_description}`, x.set_excluded && "left out"].filter(Boolean).join(", "),
      }));
      return {
        json: { rules: rows, uncategorisedLeft: r.unmatched },
        text: `${rows.length ? table(shown, ["rule", "when", "sets", "transactions", "priority", "on", "id"]) : "No rules yet"}\nUncategorised: ${count(r.unmatched, "transaction")}`,
      };
    },
  },
  "rules show": {
    args: 1,
    run: ({ s, positionals: [ref] }) => {
      const { id } = ruleOf(s.ledger, ref);
      const x = pages.rules(s.ledger).rules.find((r) => r.id === id)!;
      const conditions = x.conditions.map((c) => `${jsonName(c.field)} ${c.op} ${c.value}`);
      const json = {
        ...ruleRowOf(x), match: x.match, conditions, category: x.set_category, payee: x.set_description, leftOut: x.set_excluded === true,
      };
      return {
        json,
        text: details([
          ["Rule", x.name], ["When", x.conditions.map(conditionText).join(x.match === "any" ? " or " : " and ")], ["Category", x.set_category],
          ["Payee", x.set_description], ["Left out", x.set_excluded ? "yes" : null], ["Priority", x.priority], ["On", x.enabled ? "yes" : "no"],
          ["Transactions", x.matched.toLocaleString("en-GB")], ["ID", x.id],
        ]),
      };
    },
  },
  "rules add": {
    writes: true, options: RULE,
    run: async ({ s, values, dry }) => {
      if (!values.name) throw new UsageError("Add --name");
      return said(await write(s, createRule(s.ledger, {
        name: values.name, conditions: conditionsOf(values.when), match: matchOf(values),
        setCategory: values.category && categoryOf(s.ledger, values.category).body.name, setDescription: values.payee,
        setExcluded: yesNo(values["left-out"], "left-out"), priority: values.priority, enabled: yesNo(values.on, "on"),
      }), dry));
    },
  },
  "rules set": {
    args: 1, writes: true, options: RULE,
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes(RULE, values);
      const { id, body: b } = ruleOf(s.ledger, ref);
      return said(await write(s, updateRule(s.ledger, {
        id, name: values.name ?? b.name, conditions: values.when ? conditionsOf(values.when) : (b.conditions ?? []), match: matchOf(values) ?? b.match,
        setCategory: values.category ? categoryOf(s.ledger, values.category).body.name : (values.category ?? b.setCategory),
        setDescription: values.payee ?? b.setDescription, setExcluded: yesNo(values["left-out"], "left-out") ?? b.setExcluded,
        priority: values.priority ?? b.priority, enabled: yesNo(values.on, "on"),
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
      return said(await write(s, deleteRule(s.ledger, { id: r.id }), dry));
    },
  },
  "rules apply": {
    run: ({ s }) => said(applyRules(s.ledger).message ?? "Applied"),
  },

  regular: {
    options: { currency: { type: "string" }, all: { type: "boolean" } },
    run: ({ s, values }) => {
      const show = shownIn(s.ledger, values.currency), unit = currencyAlpha(show);
      const { items, missingRates } = listRegular(s.ledger, show);
      const active = items.filter((r) => r.state === "active");
      const payments = (values.all ? items : active).map((r) => regularRow(r, show));
      const sum = (key: "perMonth" | "perYear") => money(active.reduce((n, r) => n + r[key], 0), show)!;
      const json = { payments, currency: unit, perMonth: sum("perMonth"), perYear: sum("perYear"), missingRates };
      const rows = payments.map((p) => ({ ...p, every: EVERY_LABEL[p.every], unit }));
      const text = rows.length
        ? `${table(rows, ["next", "payee", "every", "amount", "perMonth", "perYear", "account", ...(values.all ? ["state"] : []), "id"])}\n` +
          `Total: ${signed(json.perMonth, unit)} ${unit} per month, ${signed(json.perYear, unit)} ${unit} per year${missingRates ? `\n${NO_RATES}` : ""}`
        : "No regular payments yet";
      return { json, text };
    },
  },
  "regular show": {
    args: 1, options: { currency: { type: "string" } },
    run: ({ s, values, positionals: [ref] }) => {
      const show = shownIn(s.ledger, values.currency), unit = currencyAlpha(show);
      const r = regularOf(s.ledger, ref, show), row = regularRow(r, show);
      const change = r.change && { date: r.change.day, from: money(r.change.from, r.change.currency), to: money(r.change.to, r.change.currency), currency: currencyAlpha(r.change.currency) };
      const payments = r.payments.map((p) => ({ date: p.day, payee: p.payee, amount: money(p.amount, p.currency), currency: currencyAlpha(p.currency), category: p.category, account: p.account, id: p.id }));
      const paid = money(r.paid, show);
      const { currency, ...rest } = row, plain = (n: number, code = currency) => `${signed(n, code)} ${code}`;
      return {
        json: { ...rest, currency, shownIn: unit, paid, priceChange: change, payments },
        text: `${details([
          ["Payee", row.payee], ["How often", EVERY_LABEL[r.every]], ["Next payment", row.next], ["State", r.state === "active" ? null : row.state],
          ["Last amount", plain(row.amount!)],
          ["New price", change && `${plain(change.from!, change.currency)} → ${plain(change.to!, change.currency)} on ${change.date}`],
          ["Per month", plain(row.perMonth!, unit)], ["Per year", plain(row.perYear!, unit)], ["Paid in total", plain(paid!, unit)],
          ["Category", row.category], ["Account", row.account], ["ID", row.id],
        ])}\n\n${table(payments.slice().reverse(), ["date", "amount", "payee", "id"])}`,
      };
    },
  },
  "regular add": {
    args: 1, writes: true, options: { every: REGULAR.every },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const every = everyOf(values.every);
      if (!every) throw new UsageError("Add --every month");
      const { items, free } = listRegular(s.ledger, s.ledger.currency), key = payeeKey(ref);
      const known = items.find((r) => payeeKey(r.payee) === key);
      if (known) fail(`“${known.payee}” is already there. Change it: ${ME} regular set`);
      const payee = free.find((p) => payeeKey(p) === key) ?? fail(`No spending with the payee “${ref}”. See: ${ME} tx --search`);
      return said(await write(s, setRegular(s, { payee, amount: null, currency: null, every }), dry));
    },
  },
  "regular set": {
    args: 1, writes: true, options: REGULAR,
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes(REGULAR, values);
      const r = regularOf(s.ledger, ref);
      return said(await write(s, setRegular(s, { ...r.target, every: everyOf(values.every) }), dry));
    },
  },
  "regular delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const r = regularOf(s.ledger, ref);
      if (!values.yes && !dry) fail(`Delete “${r.payee}”? Its transactions stay. Add --yes`);
      return said(await write(s, deleteRegular(s, r), dry));
    },
  },
  "regular ignored": {
    run: ({ s }) => {
      const rows = listRegular(s.ledger, s.ledger.currency).ignored.map((i) => ({
        payee: i.payee, amount: i.currency == null ? null : money(-i.amount!, i.currency), currency: i.currency == null ? null : currencyAlpha(i.currency), id: i.id,
      }));
      return { json: rows, text: rows.length ? table(rows, ["payee", "amount", "id"]) : "Nothing ignored" };
    },
  },
  "regular bring-back": {
    args: 1, writes: true,
    run: async ({ s, positionals: [ref], dry }) => {
      const i = named(listRegular(s.ledger, s.ledger.currency).ignored, ref, (x) => x.payee, "ignored payment", "regular ignored");
      return said(await write(s, restoreRegular(s, { id: i.id }), dry));
    },
  },

  things: {
    options: { currency: { type: "string" } },
    run: ({ s, values }) => {
      const show = shownIn(s.ledger, values.currency), unit = currencyAlpha(show);
      const rows = thingRows(s.ledger, show);
      const total = money(rows.reduce((n, t) => n + t.worth, 0), show);
      const things = rows.map(({ worth: _, ...t }) => t);
      return {
        json: { things, total, currency: unit },
        text: things.length
          ? `${table(things, ["name", "price", "bought", "newToday", "usedToday", "leftToPay", "sold", "id"])}\nTotal: ${signed(total!, unit)} ${unit}`
          : "No things yet",
      };
    },
  },
  "things show": {
    args: 1,
    run: ({ s, positionals: [ref] }) => {
      const { id } = thingOf(s.ledger, ref);
      const { worth: _, ...t } = thingRows(s.ledger, s.ledger.currency).find((x) => x.id === id)!;
      const priced = (n: number | null) => (n == null ? null : `${signed(n, t.currency)} ${t.currency}`);
      return {
        json: t,
        text: details([
          ["Thing", t.name], ["Price", priced(t.price)], ["Bought", t.bought], ["New today", priced(t.newToday)], ["Used today", priced(t.usedToday)],
          ["Left to pay", priced(t.leftToPay)], ["Sold for", priced(t.sold)], ["Sold on", t.soldOn], ["Note", t.note], ["Photo", t.photo],
          ["Transactions", t.transactions.join(", ")], ["ID", t.id],
        ]),
      };
    },
  },
  "things add": {
    args: 1, writes: true, options: THING,
    run: async ({ s, values, positionals: [name], dry }) => {
      const c = createAsset(s, thingFields(s.ledger, { ...values, name }), await photoOf(values.photo));
      return said(await write(s, c, dry), dry ? {} : { id: c.id });
    },
  },
  "things set": {
    args: 1, writes: true, options: { ...THING, ...SOLD },
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes({ ...THING, ...SOLD }, values);
      const t = thingOf(s.ledger, ref);
      return said(await write(s, updateAsset(s, { ...thingFields(s.ledger, values, t.body), id: t.id }, await photoOf(values.photo)), dry));
    },
  },
  "things delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const t = thingOf(s.ledger, ref);
      if (!values.yes && !dry) fail(`Delete “${t.body.name}”? Add --yes`);
      return said(await write(s, deleteAsset(s.ledger, { id: t.id }), dry));
    },
  },

  dashboards: {
    run: ({ s }) => {
      const rows = listDashboards(s.ledger).map((d) => ({
        name: d.body.name, period: periodWord(boardRange(d.body.range)), currency: currencyAlpha(boardCurrency(s.ledger, d)),
        widgets: listPlacements(s.ledger, d.id).length, id: d.id,
      }));
      return { json: rows, text: rows.length ? table(rows, ["name", "period", "currency", "widgets", "id"]) : "No dashboards yet" };
    },
  },
  "dashboards show": {
    args: 1,
    run: ({ s, positionals: [ref] }) => {
      const d = boardOf(s.ledger, ref);
      const widgets = listPlacements(s.ledger, d.id).map((p, i) => {
        const { chart, show, by, period } = widgetSettings(s.ledger, p.config);
        return { position: i + 1, widget: p.name, chart, show, by, period, width: widthWord(p.w), id: p.widgetId };
      });
      const json = { name: d.body.name, period: periodWord(boardRange(d.body.range)), currency: currencyAlpha(boardCurrency(s.ledger, d)), id: d.id, widgets };
      return {
        json,
        text: `${details([["Dashboard", json.name], ["Period", json.period], ["Currency", json.currency], ["ID", d.id]])}\n\n` +
          (widgets.length ? table(widgets, ["position", "widget", "chart", "show", "by", "period", "width", "id"]) : "No widgets yet"),
      };
    },
  },
  "dashboards add": {
    args: 1, writes: true, options: BOARD_OPTIONS,
    run: async ({ s, values, positionals: [name], dry }) => {
      const c = createDashboard(s.ledger, { name });
      Object.assign((c.puts[0] as Put<"dashboard">).body, boardFields(s.ledger, values));
      return said(await write(s, c, dry), dry ? {} : { id: c.id });
    },
  },
  "dashboards set": {
    args: 1, writes: true, options: { name: { type: "string" }, ...BOARD_OPTIONS },
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes({ name: 1, ...BOARD_OPTIONS }, values);
      const d = boardOf(s.ledger, ref);
      if (values.name !== undefined && !values.name.trim()) fail("Enter a name");
      const own = patch("dashboard", d, { ...boardFields(s.ledger, values), ...(values.name && { name: values.name.trim() }) });
      const kept = values.currency ? keepCurrency(s.ledger).filter((p) => p.id !== d.id) : [];
      return said(await write(s, { puts: [...kept, own], deletes: [] }, dry));
    },
  },
  "dashboards delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const d = boardOf(s.ledger, ref);
      const gone = deleteDashboard(s.ledger, { id: d.id });
      if (!values.yes && !dry) fail(`Delete the dashboard “${d.body.name}”? Its widgets stay. Add --yes`);
      return said(await write(s, gone, dry));
    },
  },

  widgets: {
    run: ({ s }) => {
      const rows = listLibrary(s.ledger).map((w) => {
        const { chart, show, by, period } = widgetSettings(s.ledger, w.config);
        return { name: w.name, chart, show, by, period, on: w.on.map((d) => d.name), id: w.id };
      });
      return { json: rows, text: rows.length ? table(rows.map((r) => ({ ...r, dashboards: r.on.join(", ") })), ["name", "chart", "show", "by", "period", "dashboards", "id"]) : "No widgets yet" };
    },
  },
  "widgets show": {
    args: 1, options: { on: { type: "string" } },
    run: ({ s, values, positionals: [ref] }) => {
      const l = s.ledger;
      const w = widgetOf(l, ref);
      const config = parseConfig(w.body.config);
      const on = listLibrary(l).find((x) => x.id === w.id)!.on;
      const board = values.on ? boardOf(l, values.on) : (l.dashboards.find((d) => d.id === on[0]?.id) ?? listDashboards(l)[0]);
      const range = boardRange(board?.body.range);
      const data = runReport(l, config, range, boardCurrency(l, board));
      const { from, to } = windowOf(config, range, l.today);
      const unit = currencyAlpha(data.currency), counted = config.metric === "count";
      const value = (n: number) => (counted ? n : fromMinor(Math.round(n), data.currency));
      const rows = data.rows.map((r) => ({
        name: r.label, value: value(r.value), before: r.prev === undefined ? undefined : value(r.prev), transactions: r.count,
        parts: data.series && Object.fromEntries(data.series.names.map((n, i) => [n, value(data.series!.values[r.key]?.[i] ?? 0)])),
      }));
      const settings = widgetSettings(l, config);
      const json = { name: w.body.name, on: on.map((d) => d.name), settings, from, to, currency: counted ? null : unit, rows, missingRates: data.missingRates || undefined, id: w.id };
      const said = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v === true ? "yes" : v);
      const shown = rows.map((r) => ({ name: r.name, amount: counted ? null : r.value, number: counted ? r.value : null, currency: unit, transactions: r.transactions }));
      return {
        json,
        text: `${details([
          ["Widget", w.body.name], ["Dashboards", json.on.join(", ")],
          ...Object.entries(settings).map(([k, v]): [string, unknown] => [`${k[0].toUpperCase()}${k.slice(1).replace("-", " ")}`, said(v)]), ["ID", w.id],
        ])}\n\n${rows.length ? table(shown, ["name", "amount", ...(counted ? [] : ["transactions"]), "number"]) : "Nothing found"}${data.missingRates ? `\n${NO_RATES}` : ""}`,
      };
    },
  },
  "widgets add": {
    args: 1, writes: true, options: { on: { type: "string" }, width: { type: "string" }, ...WIDGET_OPTIONS },
    run: async ({ s, values, positionals: [name], dry }) => {
      const l = s.ledger;
      const board = onBoard(l, values.on);
      const config = widgetConfig(values, { ...DEFAULT_CONFIG, range: { mode: "inherit" } }, widgetReader(l));
      const c = saveReport(l, { id: "new", name, dashboardId: board.id, config, w: widthFrom(values.width) });
      return said(await write(s, { ...c, message: `Added to ${board.body.name}` }, dry), dry ? {} : { id: c.id });
    },
  },
  "widgets set": {
    args: 1, writes: true, options: { name: { type: "string" }, ...WIDGET_OPTIONS },
    run: async ({ s, values, positionals: [ref], dry }) => {
      changes({ name: 1, ...WIDGET_OPTIONS }, values);
      const l = s.ledger;
      const w = widgetOf(l, ref);
      const name = values.name === undefined ? w.body.name : values.name.trim() || fail("Enter a name");
      const config = widgetConfig(values, parseConfig(w.body.config), widgetReader(l));
      return said(await write(s, { puts: [patch("widget", w, { name, config, updatedAt: now() })], deletes: [] }, dry));
    },
  },
  "widgets copy": {
    args: 1, writes: true, options: { on: { type: "string" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const l = s.ledger;
      const widgetId = widgetOf(l, ref).id;
      const board = values.on && boardOf(l, values.on);
      const old = board && listPlacements(l, board.id).find((p) => p.widgetId === widgetId);
      const c = board ? duplicateOnBoard(l, { widgetId, dashboardId: board.id, id: old?.id, w: old?.w }) : duplicateWidget(l, { widgetId });
      return said(await write(s, c, dry), dry ? {} : { id: c.id });
    },
  },
  "widgets place": {
    args: 1, writes: true, options: { on: { type: "string" }, width: { type: "string" }, position: { type: "string" } },
    run: async ({ s, values, positionals: [ref], dry }) =>
      said(await write(s, placed(s.ledger, widgetOf(s.ledger, ref).id, onBoard(s.ledger, values.on).id, values), dry)),
  },
  "widgets remove": {
    args: 1, writes: true, options: { on: { type: "string" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const w = widgetOf(s.ledger, ref), board = onBoard(s.ledger, values.on);
      const c = unplaceWidget(s.ledger, { widgetId: w.id, dashboardId: board.id });
      if (!c.deletes.length) fail(`“${w.body.name}” isn’t on ${board.body.name}`);
      return said(await write(s, { ...c, message: `Removed from ${board.body.name}` }, dry));
    },
  },
  "widgets delete": {
    args: 1, writes: true, options: { yes: { type: "boolean" } },
    run: async ({ s, values, positionals: [ref], dry }) => {
      const w = widgetOf(s.ledger, ref);
      const on = listLibrary(s.ledger).find((x) => x.id === w.id)!.on.map((d) => d.name);
      if (!values.yes && !dry) fail(`Delete the widget “${w.body.name}”${on.length ? ` from ${listed(on)}` : ""}? Add --yes`);
      return said(await write(s, deleteWidget(s.ledger, { widgetId: w.id }), dry));
    },
  },

  settings: {
    run: ({ s }) => {
      const { country, currency, second, dateFormat, numberFormat, weekStart } = s.ledger;
      const json = {
        country: country && countryName(country), currency: currencyAlpha(currency), secondCurrency: second == null ? null : currencyAlpha(second),
        dateFormat, numberFormat, weekStart: weekdayName(weekStart),
      };
      return {
        json,
        text: details([
          ["Country", json.country], ["Main currency", json.currency], ["Second currency", json.secondCurrency],
          ["Date format", json.dateFormat], ["Number format", json.numberFormat], ["Week starts on", json.weekStart],
        ]),
      };
    },
  },
  "settings set": {
    writes: true, options: SETTINGS,
    run: async ({ s, values, dry }) => {
      changes(SETTINGS, values);
      const { country, currency, "second-currency": second, "date-format": dateFormat, "number-format": numberFormat, "week-start": weekStart } = values;
      return said(await write(s, setSettings(s.ledger, {
        country: country === undefined ? undefined : countryOf(country),
        currency: currency === undefined ? undefined : displayCurrency(currency),
        secondCurrency: second === undefined ? undefined : second.trim() ? displayCurrency(second) : null,
        dateFormat: oneOf(DATE_FORMATS, dateFormat, "date-format"),
        numberFormat: oneOf(NUMBER_FORMATS, numberFormat?.replace("'", "’"), "number-format"),
        weekStart: WEEK_STARTS.find((d) => weekdayName(d) === oneOf(WEEK_STARTS.map(weekdayName), weekStart, "week-start")),
      }), dry));
    },
  },

  rates: {
    args: 1,
    options: { to: { type: "string" }, date: { type: "string" }, amount: { type: "string" } },
    run: ({ s, values, positionals: [cur] }) => {
      const l = s.ledger;
      const from = currencyOf(cur), to = values.to ? currencyOf(values.to) : l.currency;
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
      return said(added ? `${count(added, "new exchange rate")}` : "Up to date", { added });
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
      const statements = read.filter((x) => hasWords(partOf(x), values.part ?? ""));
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
      const lines = results.map(mirrorLine);
      if (!dry && !emptyPlan(plan)) await s.commitPlan(plan);
      return { json: { results: lines, dryRun: dry || undefined }, text: `${results.filter((r) => r.rows).map(mirrorLine).join("\n") || "Nothing to update"}${dry ? `\n${s.would(plan)}` : ""}` };
    },
  },
};

function accountRows(l: Ledger) {
  return pages.accounts(l).accounts.map((a) => ({
    name: a.title ?? a.externalId, currency: currencyAlpha(a.currency), balance: money(a.net, a.currency),
    transactions: a.transactions, last: a.lastAt?.slice(0, 10) ?? null, connection: a.connectionLabel, bank: a.provider, id: a.id,
  }));
}

function boardFields(l: Ledger, v: Record<string, any>) {
  const range = periodOf(v, true);
  return { ...(range && { range }), ...(v.currency && { currency: ownCurrency(l, displayCurrency(v.currency)) }) };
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
  "--hidden": "--left-out", "--hide": "--left-out", "--rename": "--payee", "--description": "--payee", "--order": "--priority", "--color": "--colour",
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
