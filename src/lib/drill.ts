import { orGroups, fromGroups, type FilterCond } from "./filters.ts";
import { addDays, isDay, ymd } from "./engine/clock.ts";
import type { ReportConfig } from "./engine/widgets.ts";

export type DrillSpec = {
  label: string;
  from?: string | null;
  to?: string | null;
  currency?: number;
  direction?: "in" | "out";
  include?: FilterCond[];
  exclude?: FilterCond[];
  search?: string;
  group?: string;
  key?: string;
  shift?: { start: number; end: number };
  rule?: string;
  regular?: string;
  counted: boolean;
};

export const bankOrAccount = (c: FilterCond) => c.field === "provider" || c.field === "account";

const DATED = ["day", "month", "year"];
export const HOLDERS = ["account", "provider", "currency"];

export const balanceGroup = (group: string) => (group === "day" || group === "year" || HOLDERS.includes(group) ? group : "month");

export function drillSpec(
  c: ReportConfig,
  window: { from: string | null; to: string | null },
  name: string,
  key: string | null,
  rowLabel?: string,
  currency?: number,
): DrillSpec {
  const f = c.filters ?? {};
  const dated = DATED.includes(c.metric === "balance" ? balanceGroup(c.group) : c.group);
  const label = [name, dated ? "" : rowLabel].filter(Boolean).join(" · ");
  if (c.metric === "balance") {
    const spec: DrillSpec = {
      label,
      counted: false,
      currency,
      from: null,
      to: window.to,
      include: fromGroups(orGroups(f.include, bankOrAccount)),
      exclude: f.exclude,
    };
    if (key !== null) {
      spec.group = balanceGroup(c.group);
      spec.key = key;
    }
    return spec;
  }

  const spec: DrillSpec = {
    label,
    counted: true,
    currency,
    from: window.from,
    to: window.to,
    include: f.include,
    exclude: f.exclude,
    search: f.search || undefined,
  };
  const dir = c.metric === "in" || c.metric === "out" ? c.metric : f.direction;
  if (dir === "in" || dir === "out") spec.direction = dir;
  if (key !== null || c.monthShift) spec.group = c.group;
  if (key !== null) spec.key = key;
  if (c.monthShift) spec.shift = c.monthShift;
  return spec;
}

export const drillHref = (spec: DrillSpec) => `/transactions#${new URLSearchParams({ d: JSON.stringify(spec) })}`;

export function parseDrill(raw: string | null): DrillSpec | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return s && typeof s === "object" && typeof s.label === "string" ? (s as DrillSpec) : null;
  } catch {
    return null;
  }
}

export function splitDrill(d: DrillSpec): { spec: DrillSpec; from: string | null; to: string | null } {
  const { from: start, to: end, group, key, shift, ...rest } = d;
  let from = isDay(start) ? start : null, to = isDay(end) ? end : null;
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(typeof key === "string" ? key : "");
  if (!m || !DATED.includes(group ?? "")) return { spec: { ...rest, group, key, shift }, from, to };
  const [year, month, day] = m.slice(1).map((x) => (x ? Number(x) : null)) as [number, number | null, number | null];
  const moved = group !== "day" && shift ? shift : { start: 0, end: 0 };
  const first = addDays(ymd(year, month ?? 1, day ?? 1), moved.start);
  const last = addDays(day ? ymd(year, month!, day) : ymd(year, month ? month + 1 : 13, 0), Math.min(moved.start, moved.end));
  if (d.counted !== false && (!from || first > from)) from = first;
  if (!to || last < to) to = last;
  return { spec: rest, from, to };
}
