import { page } from "$app/state";
import { plainNumber } from "#lib/currency.ts";
import { filtersKey } from "#lib/client/filters-key.ts";
import { gotoHash, hash } from "#lib/client/hash-params.svelte.ts";
import type { Pick } from "#lib/components/app/period-picker.svelte";
import { FIND_KEYS, MARKS, type Column, type pages } from "#lib/engine/index.ts";
import { parseDrill } from "#lib/drill.ts";

export type TxPage = ReturnType<typeof pages.transactions>;
export type Found = ReturnType<typeof pages.searchTransactions>;
export type Row = Found["rows"][number];
export type Tx = ReturnType<typeof pages.transactionRows>[number];

const KEYS = { accounts: ["account", "connection", "provider"], categories: ["category"], marks: ["only"], period: ["p", "from", "to", "month"], amount: ["min", "max"] };

let going: URLSearchParams | undefined;

const key = () => filtersKey(page.data.user.id);

export const remembered = () => new URLSearchParams(localStorage.getItem(key()) ?? "");

export function restore() {
  const p = remembered();
  if (p.size) void write(p);
}

async function write(p: URLSearchParams) {
  going = p;
  if (!p.has("d")) localStorage.setItem(key(), p.toString());
  await gotoHash(p, { replace: true, reset: false }).finally(() => {
    if (going === p) going = undefined;
  });
}

function rewrite(drop: string[], add: [string, string][] = []) {
  const p = new URLSearchParams(going ?? hash.copy());
  for (const k of drop) p.delete(k);
  for (const [k, v] of add) if (v) p.append(k, v);
  return write(p);
}

const periodKey = (key: string): [string, string][] => (key === "all" && !hash.has("d") ? [] : [["p", key]]);

export const set = {
  find: (column: Column, v: string) => rewrite([FIND_KEYS[column]], [[FIND_KEYS[column], v]]),
  dir: (v: "all" | "in" | "out") => rewrite(["dir"], v === "all" ? [] : [["dir", v]]),
  currency: (v: string) => rewrite(["c"], [["c", v]]),
  sort: (v: string) => rewrite(["sort"], v === "date:desc" ? [] : [["sort", v]]),
  accounts: (ids: string[]) => rewrite(KEYS.accounts, ids.map((id) => ["account", id])),
  categories: (names: string[]) => rewrite(KEYS.categories, names.map((n) => ["category", n])),
  marks: (marks: string[]) => rewrite(KEYS.marks, marks.map((m) => ["only", m])),
  period: (pick: Pick | null) =>
    rewrite(KEYS.period, pick && "from" in pick ? [["from", pick.from], ["to", pick.to]] : periodKey(pick?.range ?? "all")),
  min: (v: string, currency: number) => rewrite(v ? ["min", "c"] : ["min"], v ? [["min", v], ["c", String(currency)]] : []),
  max: (v: string, currency: number) => rewrite(v ? ["max", "c"] : ["max"], v ? [["max", v], ["c", String(currency)]] : []),
  more: () => rewrite([...KEYS.amount, ...KEYS.marks]),
  drill: (kept?: TxPage["filter"]["period"]) =>
    rewrite(["d", ...KEYS.period], kept?.key === "custom" ? [["from", kept.from ?? ""], ["to", kept.to ?? ""]] : kept && kept.key !== "all" ? [["p", kept.key]] : []),
  all: () => {
    const p = hash.copy();
    const kept = ["c", "sort"].flatMap((k) => (p.has(k) ? [[k, p.get(k)!] as [string, string]] : []));
    return write(new URLSearchParams(kept));
  },
};

export const typedAmount = (v: string) => {
  const n = plainNumber(v);
  return /^\d+(\.\d*)?$|^\.\d+$/.test(n) ? String(Number(n)) : "";
};

const short = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

export function moreLabel({ filter: f }: TxPage) {
  const amount = f.min != null && f.max != null ? `${short(Math.min(f.min, f.max))} – ${short(Math.max(f.min, f.max))}` : f.min != null ? `From ${short(f.min)}` : f.max != null ? `Up to ${short(f.max)}` : null;
  const on = [amount, ...f.marks.map((m) => MARKS.find((x) => x.value === m)!.label)].filter((x) => x != null);
  return { label: on.length > 1 ? `${on[0]} +${on.length - 1}` : on[0], hint: on.join(", ") };
}

export const activeCount = ({ filter: f }: TxPage) =>
  [f.period.key !== "all", f.accounts.length, f.categories.length, f.dir !== "all", f.min != null || f.max != null, f.marks.length, f.find.date, f.find.category, f.find.account, f.find.amount].filter(Boolean).length;


export function drillLabel({ drill, filter: f }: TxPage) {
  if (!drill) return "";
  const name = /^.*? · (.+)$/.exec(drill.label)?.[1], period = f.period.key === "all" ? "" : f.period.label;
  const dated = !name && parseDrill(hash.get("d"))?.key;
  return (dated ? [period, drill.label] : [name ?? drill.label, period]).filter(Boolean).join(" · ");
}
