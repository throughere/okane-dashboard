import { fromMinor } from "#lib/currency.ts";
import { compileConditions, conditionProblem, ruleMatcher, type Candidate, type Condition } from "#lib/rules/match.ts";
import { ruleOrder, ruleRow, type Ledger, type Rule, type Tx } from "#lib/engine/ledger.ts";
import type { Bodies } from "#lib/engine/model.ts";
import { change, fail, int, ledgerOf, none, now, patch, put, text, uuid, type Change, type Put, type Source } from "./util.ts";

export type RuleInput = {
  name: unknown;
  priority?: unknown;
  conditions: { field: unknown; op: unknown; value: unknown }[];
  match?: unknown;
  setCategory?: unknown;
  setDescription?: unknown;
  setExcluded?: unknown;
};

export const candidate = (t: Tx): Candidate => {
  const b = t.doc.body;
  return {
    id: t.id,
    description: b.description,
    category: b.category,
    mcc: b.mcc,
    amount: BigInt(b.amount),
    currency: b.currency,
    provider: t.provider,
    account: t.account.label,
  };
};

export function readConditions(raw: RuleInput["conditions"]): Condition[] {
  const conditions = (raw ?? [])
    .map((c) => ({ field: String(c.field ?? ""), op: String(c.op ?? ""), value: String(c.value ?? "") }))
    .filter((c) => c.value.trim() !== "");
  if (!conditions.length) fail("Add at least one condition with a value");
  for (const c of conditions) {
    const problem = conditionProblem(c);
    if (problem) fail(problem);
  }
  return conditions as Condition[];
}

const readMatch = (v: unknown) => (v === "any" ? "any" : "all");

const checked = (v: unknown) => v === true || v === "on" || v === "true";

export function readRule(input: RuleInput) {
  const name = text(input.name);
  if (!name) fail("Rule name is required");
  const conditions = readConditions(input.conditions);
  const setCategory = text(input.setCategory) || null;
  const setDescription = text(input.setDescription) || null;
  const setExcluded = checked(input.setExcluded) || null;
  if (!setCategory && !setDescription && !setExcluded) fail("A rule must do something: set a category, a payee, or exclude");
  return {
    name,
    priority: int(input.priority, "priority", { fallback: 100, min: 0, max: 100000 }),
    conditions,
    match: readMatch(input.match),
    setCategory,
    setDescription,
    setExcluded,
  };
}

export function matchedWith(l: Ledger, rules: Rule[]) {
  const match = ruleMatcher(ruleOrder(rules).map(ruleRow));
  let matched = 0;
  for (const t of l.txs) if (match(candidate(t))) matched++;
  return { matched, total: l.txs.length };
}

function after(l: Ledger, puts: Put[], deletes: string[]) {
  const byId = new Map<string, Rule>(l.rules.map((r) => [r.id, r]));
  for (const p of puts) if (p.kind === "rule") byId.set(p.id, p as Put<"rule">);
  for (const d of deletes) byId.delete(d);
  return matchedWith(l, [...byId.values()]);
}

export function createRule(s: Source, input: RuleInput): Change {
  const l = ledgerOf(s);
  const r = put("rule", { ...readRule(input), enabled: true, createdAt: now() } satisfies Bodies["rule"]);
  return change([r], [], `Rule created · applied to ${after(l, [r], []).matched} transactions`, r.id);
}

export function updateRule(s: Source, input: RuleInput & { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const body = readRule(input);
  const r = l.rules.find((x) => x.id === id) ?? fail("Rule not found");
  const p = patch("rule", r, body);
  return change([p], [], `Saved · applied to ${after(l, [p], []).matched} transactions`);
}

export function toggleRule(s: Source, input: { id: unknown; enabled: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const r = l.rules.find((x) => x.id === id);
  const enabled = checked(input.enabled);
  const puts = r && r.body.enabled !== enabled ? [patch("rule", r, { enabled })] : [];
  return change(puts, [], `Applied to ${after(l, puts, []).matched} transactions`);
}

export function deleteRule(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  return change([], l.rules.some((r) => r.id === id) ? [id] : [], "Rule deleted");
}

export function applyRules(s: Source): Change {
  const l = ledgerOf(s);
  const { matched, total } = matchedWith(l, l.rules);
  return none(`Applied: ${matched} of ${total} transactions`);
}

export function previewRule(s: Source, input: { conditions: RuleInput["conditions"]; match?: unknown }) {
  const l = ledgerOf(s);
  const conditions = readConditions(input.conditions);
  const test = compileConditions(conditions, readMatch(input.match));
  const hit = l.txs.map(candidate).filter(test);
  return {
    previewCount: hit.length,
    preview: hit.slice(0, 8).map((t) => ({ description: t.description ?? "—", amount: fromMinor(t.amount, t.currency) })),
  };
}
