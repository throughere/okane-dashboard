import { sameName } from "#lib/bank/accounts.ts";
import { categoryColor, oneEmoji } from "#lib/category-look.ts";
import { renameInFilters, type FilterField } from "#lib/filters.ts";
import type { Condition } from "#lib/rules/match.ts";
import { categoryTree } from "#lib/engine/categories.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import { change, clean, fail, ledgerOf, merge, newId, none, optionalUuid, patch, put, same, text, uuid, type Change, type Put, type Source } from "./util.ts";

const groupKind = (k: string) => (k === "income" || k === "transfer" ? k : "expense");


export const categoryNamed = (l: Ledger, name: string) =>
  l.categoryByName.get(name) ?? l.categories.find((c) => sameName(c.body.name, name));

function freeGroupName(l: Ledger, name: string, id?: string) {
  if (!name) fail("Enter a name", "name");
  const taken = l.groups.find((g) => g.id !== id && sameName(g.body.name, name));
  if (taken) fail(`“${taken.body.name}” already exists`, "name");
  return name;
}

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

export function createGroup(s: Source, input: { id?: string; name: unknown; kind?: unknown }): Change {
  const l = ledgerOf(s);
  const name = freeGroupName(l, clean(text(input.name)), input.id);
  const g = put("group", { name, kind: groupKind(text(input.kind)), sort: l.groups.length }, { id: input.id });
  return change([g], [], "Group added", g.id);
}

export function updateGroup(s: Source, input: { id: unknown; name?: unknown; kind?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const set: { name?: string; kind?: string } = {};
  if (input.name !== undefined) set.name = freeGroupName(l, clean(text(input.name)), id);
  if (text(input.kind)) set.kind = groupKind(text(input.kind));
  if (!Object.keys(set).length) return none("Group saved");
  const g = l.groupById.get(id) ?? fail("Group not found");
  const puts: Put[] = [patch("group", g, set)];
  if (set.name && set.name !== g.body.name) puts.push(...renameInWidgets(l, "categoryGroup", g.body.name, set.name));
  return change(puts, [], "Group saved");
}

export function deleteGroup(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const g = l.groupById.get(uuid(input.id));
  if (!g) return none("Group deleted");
  const freed = l.categories.filter((c) => c.body.groupId === g.id).map((c) => patch("category", c, { groupId: null }));
  return change(freed, [g.id], "Group deleted");
}

const readLook = (input: { color?: unknown; icon?: unknown }) => {
  const color = text(input.color);
  return {
    color: categoryColor(color) ? color : null,
    icon: oneEmoji(text(input.icon)),
  };
};

export function createCategory(s: Source, input: { id?: string; name: unknown; groupId?: unknown; color?: unknown; icon?: unknown }): Change {
  const l = ledgerOf(s);
  const name = clean(text(input.name));
  const groupId = optionalUuid(input.groupId);
  if (!name) fail("Enter a name", "name");
  const group = ownGroup(l, groupId);
  const taken = categoryNamed(l, name);
  if (taken && taken.id !== input.id) fail(`“${taken.body.name}” already exists`, "name");
  const c = put("category", { name, groupId: group, ...readLook(input), sort: l.categories.length }, { id: input.id });
  return change([c], [], "Category added", c.id);
}

const unsaved = new Map<string, string>();

export function withCategory(s: Source, made: string, rest: Change): Change {
  const l = ledgerOf(s), name = clean(made);
  if (!name || categoryNamed(l, name)) return rest;
  const kept = unsaved.get(name);
  const id = kept && !l.categories.some((c) => c.id === kept) ? kept : newId();
  unsaved.set(name, id);
  return merge(createCategory(s, { id, name }), rest);
}

export function moveCategory(s: Source, input: { id: unknown; groupId?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const group = ownGroup(l, optionalUuid(input.groupId));
  const c = l.categories.find((x) => x.id === id);
  if (!c || c.body.groupId === group) return none("Moved");
  return change([patch("category", c, { groupId: group })], [], "Moved");
}

export function mergeTarget(l: Ledger, from: string, to: string): string | null {
  const name = clean(to);
  if (!name || name === from) return null;
  const others = l.categories.map((c) => c.body.name).filter((n) => n !== from);
  return others.find((n) => n === name) ?? others.find((n) => sameName(n, name)) ?? null;
}

export function renameCategory(s: Source, input: { from: unknown; to: unknown }): Change & { merged: boolean } {
  const l = ledgerOf(s);
  const from = text(input.from);
  const typed = clean(text(input.to));
  if (!typed) fail("Enter a name", "name");
  const target = mergeTarget(l, from, typed);
  const to = target ?? typed;
  if (to === from) return { ...none("Renamed"), merged: false };

  const puts: Put[] = [];
  for (const t of l.txs) {
    const b = t.doc.body;
    const category = b.category === from ? to : b.category;
    const edited = b.edit?.category === from ? { ...b.edit, category: to } : b.edit;
    if (category !== b.category || edited !== b.edit) puts.push(patch("transaction", t.doc, { category, edit: edited }));
  }
  puts.push(...renameInRules(l, from, to), ...renameInWidgets(l, "category", from, to));

  const named = l.categories.filter((c) => c.body.name === from);
  const merged = target != null;
  const deletes: string[] = [];
  if (merged) deletes.push(...named.map((c) => c.id));
  else puts.push(...named.map((c) => patch("category", c, { name: to })));
  return { ...change(puts, deletes, merged ? `Merged into “${to}”` : "Renamed"), merged };
}

export function updateCategory(s: Source, input: { id: unknown; name: unknown; groupId?: unknown; color?: unknown; icon?: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const c = l.categories.find((x) => x.id === id) ?? fail("Category not found");
  const renamed = renameCategory(l, { from: c.body.name, to: input.name });
  if (renamed.merged) return renamed;
  const name = clean(text(input.name));
  const groupId = ownGroup(l, optionalUuid(input.groupId));
  return merge(renamed, change([patch("category", c, { name, groupId, ...readLook(input) })], [], "Category saved"));
}

export function deleteCategory(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const c = l.categories.find((x) => x.id === id);
  if (!c) return none("Category deleted");
  const tree = categoryTree(l);
  const usage = [...tree.groups.flatMap((g) => g.categories), ...tree.ungrouped].find((x) => x.id === id);
  const twin = l.categories.some((x) => x.id !== id && x.body.name === c.body.name);
  if (!twin && usage && (usage.transactions || usage.rules))
    fail(`“${c.body.name}” is in use`);
  return change([], [id], "Category deleted");
}
