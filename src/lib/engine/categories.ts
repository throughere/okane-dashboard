import { collate } from "./collate.ts";
import type { Category, Ledger } from "./ledger.ts";

export type CategoryOption = { name: string; group: string | null; kind: string | null; color: string | null; icon: string | null };

const nullsLast = (a: number | undefined, b: number | undefined) =>
  a === undefined ? (b === undefined ? 0 : 1) : b === undefined ? -1 : a - b;

const bySortName = (a: Category, b: Category) => a.body.sort - b.body.sort || collate(a.body.name, b.body.name);

export function listCategories(l: Ledger): CategoryOption[] {
  const names = new Set<string>();
  return l.categories
    .slice()
    .sort((a, b) => nullsLast(a.group?.body.sort, b.group?.body.sort) || bySortName(a, b))
    .filter((c) => !names.has(c.body.name) && names.add(c.body.name))
    .map((c) => ({
      name: c.body.name,
      group: c.group?.body.name ?? null,
      kind: c.group?.body.kind ?? null,
      color: c.body.color,
      icon: c.body.icon,
    }));
}

export function categoryTree(l: Ledger) {
  const groups = l.groups.slice().sort((a, b) => a.body.sort - b.body.sort || collate(a.body.name, b.body.name));
  const cats = l.categories.slice().sort(bySortName);
  const txBy = new Map<string, number>();
  for (const t of l.txs) txBy.set(t.categoryKey, (txBy.get(t.categoryKey) ?? 0) + 1);
  const rulesBy = new Map<string, number>();
  for (const r of l.rules) {
    const k = r.body.setCategory ?? "";
    rulesBy.set(k, (rulesBy.get(k) ?? 0) + 1);
  }
  const row = (c: Category) => ({
    id: c.id, name: c.body.name, sort: c.body.sort, color: c.body.color, icon: c.body.icon,
    transactions: txBy.get(c.body.name) ?? 0,
    rules: rulesBy.get(c.body.name) ?? 0,
  });
  const known = new Set(cats.map((c) => c.body.name));
  return {
    groups: groups.map((g) => ({
      id: g.id, name: g.body.name, kind: g.body.kind,
      categories: cats.filter((c) => c.group?.id === g.id).map(row),
    })),
    ungrouped: cats.filter((c) => !c.group).map(row),
    stray: [...txBy.entries()]
      .filter(([name]) => name && !known.has(name))
      .map(([name, n]) => ({ name, transactions: n }))
      .sort((a, b) => b.transactions - a.transactions),
    uncategorised: txBy.get("") ?? 0,
  };
}
