import { PROVIDER_LABELS, type rules } from "#lib/engine/pages.ts";
import { swapPoint } from "#lib/numbers.ts";

export type RulesPage = ReturnType<typeof rules>;
export type Rule = RulesPage["rules"][number];
type Condition = Rule["conditions"][number];

function conditionText(data: RulesPage, c: Condition): { what: string; value: string } {
  if (c.field === "direction") return { what: c.op === "not_equals" ? "Not" : "", value: c.value === "in" ? "Money in" : "Money out" };
  const field = data.fields.find((f) => f.id === c.field)?.label.replace(" (MCC)", "") ?? c.field;
  const op = data.ops.find((o) => o.id === c.op)?.label ?? c.op;
  const value = c.field === "provider" ? (PROVIDER_LABELS[c.value] ?? c.value) : c.field === "amount" ? swapPoint(c.value).replace(/^-/, "−") : c.value;
  return { what: `${field} ${op}`, value };
}

export function whenParts(data: RulesPage, r: Rule) {
  const all = r.conditions.map((c) => conditionText(data, c));
  return all.map((c, i) => ({ join: i ? (r.match === "any" ? "or" : "and") : "", what: i && c.what === all[i - 1].what ? "" : c.what, value: c.value }));
}

export const whenText = (data: RulesPage, r: Rule) =>
  whenParts(data, r)
    .map((p) => [p.join, p.what, p.value].filter(Boolean).join(" "))
    .join(" ");

export const thenText = (r: Rule) =>
  [r.set_category, r.set_description && `Payee: ${r.set_description}`, r.set_excluded && "Left out"].filter(Boolean).join(" · ");
