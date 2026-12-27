import { fold } from "#lib/fold.ts";
import type { Ledger, Tx } from "./ledger.ts";

export type Pile = { key: string; txs: Tx[] };

const way = (t: Tx) => (t.amount > 0 ? "in" : "out");
const payeeOf = (t: Tx) => fold(t.description ?? "").trim();

export function uncategorised(l: Ledger, wanted: (t: Tx) => boolean = () => true): Pile[] {
  const piles = new Map<string, Tx[]>();
  for (const t of l.txs) {
    if (t.categoryKey || !wanted(t)) continue;
    const payee = payeeOf(t), key = payee ? `${way(t)} ${payee}` : t.id;
    const pile = piles.get(key);
    if (pile) pile.push(t);
    else piles.set(key, [t]);
  }
  const newest = (a: Tx, b: Tx) => b.at - a.at;
  return [...piles].map(([key, txs]) => ({ key, txs: txs.sort(newest) })).sort((a, b) => newest(a.txs[0], b.txs[0]));
}

function clues(t: Tx): [key: string, weight: number][] {
  const payee = payeeOf(t), [word] = payee.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2), { mcc } = t.doc.body;
  const list: [string, number][] = [[way(t), 1]];
  if (payee) list.push([`payee ${way(t)} ${payee}`, 1000], [`payee ${payee}`, 300]);
  if (word) list.push([`word ${way(t)} ${word}`, 100]);
  if (mcc) list.push([`mcc ${way(t)} ${mcc}`, 100]);
  return list;
}

export function guesser(l: Ledger): (t: Tx) => string[] {
  const seen = new Map<string, Map<string, number>>();
  for (const t of l.txs) {
    if (!l.categoryByName.has(t.categoryKey)) continue;
    for (const [key] of clues(t)) {
      let by = seen.get(key);
      if (!by) seen.set(key, (by = new Map()));
      by.set(t.categoryKey, (by.get(t.categoryKey) ?? 0) + 1);
    }
  }
  return (t) => {
    const scores = new Map<string, number>();
    for (const [key, weight] of clues(t)) {
      const by = seen.get(key);
      if (!by) continue;
      const total = [...by.values()].reduce((a, n) => a + n, 0);
      for (const [category, n] of by) scores.set(category, (scores.get(category) ?? 0) + (weight * n) / total);
    }
    return [...scores].sort((a, b) => b[1] - a[1]).map(([category]) => category);
  };
}
