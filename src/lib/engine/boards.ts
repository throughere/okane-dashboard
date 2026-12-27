import { isUuid } from "./clock.ts";
import { collate } from "./collate.ts";
import { boardOrder, type Dashboard, type Ledger } from "./ledger.ts";
import { DEFAULT_CONFIG, DEFAULT_RANGE, parseConfig, type ReportConfig } from "./widgets.ts";

const time = (s: string) => Date.parse(s);

export function listDashboards(l: Ledger): Dashboard[] {
  return l.dashboards.slice().sort(boardOrder);
}

export const boardCurrency = (l: Ledger, b: Dashboard | null | undefined) => b?.body.currency ?? l.currency;

export function getDashboard(l: Ledger, id: string) {
  if (!isUuid(id)) return null;
  return l.dashboards.find((d) => d.id === id) ?? null;
}

export function listPlacements(l: Ledger, dashboardId: string) {
  if (!isUuid(dashboardId)) return [];
  return l.placements
    .filter((p) => p.parentId === dashboardId && l.widgetById.has(p.refId ?? ""))
    .sort((a, b) => a.body.sort - b.body.sort || time(a.createdAt) - time(b.createdAt))
    .map((p) => {
      const w = l.widgetById.get(p.refId!)!;
      return {
        id: p.id,
        widgetId: w.id,
        name: w.body.name,
        config: parseConfig(w.body.config),
        w: p.body.w,
        sort: p.body.sort,
      };
    });
}

function showing(l: Ledger) {
  const order = listDashboards(l);
  const rank = new Map(order.map((d, i) => [d.id, i]));
  const by = new Map<string, { id: string; name: string }[]>();
  const list = l.placements
    .filter((p) => rank.has(p.parentId ?? ""))
    .sort((a, b) => rank.get(a.parentId!)! - rank.get(b.parentId!)! || time(a.createdAt) - time(b.createdAt));
  for (const p of list) {
    const k = p.refId ?? "";
    if (!by.has(k)) by.set(k, []);
    by.get(k)!.push({ id: p.parentId!, name: order[rank.get(p.parentId!)!].body.name });
  }
  return by;
}

export function dashboardsShowing(l: Ledger, widgetId: string) {
  if (!isUuid(widgetId)) return [];
  return showing(l).get(widgetId) ?? [];
}

export function listLibrary(l: Ledger) {
  const on = showing(l);
  return l.widgets
    .slice()
    .sort((a, b) => collate(a.body.name, b.body.name))
    .map((w) => ({
      id: w.id,
      name: w.body.name,
      config: parseConfig(w.body.config),
      createdAt: w.createdAt,
      updatedAt: w.body.updatedAt ?? w.updatedAt,
      on: on.get(w.id) ?? [],
    }));
}

export function getWidget(l: Ledger, id: string) {
  if (!isUuid(id)) return null;
  const w = l.widgetById.get(id);
  return w ? { id: w.id, name: w.body.name, config: parseConfig(w.body.config), updatedAt: w.body.updatedAt ?? w.updatedAt } : null;
}

export const SEED: { name: string; w: number; config: Partial<ReportConfig> }[] = [
  { name: "Income", w: 3, config: { group: "month", metric: "in", chart: "stat", compare: "prev", limit: null } },
  { name: "Spending", w: 3, config: { group: "month", metric: "out", chart: "stat", compare: "prev", limit: null } },
  { name: "Net", w: 3, config: { group: "month", metric: "net", chart: "stat", compare: "prev", limit: null } },
  { name: "Transactions", w: 3, config: { group: "month", metric: "count", chart: "stat", compare: "prev", limit: null } },
  {
    name: "Income vs spending", w: 12,
    config: { group: "month", metric: "net", chart: "bars", limit: null, sort: { by: "label", dir: "asc" } },
  },
  { name: "Spending by category", w: 6, config: { group: "category", metric: "out", chart: "ranked", limit: 10 } },
  { name: "Spending by payee", w: 6, config: { group: "description", metric: "out", chart: "ranked", limit: 10 } },
  { name: "Net by account", w: 6, config: { group: "account", metric: "net", chart: "ranked", limit: null } },
  { name: "Net by bank", w: 6, config: { group: "provider", metric: "net", chart: "ranked", limit: null } },
];

export function seedBoard(now: string = new Date().toISOString()) {
  return {
    dashboard: { name: "Main", range: DEFAULT_RANGE, currency: null, sort: 0, isDefault: false },
    widgets: SEED.map((s, i) => ({
      widget: { name: s.name, config: parseConfig({ ...DEFAULT_CONFIG, ...s.config, range: { mode: "inherit" } }), updatedAt: now },
      placement: { sort: i, w: s.w },
    })),
  };
}
