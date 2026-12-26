type Totals = { income: number; expense: number; net: number; count: number };

export const pickMetric = (t: Totals, metric: string) =>
  metric === "in" ? t.income : metric === "out" ? t.expense : metric === "count" ? t.count : t.net;

export function change(data: { totals: Totals | null; compare: Totals | null }, metric: string): number | null {
  if (!data.totals || !data.compare) return null;
  const now = metric === "out" ? Math.abs(pickMetric(data.totals, metric)) : pickMetric(data.totals, metric);
  const before = metric === "out" ? Math.abs(pickMetric(data.compare, metric)) : pickMetric(data.compare, metric);
  if (!before) return null;
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
}

export const versus = (metric: string, compare = "prev") =>
  metric === "balance" ? "Start of period" : compare === "yoy" ? "Last year" : "Previous period";
