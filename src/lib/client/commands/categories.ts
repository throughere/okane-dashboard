import { CATEGORY_COLORS } from "#lib/category-look.ts";
import { renameInFilters, type FilterField } from "#lib/filters.ts";
import type { Condition } from "#lib/rules/match.ts";
import { categoryTree } from "#lib/engine/categories.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import { change, clean, fail, ledgerOf, none, optionalUuid, patch, put, same, text, uuid, type Change, type Put, type Source } from "./util.ts";

const groupKind = (k: string) => (k === "income" || k === "transfer" ? k : "expense");

function ownGroup(l: Ledger, groupId: string | null) {
  if (!groupId) return null;
  return l.groupById.get(groupId)?.id ?? fail("Group not found");
}

export function renameInWidgets(l: Ledger, field: FilterField, from: string, to: string): Put[] {
  return l.widgets.flatMap((w) => {
    const cfg = (w.body.config ?? {}) as { filters?: Record<string, unknown> };
    if (!cfg || typeof cfg !== "object" || !cfg.filters) return [];
    const next = renameInFilters(cfg.filters, field, from, to);
    if (same(next, cfg.filters)) return [];
    return [patch("widget", w, { config: { ...cfg, filters: next } })];
  });
}

export function renameInConditions(conds: Condition[], from: string, to: string): Condition[] {
  const old = from.trim().toLowerCase();
  return conds.map((c) => {
    if (c.field !== "category") return c;
    if (c.op === "equals" || c.op === "not_equals") return c.value.trim().toLowerCase() === old ? { ...c, value: to } : c;
    if (c.op === "in") {
      const items = c.value.split(",").map((v) => v.trim()).filter(Boolean);
      if (!items.some((v) => v.toLowerCase() === old)) return c;
      return { ...c, value: [...new Set(items.map((v) => (v.toLowerCase() === old ? to : v)))].join(", ") };
    }
    return c;
  });
}

function renameInRules(l: Ledger, from: string, to: string): Put[] {
  return l.rules.flatMap((r) => {
    const conds = r.body.conditions ?? [];
    const next = renameInConditions(conds, from, to);
    const setCategory = r.body.setCategory === from ? to : r.body.setCategory;
    if (setCategory === r.body.setCategory && same(next, conds)) return [];
    return [patch("rule", r, { setCategory, conditions: same(next, conds) ? r.body.conditions : next })];
  });
}

export function createGroup(s: Source, input: { name: unknown; kind?: unknown }): Change {
  const l = ledgerOf(s);
  const name = clean(text(input.name));
  if (!name) fail("Give the group a name");
  if (l.groups.some((g) => g.body.name === name)) fail(`A group named “${name}” already exists`);
  const g = put("group", { name, kind: groupKind(text(input.kind)), sort: l.groups.length });
  return change([g], [], "Group added", g.id);
}

export function updateGroup(s: Source, input: { id: unknown; name?: unknown; kind?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const set: { name?: string; kind?: string } = {};
  if (input.name !== undefined) {
    set.name = clean(text(input.name));
    if (!set.name) fail("Give the group a name");
  }
  if (text(input.kind)) set.kind = groupKind(text(input.kind));
  if (!Object.keys(set).length) return none("Group updated");
  const g = l.groupById.get(id) ?? fail("Group not found");
  if (set.name && l.groups.some((x) => x.id !== id && x.body.name === set.name)) fail(`A group named “${set.name}” already exists`);
  const puts: Put[] = [patch("group", g, set)];
  if (set.name && set.name !== g.body.name) puts.push(...renameInWidgets(l, "categoryGroup", g.body.name, set.name));
  return change(puts, [], "Group updated");
}

export function deleteGroup(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const g = l.groupById.get(uuid(input.id));
  const message = "Group deleted; its categories are now ungrouped";
  if (!g) return none(message);
  const freed = l.categories.filter((c) => c.body.groupId === g.id).map((c) => patch("category", c, { groupId: null }));
  return change(freed, [g.id], message);
}

export function createCategory(s: Source, input: { name: unknown; groupId?: unknown }): Change {
  const l = ledgerOf(s);
  const name = clean(text(input.name));
  const groupId = optionalUuid(input.groupId);
  if (!name) fail("Give the category a name");
  const group = ownGroup(l, groupId);
  if (l.categoryByName.has(name)) fail(`“${name}” already exists`);
  const c = put("category", { name, groupId: group, color: null, icon: null, sort: l.categories.length });
  return change([c], [], "Category added", c.id);
}

export function moveCategory(s: Source, input: { id: unknown; groupId?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const group = ownGroup(l, optionalUuid(input.groupId));
  const c = l.categories.find((x) => x.id === id);
  if (!c || c.body.groupId === group) return none("Moved");
  return change([patch("category", c, { groupId: group })], [], "Moved");
}

export function renameCategory(s: Source, input: { from: unknown; to: unknown }): Change & { merged: boolean } {
  const l = ledgerOf(s);
  const from = text(input.from);
  const to = clean(text(input.to));
  if (!to) fail("Give the category a name");
  if (to === from) return { ...none("Renamed everywhere"), merged: false };

  const puts: Put[] = [];
  for (const t of l.txs) {
    const b = t.doc.body;
    const category = b.category === from ? to : b.category;
    const edited = b.edit?.category === from ? { ...b.edit, category: to } : b.edit;
    if (category !== b.category || edited !== b.edit) puts.push(patch("transaction", t.doc, { category, edit: edited }));
  }
  puts.push(...renameInRules(l, from, to), ...renameInWidgets(l, "category", from, to));

  const named = l.categories.filter((c) => c.body.name === from);
  const merged = l.categoryByName.has(to);
  const deletes: string[] = [];
  if (merged) deletes.push(...named.map((c) => c.id));
  else puts.push(...named.map((c) => patch("category", c, { name: to })));
  return { ...change(puts, deletes, merged ? `Merged into “${to}”` : "Renamed everywhere"), merged };
}

export function setCategoryLook(s: Source, input: { id: unknown; color?: unknown; icon?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const c = l.categories.find((x) => x.id === id);
  if (!c) return none("Saved");
  const want = text(input.color);
  const color = Object.hasOwn(CATEGORY_COLORS, want) ? want : null;
  const icon = [...new Intl.Segmenter().segment(text(input.icon))][0]?.segment ?? null;
  return change([patch("category", c, { color, icon })], [], "Saved");
}

export function deleteCategory(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const c = l.categories.find((x) => x.id === id);
  if (!c) return none("Category deleted");
  const tree = categoryTree(l);
  const usage = [...tree.groups.flatMap((g) => g.categories), ...tree.ungrouped].find((x) => x.id === id);
  if (usage && (usage.transactions || usage.rules))
    fail(`“${c.body.name}” is used by ${usage.transactions} transactions and ${usage.rules} rules. Rename it into another category to merge instead`);
  return change([], [id], "Category deleted");
}
