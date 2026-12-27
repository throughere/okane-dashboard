import { DEFAULT_WEEK_START, weekdayName, type WeekStart } from "./dates.ts";
import { HOLDERS } from "./drill.ts";
import type { GroupKey } from "./engine/query.ts";
import type { ChartKind, ReportConfig } from "./engine/widgets.ts";

type Metric = ReportConfig["metric"];
type Asked<K extends keyof ReportConfig> = Pick<ReportConfig, K>;

export type Period = "day" | "month" | "year";
export const isPeriod = (group: string): group is Period => group === "day" || group === "month" || group === "year";

const PERIODS: GroupKey[] = ["month", "year", "day"];
const OVER_TIME: GroupKey[] = ["month", "year", "weekday", "day"];
const DETAILS: GroupKey[] = ["category", "categoryGroup", "description"];
const HOLD = HOLDERS as GroupKey[];

const SHARES: ChartKind[] = ["donut", "split", "treemap"];
const NEAREST: Partial<Record<ChartKind, ChartKind>> = { stacked: "bars", heatmap: "bars", donut: "ranked", split: "ranked", treemap: "ranked" };

export function canDraw(metric: Metric, chart: ChartKind) {
  if (metric === "balance") return chart !== "stacked" && chart !== "heatmap";
  if (metric === "net") return chart !== "stacked" && chart !== "heatmap" && !SHARES.includes(chart);
  return true;
}

export function groupsFor(metric: Metric, chart: ChartKind): GroupKey[] {
  if (chart === "line" || chart === "area" || chart === "stat") return PERIODS;
  if (chart === "heatmap") return OVER_TIME;
  if (metric === "balance") return SHARES.includes(chart) ? HOLD : chart === "ranked" ? ["month", "year", ...HOLD] : [...PERIODS, ...HOLD];
  const times = SHARES.includes(chart) ? ["weekday" as const] : chart === "ranked" ? OVER_TIME.filter((g) => g !== "day") : OVER_TIME;
  return [...times, ...DETAILS, ...HOLD];
}

const PARTS: GroupKey[] = ["categoryGroup", "category", "description", ...HOLD];
const WITHIN: Partial<Record<GroupKey, GroupKey[]>> = { category: ["categoryGroup"], account: ["provider", "currency"] };
export const splitsFor = (group: GroupKey) => PARTS.filter((g) => g !== group && !WITHIN[group]?.includes(g));

export const canSplit = (c: Asked<"metric" | "chart">) => c.chart === "stacked" || (c.chart === "area" && c.metric !== "net" && c.metric !== "balance");

export const canRun = (c: Asked<"metric" | "chart" | "group">) =>
  c.metric !== "balance" && ["bars", "line", "area", "table"].includes(c.chart) && isPeriod(c.group);

export const canLimit = (c: Asked<"chart" | "group">) =>
  ["ranked", "bars", "stacked", "treemap", "table"].includes(c.chart) && !isPeriod(c.group) && c.group !== "weekday";

export const canSort = (c: Asked<"metric" | "chart" | "group" | "cumulative">) => {
  if (c.chart === "bars" || c.chart === "stacked") return !isPeriod(c.group) && c.group !== "weekday";
  return ["ranked", "table", "donut", "split"].includes(c.chart) && !(c.cumulative && canRun(c));
};

export const canCompare = (c: Asked<"metric" | "chart" | "group">) =>
  c.chart === "stat" || (c.chart === "ranked" && c.metric !== "balance" && !isPeriod(c.group));

export const isPaired = (c: Asked<"metric" | "chart" | "group" | "cumulative" | "display">) =>
  c.chart === "bars" && c.metric === "net" && !c.display.single && !(c.cumulative && canRun(c));

type Sort = ReportConfig["sort"];

export const sortFor = (group: GroupKey): Sort => (isPeriod(group) ? { by: "date", dir: "asc" } : { by: "value", dir: "desc" });

export function sortsFor(c: Asked<"metric" | "group">, weekStart: WeekStart = DEFAULT_WEEK_START): (Sort & { label: string })[] {
  const bySize = [{ by: "value", dir: "desc", label: "Biggest first" }, { by: "value", dir: "asc", label: "Smallest first" }] as const;
  if (c.group === "weekday") return [{ by: "date", dir: "asc", label: `${weekdayName(weekStart)} first` }, ...bySize];
  if (!isPeriod(c.group)) return [...bySize, { by: "label", dir: "desc", label: "A to Z" }, { by: "label", dir: "asc", label: "Z to A" }];
  const byDate = [{ by: "date", dir: "asc", label: "Oldest first" }, { by: "date", dir: "desc", label: "Newest first" }] as const;
  return c.metric === "balance" ? [...byDate] : [...byDate, ...bySize];
}

export function fit(c: ReportConfig): ReportConfig {
  const chart = canDraw(c.metric, c.chart) ? c.chart : NEAREST[c.chart]!;
  const groups = groupsFor(c.metric, chart);
  const known = groups.includes(c.group) || (c.group === "mcc" && groups.includes("category"));
  let group = known ? c.group
    : isPeriod(c.group) && groups.includes("month") ? "month"
    : chart === "heatmap" ? "day"
    : groups.includes("category") ? "category"
    : groups.includes("account") ? "account"
    : "month";

  let split: GroupKey | null = null;
  if (canSplit({ metric: c.metric, chart })) {
    const asked = c.split && PARTS.includes(c.split) ? c.split : null;
    if (asked) split = splitsFor(group).includes(asked) ? asked : splitsFor(group)[0];
    else if (chart === "area") split = c.group !== group && PARTS.includes(c.group) ? c.group : null;
    else if (PARTS.includes(group)) [split, group] = [group, "month"];
    else split = "categoryGroup";
  }

  const next = { ...c, chart, group, split };
  const sorts = sortsFor(next);
  const sort = sorts.find((s) => s.by === c.sort.by && s.dir === c.sort.dir) ?? sorts.find((s) => s.by === c.sort.by) ?? sortFor(group);
  return {
    ...next,
    sort: { by: sort.by, dir: sort.dir },
    compare: canCompare(next) ? c.compare : "none",
    cumulative: c.cumulative && canRun(next),
  };
}
