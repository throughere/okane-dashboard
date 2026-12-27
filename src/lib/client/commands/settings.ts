import { isCountry } from "#lib/countries.ts";
import { isDisplayCurrency } from "#lib/currency.ts";
import { isDateFormat, isWeekStart } from "#lib/dates.ts";
import type { Ledger } from "#lib/engine/ledger.ts";
import type { Bodies } from "#lib/engine/model.ts";
import { onboardingOf } from "#lib/engine/onboarding.ts";
import { isNumberFormat } from "#lib/numbers.ts";
import { change, currency, fail, ledgerOf, patch, put, text, type Change, type Put, type Source } from "./util.ts";

type Chosen = Partial<Omit<Bodies["settings"], "onboarding">>;

const save = (l: Ledger, chosen: Chosen): Put =>
  l.settings ? patch("settings", l.settings, chosen) : put("settings", { onboarding: onboardingOf(l), ...chosen });

const isChosen = (l: Ledger) => l.settings?.body.currency != null;

const followers = (l: Ledger): Put[] =>
  isChosen(l) ? [] : l.dashboards.filter((d) => d.body.currency === l.currency).map((d) => patch("dashboard", d, { currency: null }));

export const keepCurrency = (l: Ledger): Put[] => (isChosen(l) ? [] : [save(l, { currency: l.currency }), ...followers(l)]);

export const ownCurrency = (l: Ledger, code: number) => (code === l.currency ? null : code);

function rated(code: unknown): number {
  const cur = currency(code);
  return isDisplayCurrency(cur) ? cur : fail("There are no exchange rates for this currency", "currency");
}

export function setSettings(s: Source, input: { [K in keyof Chosen]?: unknown }): Change {
  const l = ledgerOf(s);
  const chosen: Chosen = {};
  const puts: Put[] = [];
  if (input.currency !== undefined) {
    const cur = (chosen.currency = rated(input.currency));
    const unused = l.txs.length ? [] : l.accounts.filter((a) => a.manual && a.body.currency === l.currency);
    puts.push(...followers(l), ...unused.map((a) => patch("account", a, { currency: cur })));
  }
  if (input.secondCurrency !== undefined) chosen.secondCurrency = text(input.secondCurrency) ? rated(input.secondCurrency) : null;
  if (input.country !== undefined) chosen.country = !input.country ? null : isCountry(input.country) ? input.country : fail("Unknown country", "country");
  if (input.dateFormat !== undefined) chosen.dateFormat = isDateFormat(input.dateFormat) ? input.dateFormat : fail("Choose one of the date formats");
  if (input.numberFormat !== undefined) chosen.numberFormat = isNumberFormat(input.numberFormat) ? input.numberFormat : fail("Choose one of the number formats");
  if (input.weekStart !== undefined) chosen.weekStart = isWeekStart(input.weekStart) ? input.weekStart : fail("A week starts on Monday, Sunday or Saturday");
  return change([save(l, chosen), ...puts], [], "Saved");
}
