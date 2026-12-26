import { fold, hasWords } from "./fold.ts";

type Named = { label: string; hint?: string; group?: string };

export const EXACT = 5;

const bare = (s: string) => fold(s).replace(/^[^\p{L}\p{N}]+/u, "").trim();

export function rank(name: string, query: string): number {
  const n = bare(name), q = fold(query).trim();
  if (n === q) return EXACT;
  if (n.startsWith(q)) return 4;
  if (n.includes(` ${q}`)) return 3;
  return hasWords(name, q) ? 2 : 0;
}

export function bestFirst<T extends Named>(list: T[], query: string): T[] {
  if (!query.trim()) return list;
  return list
    .filter((o) => hasWords(`${o.label} ${o.hint ?? ""} ${o.group ?? ""}`, query))
    .map((option) => ({ option, rank: Math.max(rank(option.label, query), rank(option.hint ?? "", query)) }))
    .sort((a, b) => b.rank - a.rank)
    .map((x) => x.option);
}
