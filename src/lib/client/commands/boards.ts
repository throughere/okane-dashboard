import { isDisplayCurrency } from "#lib/currency.ts";
import { WIDTHS, chartWidth } from "#lib/catalog.ts";
import { listDashboards, listPlacements, seedBoard } from "#lib/engine/boards.ts";
import type { Ledger, Widget } from "#lib/engine/ledger.ts";
import { parseConfig, parseRange, staticRange, type ReportConfig } from "#lib/engine/widgets.ts";
import { keepCurrency, ownCurrency } from "./settings.ts";
import { change, fail, int, isUuid, ledgerOf, merge, none, now, patch, put, text, uuid, type Change, type Put, type Source } from "./util.ts";

const width = (v: unknown) => Math.min(12, Math.max(3, int(v, "w", { fallback: 6 })));

function boardOf(l: Ledger, id: unknown) {
  const s = text(id);
  if (!isUuid(s)) fail("Dashboard not found");
  return l.dashboards.find((d) => d.id === s.toLowerCase()) ?? fail("Dashboard not found");
}

export function ensureDefaultDashboard(s: Source): Change {
  const l = ledgerOf(s);
  const [first] = listDashboards(l);
  if (first) return change([], [], undefined, first.id);
  const seed = seedBoard(now());
  const board = put("dashboard", seed.dashboard);
  const puts: Put[] = [board];
  for (const w of seed.widgets) {
    const widget = put("widget", w.widget);
    puts.push(widget, put("placement", w.placement, { parentId: board.id, refId: widget.id }));
  }
  return change(puts, [], undefined, board.id);
}

export function createDashboard(s: Source, input: { id?: string; name?: unknown }): Change {
  const l = ledgerOf(s);
  const name = text(input.name);
  if (!name) fail("Enter a name", "name");
  const made = l.dashboards.find((d) => d.id === input.id);
  if (made) return change(made.body.name === name ? [] : [patch("dashboard", made, { name })], [], "Dashboard added", made.id);
  const d = put("dashboard", {
    name,
    range: null,
    currency: null,
    sort: l.dashboards.length,
    isDefault: false,
  }, { id: input.id });
  return change([d], [], "Dashboard added", d.id);
}

export function renameDashboard(s: Source, input: { id: unknown; name: unknown }): Change {
  const l = ledgerOf(s);
  const b = boardOf(l, input.id);
  const name = text(input.name);
  if (!name) fail("Enter a name", "name");
  return change([patch("dashboard", b, { name })], [], "Renamed");
}

export function deleteDashboard(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const b = boardOf(l, input.id);
  const all = listDashboards(l);
  if (all.length <= 1) fail("You need at least one dashboard");
  const rest = all.find((d) => d.id !== b.id)!;
  return change([], [b.id], "Dashboard deleted", rest.id);
}

export function setDashboardRange(s: Source, input: { id: unknown; range?: unknown; from?: unknown; to?: unknown }): Change {
  const l = ledgerOf(s);
  const b = boardOf(l, input.id);
  const from = text(input.from);
  const to = text(input.to);
  const range = from || to ? staticRange(from, to) : parseRange(text(input.range));
  if (!range) fail("Enter a date");
  return change([patch("dashboard", b, { range })], [], "Period changed");
}

export function setDashboardCurrency(s: Source, input: { id: unknown; currency: unknown }): Change {
  const l = ledgerOf(s);
  const b = boardOf(l, input.id);
  const cur = Number(text(input.currency));
  if (!isDisplayCurrency(cur)) fail("Unknown currency");
  const own = patch("dashboard", b, { currency: ownCurrency(l, cur) });
  return change([...keepCurrency(l).filter((p) => p.id !== b.id), own], [], "Currency changed");
}

function placementOf(l: Ledger, id: string) {
  return l.placements.find((p) => p.id === id) ?? null;
}

function sorted(l: Ledger, dashboardId: string, ids: string[], extra?: Put<"placement">): Put[] {
  const puts: Put[] = [];
  ids.filter(isUuid).forEach((id, i) => {
    if (extra && id === extra.id) {
      extra.body = { ...extra.body, sort: i };
      return;
    }
    const p = placementOf(l, id);
    if (p && p.parentId === dashboardId && p.body.sort !== i) puts.push(patch("placement", p, { sort: i }));
  });
  return puts;
}

export function reorderPlacements(s: Source, input: { dashboardId: unknown; ids: unknown }): Change {
  const l = ledgerOf(s);
  const b = boardOf(l, input.dashboardId);
  const ids = Array.isArray(input.ids) ? input.ids.map(String) : text(input.ids).split(",");
  return change(sorted(l, b.id, ids), [], "Moved");
}

export function setPlacementWidth(s: Source, input: { id: unknown; w: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const w = width(input.w);
  const p = placementOf(l, id);
  if (!p || p.body.w === w) return none("Resized");
  return change([patch("placement", p, { w })], [], "Resized");
}

export function removePlacement(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  return change([], placementOf(l, id) ? [id] : [], "Removed");
}

function place(l: Ledger, widget: { id: string }, dashboardId: string, opts: { w: number; after?: string }): Change {
  const board = l.dashboards.find((d) => d.id === dashboardId) ?? fail("Dashboard not found");
  const list = listPlacements(l, board.id);
  if (l.placements.some((p) => p.parentId === board.id && p.refId === widget.id)) fail(`Already on ${board.body.name}`);
  const p = put("placement", { sort: list.length, w: opts.w }, { parentId: board.id, refId: widget.id });
  const puts: Put[] = [p];
  if (opts.after) {
    const ids = list.map((x) => x.id);
    ids.splice(ids.indexOf(opts.after) + 1, 0, p.id);
    puts.push(...sorted(l, board.id, ids, p));
  }
  return change(puts, [], undefined, p.id);
}

export function placeWidget(s: Source, input: { widgetId: unknown; dashboardId: unknown; w?: unknown; after?: unknown }): Change {
  const l = ledgerOf(s);
  const widget = l.widgetById.get(uuid(input.widgetId)) ?? fail("Widget not found");
  const board = boardOf(l, input.dashboardId);
  const w = text(input.w) ? width(input.w) : chartWidth(parseConfig(widget.body.config).chart);
  return { ...place(l, widget, board.id, { w, after: text(input.after) || undefined }), message: `Added to ${board.body.name}` };
}

export function movePlacement(s: Source, input: { id: unknown; dashboardId: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const dashboardId = uuid(input.dashboardId);
  const board = l.dashboards.find((d) => d.id === dashboardId) ?? fail("Dashboard not found");
  const moving = placementOf(l, id) ?? fail("Not found");
  const there = listPlacements(l, board.id);
  if (there.some((p) => p.widgetId === moving.refId)) fail(`Already on ${board.body.name}`);
  return change([patch("placement", moving, { sort: there.length }, { parentId: board.id })], [], `Moved to ${board.body.name}`);
}

function copyOf(w: Widget) {
  return put("widget", { name: `${w.body.name} (copy)`, config: parseConfig(w.body.config), updatedAt: now() });
}

export function duplicateWidget(s: Source, input: { widgetId: unknown }): Change {
  const l = ledgerOf(s);
  const w = l.widgetById.get(uuid(input.widgetId)) ?? fail("Widget not found");
  const copy = copyOf(w);
  return change([copy], [], "Duplicated", copy.id);
}

export function duplicateOnBoard(s: Source, input: { widgetId: unknown; dashboardId: unknown; id?: unknown; w?: unknown }): Change {
  const l = ledgerOf(s);
  const dashboardId = boardOf(l, input.dashboardId).id;
  const w = width(input.w);
  const copy = duplicateWidget(l, input).puts[0] as Put<"widget">;
  const placed = place(l, copy, dashboardId, { w, after: text(input.id) || undefined });
  return { ...merge(change([copy]), placed), message: "Duplicated", id: copy.id };
}

export function deleteWidget(s: Source, input: { widgetId: unknown }): Change {
  const l = ledgerOf(s);
  const id = text(input.widgetId);
  return change([], isUuid(id) && l.widgetById.has(id) ? [id] : [], "Deleted");
}

function readConfig(v: unknown): ReportConfig {
  try {
    return parseConfig(typeof v === "string" ? JSON.parse(v) : v);
  } catch {
    return fail("The widget couldn’t be read");
  }
}

export function saveReport(
  s: Source,
  input: { id: string; as?: string; name: unknown; dashboardId: unknown; config: unknown; w?: unknown },
): Change {
  const l = ledgerOf(s);
  const name = text(input.name);
  if (!name) fail("Enter a name", "name");
  const dashboardId = uuid(input.dashboardId);
  const config = readConfig(input.config);
  const w = Number(text(input.w));
  const valid = WIDTHS.some((x) => x.w === w);
  const existing = l.widgetById.get(input.id === "new" ? (input.as ?? "") : input.id);
  if (!existing) {
    if (input.id !== "new") fail("Widget not found");
    const widget = put("widget", { name, config, updatedAt: now() }, { id: input.as });
    const placed = place(l, widget, dashboardId, { w: valid ? w : chartWidth(config.chart) });
    return { ...merge(change([widget]), placed), message: "Saved", id: widget.id };
  }
  const puts: Put[] = [patch("widget", existing, { name, config, updatedAt: now() })];
  const p = listPlacements(l, dashboardId).find((x) => x.widgetId === existing.id);
  if (p && valid && w !== p.w) puts.push(patch("placement", placementOf(l, p.id)!, { w }));
  return change(puts, [], "Saved", existing.id);
}

export function unplaceWidget(s: Source, input: { widgetId: unknown; dashboardId: unknown }): Change {
  const l = ledgerOf(s);
  const on = text(input.dashboardId);
  if (!isUuid(on)) return none();
  const p = l.placements.find((x) => x.parentId === on && x.refId === text(input.widgetId));
  return change([], p ? [p.id] : [], "Removed from this dashboard", on);
}
