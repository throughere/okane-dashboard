import { isCountry } from "#lib/countries.ts";
import { isDisplayCurrency, USD } from "#lib/currency.ts";
import { DEFAULT_DATE_FORMAT, DEFAULT_WEEK_START, isDateFormat, isWeekStart, type DateFormat, type WeekStart } from "#lib/dates.ts";
import { DEFAULT_NUMBER_FORMAT, isNumberFormat, type NumberFormat } from "#lib/numbers.ts";
import { ruleRunner, type Candidate, type RuleRow } from "#lib/rules/match.ts";
import { local, localDay, type Local } from "./clock.ts";
import { buildFx, sqlConvert, type Fx } from "./fx.ts";
import { changedByHand, isMirror, MIRROR_BANKS } from "./mirrors.ts";
import type { Bodies, Computed, Doc, Docs, Rate, Store } from "./model.ts";
import { MANUAL_PROVIDER } from "./transactions.ts";

export type Connection = Doc<Bodies["connection"]>;
export type Group = Doc<Bodies["group"]>;
export type Category = Doc<Bodies["category"]> & { group: Group | null };
export type Rule = Doc<Bodies["rule"]>;
export type Dashboard = Doc<Bodies["dashboard"]>;
export type Widget = Doc<Bodies["widget"]>;
export type Placement = Doc<Bodies["placement"]>;
export type Asset = Doc<Bodies["asset"]>;
export type Settings = Doc<Bodies["settings"]>;

export type Account = Doc<Bodies["account"]> & { connection: Connection; label: string; provider: string; manual: boolean };

export type Tx = Local & {
  id: string;
  doc: Doc<Bodies["transaction"]>;
  account: Account;
  provider: string;
  at: number;
  amount: number;
  currency: number;
  description: string | null;
  category: string | null;
  categoryKey: string;
  groupKey: string;
  groupKind: string | null;
  status: string;
  excluded: boolean;
  moved: boolean;
  counts: boolean;
  edited: boolean;
  rule: Computed | null;
  converted: Map<number, number | null>;
};

export type Ledger = {
  docs: Docs;
  rates: Rate[];
  today: string;
  now: number;
  fx: Fx;
  txs: Tx[];
  txById: Map<string, Tx>;
  connections: Connection[];
  accounts: Account[];
  accountById: Map<string, Account>;
  groups: Group[];
  groupById: Map<string, Group>;
  categories: Category[];
  categoryByName: Map<string, Category>;
  rules: Rule[];
  dashboards: Dashboard[];
  widgets: Widget[];
  widgetById: Map<string, Widget>;
  placements: Placement[];
  assets: Asset[];
  regulars: Doc<Bodies["regular"]>[];
  photos: Map<string, string>;
  settings: Settings | null;
  dateFormat: DateFormat;
  numberFormat: NumberFormat;
  weekStart: WeekStart;
  country: string | null;
  currency: number;
  second: number | null;
};

export type LedgerOptions = { computed?: Map<string, Computed>; before?: Ledger | null };

const SHAPES = ["transaction", "account", "connection", "category", "group", "rule"] as const;

const byCreated = <T extends { createdAt: string; id: string }>(a: T, b: T) =>
  Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const sorted = <T extends { createdAt: string; id: string }>(list: T[] | undefined) => (list ?? []).slice().sort(byCreated);

export function ruleOrder(rules: Rule[]) {
  return rules.slice().sort((a, b) => a.body.priority - b.body.priority || Date.parse(a.body.createdAt) - Date.parse(b.body.createdAt) || byCreated(a, b));
}

export const ruleName = ({ body: b }: Rule) => b.name || b.setCategory || b.setDescription || "Left out";

export const ruleRow = (r: Rule) =>
  ({
    id: r.id,
    name: r.body.name,
    priority: r.body.priority,
    enabled: r.body.enabled,
    conditions: r.body.conditions,
    match: r.body.match,
    set_category: r.body.setCategory,
    set_description: r.body.setDescription,
    set_excluded: r.body.setExcluded,
    created_at: new Date(r.body.createdAt),
  }) satisfies RuleRow;

export const boardOrder = (a: Dashboard, b: Dashboard) => a.body.sort - b.body.sort || Date.parse(a.createdAt) - Date.parse(b.createdAt);

function mainCurrency(d: Docs, chosen: number | undefined): number {
  if (chosen != null && isDisplayCurrency(chosen)) return chosen;
  const board = sorted(d.dashboard).sort(boardOrder).find((x) => x.body.currency != null);
  if (board) return board.body.currency!;
  const used = new Map<number, number>();
  for (const { body } of d.transaction ?? []) if (isDisplayCurrency(body.currency)) used.set(body.currency, (used.get(body.currency) ?? 0) + 1);
  return [...used].sort((a, b) => b[1] - a[1])[0]?.[0] ?? USD;
}

export function buildLedger(store: Store, opts: LedgerOptions = {}): Ledger {
  const d = store.docs;
  const now = store.now ?? Date.now();
  const widgets = sorted(d.widget);
  const settings = sorted(d.settings)[0] ?? null;
  const { country, dateFormat, numberFormat, weekStart, secondCurrency: second, currency: chosen }: Partial<Bodies["settings"]> = settings?.body ?? {};
  const currency = mainCurrency(d, chosen);
  const rest = {
    docs: d,
    rates: store.rates,
    today: store.today ?? localDay(now),
    now,
    dashboards: sorted(d.dashboard),
    widgets,
    widgetById: new Map(widgets.map((w) => [w.id, w])),
    placements: sorted(d.placement),
    assets: sorted(d.asset),
    regulars: sorted(d.regular),
    photos: new Map((d.photo ?? []).map((p) => [p.parentId ?? "", p.id])),
    settings,
    dateFormat: isDateFormat(dateFormat) ? dateFormat : DEFAULT_DATE_FORMAT,
    numberFormat: isNumberFormat(numberFormat) ? numberFormat : DEFAULT_NUMBER_FORMAT,
    weekStart: isWeekStart(weekStart) ? weekStart : DEFAULT_WEEK_START,
    country: isCountry(country) ? country : null,
    currency,
    second: second != null && second !== currency && isDisplayCurrency(second) ? second : null,
  };
  const { before } = opts;
  if (before && before.rates === store.rates && SHAPES.every((k) => before.docs[k] === d[k])) return { ...before, ...rest };

  const fx = buildFx(store.rates);

  const connections = sorted(d.connection);
  const connById = new Map(connections.map((c) => [c.id, c]));
  const accounts: Account[] = [];
  for (const a of sorted(d.account)) {
    const { title, externalId } = a.body;
    const holder = connById.get(a.parentId ?? "");
    if (!holder) continue;
    const manual = holder.body.provider === MANUAL_PROVIDER;
    const bank = manual && isMirror(externalId) ? connections.find((c) => c.body.provider === MIRROR_BANKS[externalId]) : null;
    const connection = bank ?? holder;
    accounts.push({ ...a, connection, provider: connection.body.provider, manual, label: title ?? externalId });
  }
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const groups = sorted(d.group);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const categories: Category[] = sorted(d.category).map((c) => ({ ...c, group: groupById.get(c.body.groupId ?? "") ?? null }));
  const categoryByName = new Map(categories.map((c) => [c.body.name, c]));

  const rules = ruleOrder(d.rule ?? []);
  const run = opts.computed ? null : ruleRunner(rules.map(ruleRow));

  const txs: Tx[] = [];
  for (const t of d.transaction ?? []) {
    const account = accountById.get(t.parentId ?? "");
    if (!account) continue;
    const b = t.body, e = b.edit;
    let rule: Computed | null = null;
    if (opts.computed) rule = opts.computed.get(t.id) ?? null;
    else {
      const cand: Candidate = {
        id: t.id, description: b.description, category: b.category, mcc: b.mcc, amount: BigInt(b.amount),
        currency: b.currency, provider: account.provider, account: account.label,
      };
      const done = run!(cand);
      if (done.ruleIds.length) rule = done;
    }
    const at = Date.parse(e?.date ?? b.date);
    const amount = e?.amount ?? b.amount;
    const raw = e?.category ?? rule?.category ?? b.category;
    const category = raw === "" ? null : raw;
    const cat = category == null ? undefined : categoryByName.get(category);
    const status = e?.status ?? b.status;
    const excluded = e?.excluded ?? rule?.excluded ?? false;
    const moved = status === "booked" || status === "pending";
    txs.push({
      ...local(at),
      id: t.id,
      doc: t,
      account,
      provider: account.provider,
      at,
      amount,
      currency: b.currency,
      description: (e?.description ?? rule?.description ?? b.description) || null,
      category,
      categoryKey: category ?? "",
      groupKey: cat?.group?.body.name ?? "",
      groupKind: cat?.group?.body.kind ?? null,
      status,
      excluded,
      moved,
      counts: moved && !excluded,
      edited: changedByHand(b),
      rule,
      converted: new Map(),
    });
  }
  const txById = new Map(txs.map((t) => [t.id, t]));
  return { ...rest, fx, txs, txById, connections, accounts, accountById, groups, groupById, categories, categoryByName, rules };
}

export function valueIn(l: Ledger, t: Tx, to: number | null | undefined): number | null {
  if (!to) return t.amount;
  if (t.currency === to) return t.amount;
  let v = t.converted.get(to);
  if (v === undefined) {
    v = sqlConvert(l.fx, t.amount, t.currency, to, t.day);
    t.converted.set(to, v);
  }
  return v;
}
