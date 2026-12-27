import { isEvery, payeeKey, type Regular } from "#lib/engine/regular.ts";
import type { Bodies } from "#lib/engine/model.ts";
import { change, clean, fail, ledgerOf, none, patch, put, uuid, type Change, type Source } from "./util.ts";

type Target = Regular["target"];

function decide(s: Source, { payee: typed, amount, currency }: Target, next: Pick<Bodies["regular"], "every" | "ignored">): Change {
  const payee = clean(typed), key = payeeKey(payee);
  if (!payee) fail("Choose a payee", "payee");
  const [keep, ...rest] = ledgerOf(s).regulars.filter((d) => payeeKey(d.body.payee) === key && d.body.amount === amount && d.body.currency === currency);
  const extra = rest.map((d) => d.id);
  if (!next.every && !next.ignored) return keep ? change([], [keep.id, ...extra]) : none();
  return keep ? change([patch("regular", keep, { ...keep.body, ...next })], extra, undefined, keep.id) : change([put("regular", { payee, amount, currency, ...next })], extra);
}

export function setRegular(s: Source, input: Target & { every: unknown }): Change {
  if (!isEvery(input.every)) fail("Choose how often", "every");
  return decide(s, input, { every: input.every, ignored: false });
}

export const ignoreRegular = (s: Source, target: Target): Change => decide(s, target, { every: null, ignored: true });

export const deleteRegular = (s: Source, { target, found }: Pick<Regular, "target" | "found">): Change =>
  decide(s, target, { every: null, ignored: found });

export function restoreRegular(s: Source, input: { id: unknown }): Change {
  const id = uuid(input.id);
  return change([], ledgerOf(s).regulars.some((d) => d.id === id) ? [id] : []);
}
