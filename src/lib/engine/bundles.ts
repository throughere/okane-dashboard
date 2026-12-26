import { byColumn, type FoundRow, type Sort } from "./search.ts";

export const DAILY_INTEREST = [/^(return|interest) paid\b/i, /^service fee charged\b/i];

export type ListRow = FoundRow & { bundle?: { count: number; from: string; to: string; open: boolean; categories: (string | null)[] }; inside?: boolean };

const isDaily = (r: FoundRow) =>
  r.provider === "revolut" && r.status === "booked" && !r.excluded && !r.note && DAILY_INTEREST.some((d) => d.test(r.importedDescription ?? ""));

function dailyRuns(rows: FoundRow[]): FoundRow[][] {
  const runs: FoundRow[][] = [];
  for (const list of Map.groupBy(rows, (r) => r.accountId).values()) {
    let run: FoundRow[] = [];
    for (const r of list.toSorted(byColumn({ by: "date", dir: "desc" }))) {
      if (!isDaily(r)) run = [];
      else if (run.push(r) === 1) runs.push(run);
    }
  }
  return runs.filter((run) => run.length > 1);
}

const sum = (rows: FoundRow[], of: (r: FoundRow) => number | null) =>
  rows.reduce<number | null>((total, r) => {
    const v = of(r);
    return total == null || v == null ? null : total + v;
  }, 0);

export function bundleDaily(rows: FoundRow[], sort: Sort, open: ReadonlySet<string>): ListRow[] {
  const runs = new Map(dailyRuns(rows).map((run) => [`bundle:${run.at(-1)!.id}`, run]));
  const inBundle = new Set([...runs.values()].flat());
  const bundles: ListRow[] = [];
  for (const [id, list] of runs) {
    const newest = list[0];
    const byIncome = [...list.filter((r) => r.amount > 0), ...list.filter((r) => r.amount <= 0)];
    const categories = [...new Set(byIncome.map((r) => r.category))];
    const paid = list.some((r) => r.amount > 0), charged = list.some((r) => r.amount < 0);
    const sameName = list.every((r) => r.description === newest.description);
    bundles.push({
      ...newest, id, edited: false,
      description: sameName ? newest.description : paid && charged ? "Interest after fees" : charged ? "Service fees" : "Interest",
      category: categories[0],
      amount: sum(list, (r) => r.amount)!,
      value: sum(list, (r) => r.value),
      bundle: { count: list.length, from: list.at(-1)!.day, to: newest.day, open: open.has(id), categories },
    });
  }
  if (!bundles.length) return rows;
  return [...rows.filter((r) => !inBundle.has(r)), ...bundles]
    .sort(byColumn(sort))
    .flatMap((r: ListRow) => (r.bundle?.open ? [r, ...runs.get(r.id)!.toSorted(byColumn(sort)).map((x) => ({ ...x, inside: true }))] : [r]));
}
