import { orGroups, fromGroups, type FilterCond } from "./filters.ts";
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
  counted: boolean;
};

export const bankOrAccount = (c: FilterCond) => c.field === "provider" || c.field === "account";

export const balanceGroup = (group: string) => (group === "day" || group === "year" ? group : "month");

export function drillSpec(
  c: ReportConfig,
  window: { from: string | null; to: string | null },
  name: string,
  key: string | null,
  rowLabel?: string,
  currency?: number,
): DrillSpec {
  const f = c.filters ?? {};
  const label = [name, rowLabel].filter(Boolean).join(" · ");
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
  if (key !== null) {
    spec.group = c.group;
    spec.key = key;
    if (c.monthShift) spec.shift = c.monthShift;
  }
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
