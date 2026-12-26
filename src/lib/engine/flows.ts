import { addDays } from "./clock.ts";
import { converter } from "./fx.ts";
import type { Ledger, Tx } from "./ledger.ts";
import { lastDay, nextKey, prettyKey, type Window } from "./widgets.ts";

const MOST_DAYS = 92;

export type Step = { key: string; label: string; from: string; to: string };
export type Flow = { transactions: number; income: number; expense: number; balance: number };
export type AccountFlow = { transactions: number; income: number; expense: number; opening: number; balance: number; lastAt: number | null; steps: Flow[] };

export function accountFlows(l: Ledger, w: Pick<Window, "from" | "to">) {
  const current = !w.to || w.to >= l.today;
  const end = current ? l.today : w.to!;
  const from = w.from ?? l.txs.reduce((day, t) => (t.day < day ? t.day : day), l.today);
  const start = from < end ? from : end;
  const daily = addDays(start, MOST_DAYS) > end;
  const size = daily ? 10 : 7;

  const steps: Step[] = [];
  for (let key = start.slice(0, size); key <= end.slice(0, size); key = nextKey(key)) {
    const first = daily ? key : `${key}-01`, last = lastDay(key);
    steps.push({
      key,
      label: prettyKey(daily ? "day" : "month", key, l.dateFormat),
      from: first < start ? start : first,
      to: last > end ? end : last,
    });
  }
  const at = new Map(steps.map((s, i) => [s.key, i]));

  const by = new Map<string, AccountFlow>(
    l.accounts.map((a) => [a.id, { transactions: 0, income: 0, expense: 0, opening: 0, balance: 0, lastAt: null, steps: steps.map(() => ({ transactions: 0, income: 0, expense: 0, balance: 0 })) }]),
  );
  for (const t of l.txs) {
    const flow = by.get(t.account.id)!;
    const early = !!w.from && t.day < w.from, late = !!w.to && t.day > w.to;
    const step = flow.steps[at.get(daily ? t.day : t.month) ?? steps.length - 1];
    if (!early && !late) {
      flow.transactions++;
      step.transactions++;
    }
    if ((!late || current) && (flow.lastAt == null || t.at > flow.lastAt)) flow.lastAt = t.at;
    if (!t.moved) continue;
    if (early) {
      flow.opening += t.amount;
      continue;
    }
    if (!late || current) step.balance += t.amount;
    if (late) continue;
    const side = t.amount > 0 ? "income" : "expense";
    flow[side] += t.amount;
    step[side] += t.amount;
  }
  for (const flow of by.values()) {
    flow.balance = flow.opening;
    for (const s of flow.steps) s.balance = flow.balance += s.balance;
  }
  return { steps, by, until: current ? null : end };
}

const LATEST = 10;
const DAYS_IN_MONTH = 365.25 / 12;

export type Entry = {
  id: string; day: string; payee: string | null; category: string | null; icon: string | null; color: string | null;
  value: number; currency: number; own: { value: number; currency: number } | null; account: string; moved: boolean;
};
export type Slice = { name: string | null; icon: string | null; color: string | null; value: number; transactions: number };
export type Side = { transactions: number; biggest: Entry | null; categories: Slice[]; latest: Entry[] };

export function accountDetails(l: Ledger, accountId: string | null, currency: number, w: Pick<Window, "from" | "to">) {
  const convert = converter(l.fx);
  const current = !w.to || w.to >= l.today;
  const txs = l.txs
    .filter((t) => (!accountId || t.account.id === accountId) && (current || t.day <= w.to!))
    .sort((a, b) => a.at - b.at);

  const look = (name: string | null) => {
    const c = name == null ? undefined : l.categoryByName.get(name);
    return { icon: c?.body.icon ?? null, color: c?.body.color ?? null };
  };
  const entry = (t: Tx): Entry => {
    const value = convert(t.amount, t.currency, currency, null);
    const same = value == null || t.currency === currency;
    return {
      id: t.id, day: t.day, payee: t.description, category: t.category, ...look(t.category),
      value: value ?? t.amount, currency: value == null ? t.currency : currency,
      own: same ? null : { value: t.amount, currency: t.currency }, account: t.account.label, moved: t.moved,
    };
  };

  type Point = { value: number; day: string };
  let highest: Point | null = null, lowest: Point | null = null, day: string | null = null, balance = 0;
  const mark = () => {
    if (!day) return;
    if (!highest || balance > highest.value) highest = { value: balance, day };
    if (!lowest || balance < lowest.value) lowest = { value: balance, day };
  };
  const held = new Map<string, number>();
  const seen: Tx[] = [];
  const sides = { income: [] as Tx[], expense: [] as Tx[] };
  for (const t of txs) {
    const early = !!w.from && t.day < w.from;
    if (!early && (!w.to || t.day <= w.to)) {
      seen.push(t);
      if (t.amount) sides[t.amount > 0 ? "income" : "expense"].push(t);
    }
    const known = convert(1, t.currency, currency, null) != null;
    if (!t.moved || !known) continue;
    if (!early && t.day !== day) {
      mark();
      day = t.day;
    }
    const before = held.get(t.account.id) ?? 0, after = before + t.amount;
    held.set(t.account.id, after);
    balance += convert(after, t.currency, currency, null)! - convert(before, t.currency, currency, null)!;
    if (early) day = w.from;
  }
  mark();

  const side = (list: Tx[]): Side => {
    const by = new Map<string | null, { transactions: number; own: Map<number, number> }>();
    let biggest: Tx | null = null, most = 0;
    for (const t of list) {
      const value = Math.abs(convert(t.amount, t.currency, currency, null) ?? 0);
      if (!t.moved || !value) continue;
      if (value > most) [biggest, most] = [t, value];
      const slice = by.get(t.category) ?? { transactions: 0, own: new Map() };
      slice.transactions++;
      slice.own.set(t.currency, (slice.own.get(t.currency) ?? 0) + t.amount);
      by.set(t.category, slice);
    }
    return {
      transactions: list.length,
      biggest: biggest && entry(biggest),
      categories: [...by]
        .map(([name, s]) => ({
          name, ...look(name), transactions: s.transactions,
          value: [...s.own].reduce((sum, [from, own]) => sum + convert(own, from, currency, null)!, 0),
        }))
        .sort((a, b) => Math.abs(b.value) - Math.abs(a.value)),
      latest: list.slice(-LATEST).reverse().map(entry),
    };
  };

  const since = [w.from ?? "", txs[0]?.day ?? ""].reduce((a, b) => (a > b ? a : b));
  const until = current ? l.today : w.to!;
  const days = seen.length ? Math.round((Date.parse(until) - Date.parse(since)) / 86_400_000) + 1 : 0;
  const every = days > 2 * DAYS_IN_MONTH ? "month" as const : "day" as const;
  return {
    first: seen[0]?.day ?? null,
    last: seen.at(-1)?.day ?? null,
    highest: highest as Point | null,
    lowest: lowest as Point | null,
    pace: days > 1 ? { every, count: every === "month" ? days / DAYS_IN_MONTH : days } : null,
    latest: seen.slice(-LATEST).reverse().map(entry),
    income: side(sides.income),
    expense: side(sides.expense),
  };
}
