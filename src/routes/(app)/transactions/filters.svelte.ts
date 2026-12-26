import { gotoHash, hash } from "#lib/client/hash-params.svelte.ts";
import type { Pick } from "#lib/components/app/period-picker.svelte";
import { FIND_KEYS, MARKS, type Column, type pages } from "#lib/engine/index.ts";

export type TxPage = ReturnType<typeof pages.transactions>;
export type Found = ReturnType<typeof pages.searchTransactions>;
export type Row = Found["rows"][number];

const KEYS = { accounts: ["account", "connection", "provider"], categories: ["category"], marks: ["only"], period: ["p", "from", "to", "month"], amount: ["min", "max"] };

function rewrite(drop: string[], add: [string, string][] = []) {
  const p = hash.copy();
  for (const k of drop) p.delete(k);
  for (const [k, v] of add) if (v) p.append(k, v);
  return gotoHash(p, { replace: true, reset: false });
}

export const set = {
  find: (column: Column, v: string) => rewrite([FIND_KEYS[column]], [[FIND_KEYS[column], v]]),
  dir: (v: "all" | "in" | "out") => rewrite(["dir"], v === "all" ? [] : [["dir", v]]),
  currency: (v: string) => rewrite(["c"], [["c", v]]),
  sort: (v: string) => rewrite(["sort"], v === "date:desc" ? [] : [["sort", v]]),
  accounts: (ids: string[]) => rewrite(KEYS.accounts, ids.map((id) => ["account", id])),
  categories: (names: string[]) => rewrite(KEYS.categories, names.map((n) => ["category", n])),
  marks: (marks: string[]) => rewrite(KEYS.marks, marks.map((m) => ["only", m])),
  period: (pick: Pick | null) =>
    rewrite(KEYS.period, !pick ? [] : "range" in pick ? (pick.range === "all" ? [] : [["p", pick.range]]) : [["from", pick.from], ["to", pick.to]]),
  min: (v: string) => rewrite(["min"], [["min", v]]),
  max: (v: string) => rewrite(["max"], [["max", v]]),
  more: () => rewrite([...KEYS.amount, ...KEYS.marks]),
  drill: () => rewrite(["d"]),
  all: () => {
    const p = hash.copy();
    const kept = ["c", "sort"].flatMap((k) => (p.has(k) ? [[k, p.get(k)!] as [string, string]] : []));
    return gotoHash(new URLSearchParams(kept), { replace: true, reset: false });
  },
};

export const plainNumber = (v: string) => {
  const s = v.replace(/[\s']/g, "");
  const n = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  return /^\d+(\.\d*)?$|^\.\d+$/.test(n) ? String(Number(n)) : "";
};

const short = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

export function moreLabel({ filter: f }: TxPage) {
  const amount = f.min != null && f.max != null ? `${short(f.min)} – ${short(f.max)}` : f.min != null ? `From ${short(f.min)}` : f.max != null ? `Up to ${short(f.max)}` : null;
  const on = [amount, ...f.marks.map((m) => MARKS.find((x) => x.value === m)!.label)].filter((x) => x != null);
  return { label: on.length > 1 ? `${on[0]} +${on.length - 1}` : on[0], hint: on.join(", ") };
}

export const activeCount = ({ filter: f }: TxPage) =>
  [f.period.key !== "all", f.accounts.length, f.categories.length, f.dir !== "all", f.min != null || f.max != null, f.marks.length, f.find.date, f.find.category, f.find.account, f.find.amount].filter(Boolean).length;
