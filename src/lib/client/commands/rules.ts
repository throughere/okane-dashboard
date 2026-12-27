import { currencyAlpha, fromMinor } from "#lib/currency.ts";
import { adds, after, compileConditions, conditionProblem, ruleRunner, type Candidate, type Condition } from "#lib/rules/match.ts";
import { ruleOrder, ruleRow, type Ledger, type Rule, type Tx } from "#lib/engine/ledger.ts";
import type { Bodies } from "#lib/engine/model.ts";
import { change, fail, int, ledgerOf, none, now, patch, put, text, uuid, type Change, type Source } from "./util.ts";
import { formatNumber } from "#lib/numbers.ts";

export type RuleInput = {
  name: unknown;
  priority?: unknown;
  conditions: { field: unknown; op: unknown; value: unknown }[];
  match?: unknown;
  setCategory?: unknown;
  setDescription?: unknown;
  setExcluded?: unknown;
  enabled?: unknown;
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
  if (!conditions.length) fail("Fill in a condition", "value-0");
  for (const c of conditions) {
    const problem = conditionProblem(c);
    if (problem) fail(problem, `value-${raw.findIndex((x) => x.value === c.value)}`);
  }
  return conditions as Condition[];
}

const readMatch = (v: unknown) => (v === "any" ? "any" : "all");

const checked = (v: unknown) => v === true || v === "on" || v === "true";

export function readRule(input: RuleInput) {
  const conditions = readConditions(input.conditions);
  const setCategory = text(input.setCategory) || null;
  const setDescription = text(input.setDescription) || null;
  const setExcluded = checked(input.setExcluded) || null;
  if (!setCategory && !setDescription && !setExcluded) fail("Choose what the rule does", "category");
  return {
    name: text(input.name),
    priority: int(input.priority, "Priority", { fallback: 100, min: 0, max: 100000 }),
    conditions,
    match: readMatch(input.match),
    setCategory,
    setDescription,
    setExcluded,
  };
}

export function matchedWith(l: Ledger, rules: Rule[]) {
  const run = ruleRunner(ruleOrder(rules).map(ruleRow));
  let matched = 0;
  for (const t of l.txs) if (run(candidate(t)).ruleIds.length) matched++;
  return { matched, total: l.txs.length };
}

export function createRule(_: Source, input: RuleInput & { id?: string }): Change {
  const enabled = input.enabled === undefined || checked(input.enabled);
  const r = put("rule", { ...readRule(input), enabled, createdAt: now() } satisfies Bodies["rule"], { id: input.id });
  return change([r], [], "Rule added", r.id);
}

export function updateRule(s: Source, input: RuleInput & { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const body = readRule(input);
  const r = l.rules.find((x) => x.id === id) ?? fail("Rule not found");
  const enabled = input.enabled === undefined ? r.body.enabled : checked(input.enabled);
  return change([patch("rule", r, { ...body, enabled })], [], "Rule saved");
}

export function toggleRule(s: Source, input: { id: unknown; enabled: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  const r = l.rules.find((x) => x.id === id);
  const enabled = checked(input.enabled);
  const puts = r && r.body.enabled !== enabled ? [patch("rule", r, { enabled })] : [];
  return change(puts, [], enabled ? "Rule is on" : "Rule is off");
}

export function deleteRule(s: Source, input: { id: unknown }): Change {
  const l = ledgerOf(s);
  const id = uuid(input.id);
  return change([], l.rules.some((r) => r.id === id) ? [id] : [], "Rule deleted");
}

export function applyRules(s: Source): Change {
  const l = ledgerOf(s);
  const { matched, total } = matchedWith(l, l.rules);
  return none(`Rules match ${formatNumber(matched)} of ${formatNumber(total)} transactions`);
}

type Preview = Pick<RuleInput, "conditions" | "match" | "priority" | "setCategory" | "setDescription" | "setExcluded"> & { id?: string };

export function ruleTransactions(s: Source, input: Preview) {
  const l = ledgerOf(s);
  const test = compileConditions(readConditions(input.conditions), readMatch(input.match));
  const old = l.rules.find((r) => r.id === input.id);
  const priority = Number(text(input.priority) || 100);
  const at = now();
  const rule = { id: "", createdAt: at, ...old, body: { createdAt: at, ...old?.body, priority: Number.isFinite(priority) ? priority : 100 } } as Rule;
  const order = ruleOrder([...l.rules.filter((r) => r !== old), rule]);
  const before = ruleRunner(order.slice(0, order.indexOf(rule)).map(ruleRow));
  const does = { set_category: text(input.setCategory) || null, set_description: text(input.setDescription) || null, set_excluded: checked(input.setExcluded) || null };
  const open = !does.set_category && !does.set_description && !does.set_excluded;
  const rows: { tx: Tx; payee: string | null }[] = [];
  let others = 0;
  for (const tx of l.txs) {
    const bank = candidate(tx), done = before(bank), seen = after(bank, done);
    if (!test(seen)) continue;
    if (open || adds(does, done)) rows.push({ tx, payee: seen.description });
    else others++;
  }
  return { rows: rows.sort((a, b) => b.tx.at - a.tx.at), others };
}

export function previewRule(s: Source, input: Preview) {
  const { rows } = ruleTransactions(s, input);
  return {
    previewCount: rows.length,
    preview: rows.slice(0, 8).map(({ tx, payee }) => {
      const b = tx.doc.body;
      return { day: tx.day, description: payee ?? "—", amount: fromMinor(b.amount, b.currency), currency: currencyAlpha(b.currency) };
    }),
  };
}
