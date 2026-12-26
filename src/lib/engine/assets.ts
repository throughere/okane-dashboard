import { UAH } from "#lib/currency.ts";
import { minusMonths } from "./clock.ts";
import { collate } from "./collate.ts";
import { converter } from "./fx.ts";
import type { Ledger, Tx } from "./ledger.ts";

export type Purchase = { id: string; day: string; amount: number; currency: number; description: string | null; category: string | null };

const purchase = (t: Tx): Purchase => ({
  id: t.id,
  day: t.day,
  amount: -t.amount,
  currency: t.currency,
  description: t.description,
  category: t.category,
});

export function purchasesById(l: Ledger, ids: string[]): Purchase[] {
  return ids.flatMap((id) => {
    const t = l.txById.get(id);
    return t ? [purchase(t)] : [];
  });
}

export function listAssets(l: Ledger, show: number) {
  const convert = converter(l.fx);
  let missingRates = false;
  const inCurrency = (amount: number, cur: number, to: number, day: string | null) => {
    const v = convert(amount, cur, to, day);
    if (v == null) missingRates = true;
    return v ?? 0;
  };
  const items = l.assets
    .map((doc) => {
      const a = doc.body;
      const price = a.price;
      const purchases = purchasesById(l, a.purchases ?? []).sort((x, y) => x.day.localeCompare(y.day));
      const paid = purchases.reduce((s, p) => s + inCurrency(p.amount, p.currency, a.currency, p.day), 0);
      const left = purchases.length && a.soldPrice == null ? Math.min(price, Math.max(0, price - paid)) : 0;
      return {
        id: doc.id,
        name: a.name,
        boughtOn: a.boughtOn ?? null,
        price,
        currency: a.currency,
        currentPrice: a.currentPrice ?? null,
        usedPrice: a.usedPrice ?? null,
        note: a.note ?? null,
        photo: l.photos.has(doc.id) ? null : a.photoUrl ?? null,
        photoId: l.photos.get(doc.id) ?? null,
        soldOn: a.soldOn ?? null,
        soldPrice: a.soldPrice ?? null,
        purchases,
        left,
        priceShown: inCurrency(price, a.currency, show, a.boughtOn),
        leftShown: inCurrency(left, a.currency, show, null),
        currentShown: a.currentPrice == null || a.soldPrice != null ? null : inCurrency(a.currentPrice, a.currency, show, null),
        usedShown: a.usedPrice == null || a.soldPrice != null ? null : inCurrency(a.usedPrice, a.currency, show, null),
        soldShown: a.soldPrice == null ? null : inCurrency(a.soldPrice, a.currency, show, a.soldOn),
      };
    })
    .sort((a, b) => Number(a.soldPrice != null) - Number(b.soldPrice != null) || b.priceShown - a.priceShown || collate(a.name, b.name));
  return { items, missingRates };
}

export type Thing = ReturnType<typeof listAssets>["items"][number];

export function sumThings(items: Thing[]) {
  const sum = (of: (i: Thing) => number | null) => {
    const known = items.filter((i) => of(i) != null);
    return { count: known.length, amount: known.reduce((n, i) => n + of(i)!, 0), price: known.reduce((n, i) => n + i.priceShown, 0) };
  };
  return {
    price: sum((i) => i.priceShown),
    current: sum((i) => i.currentShown),
    used: sum((i) => i.usedShown),
    left: sum((i) => i.leftShown || null),
    sold: sum((i) => i.soldShown),
  };
}

export function purchaseOptions(l: Ledger) {
  const since = minusMonths(l.now, 36);
  return l.txs
    .filter((t) =>
      t.counts &&
      (t.amount <= -30000 || (t.currency !== UAH && t.amount < 0)) &&
      t.at > since &&
      (t.groupKind ?? "expense") !== "transfer")
    .sort((a, b) => b.at - a.at)
    .slice(0, 600)
    .map(purchase)
    .sort((a, b) => b.day.localeCompare(a.day));
}
