import type { ChartKind, RangeSpec } from "#lib/engine/widgets.ts";

export const CHARTS: { id: ChartKind; label: string; width: number }[] = [
  { id: "ranked", label: "Bars", width: 6 },
  { id: "bars", label: "Columns", width: 12 },
  { id: "stacked", label: "Stacked", width: 12 },
  { id: "line", label: "Line", width: 12 },
  { id: "area", label: "Area", width: 12 },
  { id: "donut", label: "Donut", width: 6 },
  { id: "split", label: "Split", width: 6 },
  { id: "treemap", label: "Tiles", width: 6 },
  { id: "heatmap", label: "Calendar", width: 12 },
  { id: "table", label: "Table", width: 6 },
  { id: "stat", label: "Number", width: 3 },
];

export const chartWidth = (id: string) => CHARTS.find((c) => c.id === id)?.width ?? 6;

export type Starter = { title: string; name?: string; params: Record<string, string>; preview?: Record<string, string> };

export const STARTERS: Starter[] = [
  { title: "Spending by category", params: { metric: "out", group: "category", chart: "ranked", limit: "10" } },
  { title: "Income vs spending", params: { metric: "net", group: "month", chart: "bars" } },
  { title: "Spending by group", params: { metric: "out", group: "month", split: "categoryGroup", chart: "stacked" } },
  { title: "Spending share", params: { metric: "out", group: "categoryGroup", chart: "donut" } },
  { title: "Balance over time", params: { metric: "balance", group: "month", chart: "line", range: "all" }, preview: { range: "12m" } },
  { title: "Spending trend", params: { metric: "out", group: "month", chart: "line" } },
  { title: "Spending by payee", params: { metric: "out", group: "description", chart: "ranked", limit: "10" } },
  { title: "Spending this month", name: "Spending", params: { metric: "out", group: "month", chart: "stat", range: "1m", compare: "prev" } },
  { title: "Spending by weekday", params: { metric: "out", group: "weekday", chart: "bars" } },
  { title: "Spending calendar", params: { metric: "out", group: "day", chart: "heatmap", range: "12m" } },
  { title: "Category tiles", params: { metric: "out", group: "category", chart: "treemap", limit: "12" } },
  { title: "Income sources", params: { metric: "in", group: "category", chart: "split" } },
];

export const WIDTHS = [
  { w: 3, label: "Quarter", short: "¼" },
  { w: 4, label: "Third", short: "⅓" },
  { w: 6, label: "Half", short: "½" },
  { w: 8, label: "Two thirds", short: "⅔" },
  { w: 12, label: "Full", short: "Full" },
];

export const RANGE_PRESETS = [
  { value: "1m", label: "This month" },
  { value: "lastmonth", label: "Last month" },
  { value: "3m", label: "Last 3 months" },
  { value: "6m", label: "Last 6 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "ytd", label: "This year" },
  { value: "lastyear", label: "Last year" },
  { value: "all", label: "All time" },
];

export function rangeKey(r: RangeSpec | null | undefined): string {
  if (!r) return "12m";
  if (r.mode === "inherit") return "inherit";
  if (r.mode === "all") return "all";
  if (r.mode === "month") return `m:${r.month}`;
  if (r.mode === "todate") return r.unit === "year" ? "ytd" : "1m";
  if (r.mode === "previous") return r.unit === "year" ? "lastyear" : "lastmonth";
  if (r.mode === "live") return `${r.n}${r.unit === "year" ? "y" : "m"}`;
  return "custom";
}
