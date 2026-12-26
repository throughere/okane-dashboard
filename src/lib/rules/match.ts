import { fromMinor, plainNumber } from "#lib/currency.ts";

export const FIELDS = [
  { id: "description", label: "Payee" },
  { id: "category", label: "Category" },
  { id: "mcc", label: "Shop type (MCC)" },
  { id: "amount", label: "Amount" },
  { id: "direction", label: "Direction" },
  { id: "provider", label: "Bank" },
  { id: "account", label: "Account" },
] as const;

export const OPS = [
  { id: "contains", label: "contains", kind: "text" },
  { id: "not_contains", label: "does not contain", kind: "text" },
  { id: "equals", label: "is", kind: "any" },
  { id: "not_equals", label: "is not", kind: "any" },
  { id: "starts_with", label: "starts with", kind: "text" },
  { id: "in", label: "is one of", kind: "list" },
  { id: "regex", label: "matches pattern", kind: "text" },
  { id: "gt", label: "is more than", kind: "number" },
  { id: "lt", label: "is less than", kind: "number" },
] as const;

export type Condition = {
  field: (typeof FIELDS)[number]["id"];
  op: (typeof OPS)[number]["id"];
  value: string;
};

export type RuleRow = {
  id: string;
  name: string;
  priority: number;
  enabled: boolean;
  conditions: unknown;
  match: string;
  set_category: string | null;
  set_description: string | null;
  set_excluded: boolean | null;
  created_at: Date;
};

export type Candidate = {
  id: string;
  description: string | null;
  category: string | null;
  mcc: number | null;
  amount: bigint;
  currency: number;
  provider: string;
  account: string;
};

function fieldValue(tx: Candidate, field: Condition["field"]): string | number | null {
  switch (field) {
    case "description": return tx.description;
    case "category": return tx.category;
    case "mcc": return tx.mcc;
    case "amount": return fromMinor(tx.amount, tx.currency);
    case "direction": return tx.amount >= 0n ? "in" : "out";
    case "provider": return tx.provider;
    case "account": return tx.account;
  }
}

const FIELD_IDS = new Set<string>(FIELDS.map((f) => f.id));
const OP_IDS = new Set<string>(OPS.map((o) => o.id));

export function regexProblem(pattern: string): string | null {
  if (pattern.length > 200) return "This pattern is too long";
  if (/\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)[*+{]/.test(pattern)) {
    return "This pattern is too complex";
  }
  try {
    new RegExp(pattern, "i");
    return null;
  } catch {
    return "This pattern doesn’t work";
  }
}

const number = (s: string) => Number(plainNumber(s).replace("−", "-"));
const isAmount = (c: { field: string; op: string }) => c.field === "amount" && (c.op === "equals" || c.op === "not_equals");

export function conditionProblem(c: { field: string; op: string; value: string }): string | null {
  if (!FIELD_IDS.has(c.field) || !OP_IDS.has(c.op)) return "Something is wrong with this condition";
  if (c.op === "regex") return regexProblem(c.value.trim());
  if ((c.op === "gt" || c.op === "lt" || isAmount(c)) && !Number.isFinite(number(c.value))) return "Enter a number";
  return null;
}

type Test = (tx: Candidate) => boolean;

function compileCondition(c: Condition): Test {
  const needle = c.value.trim();
  if (needle === "") return () => false;

  if (c.op === "gt" || c.op === "lt") {
    const v = number(needle);
    if (!Number.isFinite(v)) return () => false;
    return (tx) => {
      const value = fieldValue(tx, c.field);
      const n = Number(value);
      return value != null && Number.isFinite(n) && (c.op === "gt" ? n > v : n < v);
    };
  }

  if (c.op === "regex") {
    let re: RegExp;
    try {
      re = new RegExp(needle, "i");
    } catch {
      return () => false;
    }
    return (tx) => re.test(String(fieldValue(tx, c.field) ?? ""));
  }

  const nee = isAmount(c) ? String(number(needle)) : needle.toLowerCase();
  const list = c.op === "in" ? nee.split(",").map((v) => v.trim()).filter(Boolean) : [];
  return (tx) => {
    const hay = String(fieldValue(tx, c.field) ?? "").toLowerCase();
    switch (c.op) {
      case "contains": return hay.includes(nee);
      case "not_contains": return !hay.includes(nee);
      case "equals": return hay === nee;
      case "not_equals": return hay !== nee;
      case "starts_with": return hay.startsWith(nee);
      case "in": return list.includes(hay);
      default: return false;
    }
  };
}

export function compileConditions(conds: Condition[], match: string = "all"): Test {
  const tests = conds.map(compileCondition);
  return match === "any" ? (tx) => tests.some((t) => t(tx)) : (tx) => tests.every((t) => t(tx));
}

export type Outcome = { ruleIds: string[]; category: string | null; description: string | null; excluded: boolean | null };

export type Does = Pick<RuleRow, "set_category" | "set_description" | "set_excluded">;

export const adds = (r: Does, o: Outcome) =>
  Boolean((r.set_category && o.category == null) || (r.set_description && o.description == null) || (r.set_excluded && !o.excluded));

export const after = (tx: Candidate, o: Outcome): Candidate => ({ ...tx, category: o.category ?? tx.category, description: o.description ?? tx.description });

export function ruleRunner(rules: RuleRow[]): (tx: Candidate) => Outcome {
  const compiled = rules
    .filter((r) => r.enabled)
    .map((r) => {
      const conds = (r.conditions as Condition[]) ?? [];
      return { rule: r, test: conds.length ? compileConditions(conds, r.match) : () => true };
    });
  return (tx) => {
    const o: Outcome = { ruleIds: [], category: null, description: null, excluded: null };
    let seen = tx;
    for (const { rule: r, test } of compiled) {
      if (!adds(r, o) || !test(seen)) continue;
      o.ruleIds.push(r.id);
      o.category ??= r.set_category || null;
      o.description ??= r.set_description || null;
      o.excluded ??= r.set_excluded || null;
      seen = after(tx, o);
    }
    return o;
  };
}
