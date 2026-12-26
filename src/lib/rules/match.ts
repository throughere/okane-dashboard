import { fromMinor } from "#lib/currency.ts";

export const FIELDS = [
  { id: "description", label: "Payee" },
  { id: "category", label: "Category (from bank)" },
  { id: "mcc", label: "MCC" },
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
  { id: "regex", label: "matches regex", kind: "text" },
  { id: "gt", label: "greater than", kind: "number" },
  { id: "lt", label: "less than", kind: "number" },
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
  if (pattern.length > 200) return "Regex is too long (200 characters at most)";
  if (/\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)[*+{]/.test(pattern)) {
    return "Regex has a nested repeat like (a+)+, which can hang the server";
  }
  try {
    new RegExp(pattern, "i");
    return null;
  } catch {
    return "Regex is not valid";
  }
}

export function conditionProblem(c: { field: string; op: string; value: string }): string | null {
  if (!FIELD_IDS.has(c.field)) return `Unknown field ${c.field}`;
  if (!OP_IDS.has(c.op)) return `Unknown operator ${c.op}`;
  if (c.op === "regex") return regexProblem(c.value.trim());
  if ((c.op === "gt" || c.op === "lt") && !Number.isFinite(Number(c.value.trim().replace(",", ".")))) {
    return `"${c.value}" is not a number`;
  }
  return null;
}

type Test = (tx: Candidate) => boolean;

function compileCondition(c: Condition): Test {
  const needle = c.value.trim();
  if (needle === "") return () => false;

  if (c.op === "gt" || c.op === "lt") {
    const v = Number(needle.replace(",", "."));
    if (!Number.isFinite(v)) return () => false;
    return (tx) => {
      const n = Number(fieldValue(tx, c.field));
      return Number.isFinite(n) && (c.op === "gt" ? n > v : n < v);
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

  const nee = needle.toLowerCase();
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

export function ruleMatcher(rules: RuleRow[]): (tx: Candidate) => RuleRow | null {
  const compiled = rules
    .filter((r) => r.enabled)
    .map((r) => {
      const conds = (r.conditions as Condition[]) ?? [];
      return { rule: r, test: conds.length ? compileConditions(conds, r.match) : () => true };
    });
  return (tx) => compiled.find((c) => c.test(tx))?.rule ?? null;
}
