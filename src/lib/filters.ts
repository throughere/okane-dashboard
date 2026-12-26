export const FILTER_FIELDS = [
  { id: "category", label: "Category" },
  { id: "categoryGroup", label: "Category group" },
  { id: "provider", label: "Bank" },
  { id: "account", label: "Account" },
] as const;

export type FilterField = (typeof FILTER_FIELDS)[number]["id"];
export type FilterCond = {
  field: FilterField;
  values: string[];
  or?: boolean;
};

export type Filters = {
  include?: FilterCond[];
  exclude?: FilterCond[];
};

export function orGroups(conds?: FilterCond[], keep: (c: FilterCond) => boolean = () => true) {
  const groups: FilterCond[][] = [];
  (conds ?? []).forEach((c, i) => {
    if (i === 0 || c.or) groups.push([]);
    if (c.values.length && keep(c)) groups[groups.length - 1].push(c);
  });
  return groups.filter((g) => g.length);
}

export const fromGroups = (groups: FilterCond[][]) =>
  groups.flatMap((g) => g.map((c, i) => ({ ...c, or: i === 0 ? true : undefined })));

export const live = (conds?: FilterCond[]) => orGroups(conds).flat();

export function renameInFilters<T extends Filters>(f: T, field: FilterField, from: string, to: string): T {
  const swap = (conds?: FilterCond[]) =>
    conds?.map((c) => (c.field === field ? { ...c, values: [...new Set(c.values.map((v) => (v === from ? to : v)))] } : c));
  return { ...f, include: swap(f.include), exclude: swap(f.exclude) };
}

export function cleanConds(raw: unknown): FilterCond[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const conds = raw.flatMap((c): FilterCond[] => {
    if (!c || typeof c !== "object") return [];
    const { field, values, or } = c as Record<string, unknown>;
    if (!FILTER_FIELDS.some((f) => f.id === field) || !Array.isArray(values)) return [];
    const cond: FilterCond = { field: field as FilterField, values: values.filter((v): v is string => typeof v === "string") };
    if (or === true) cond.or = true;
    return [cond];
  });
  return conds.length ? conds : undefined;
}
