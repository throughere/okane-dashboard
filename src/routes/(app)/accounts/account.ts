import { RANGE_PRESETS } from "#lib/catalog.ts";
import { currencyAlpha, formatMoney } from "#lib/currency.ts";
import { hashHref } from "#lib/client/hash-params.svelte.ts";
import type { pages } from "#lib/engine/index.ts";
import { isMirror, type MirrorId } from "#lib/engine/mirrors.ts";

type Page = ReturnType<typeof pages.accounts>;
export type Account = Page["accounts"][number];
export type Period = Page["period"];
export type Shown = Account["shown"];
export type View = "balance" | "income" | "expense" | "transactions";
type Details = ReturnType<typeof pages.accountDetails>;
export type Entry = Details["latest"][number];
export type Side = Details["income"];

const TYPES: Record<string, string> = {
  CACC: "Current", SVGS: "Savings", CASH: "Cash", ODFT: "Overdraft", LOAN: "Loan", OTHR: "Other",
};

const shortId = (s: string) => (s.length > 18 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);

const MIRRORS: Record<MirrorId, string> = {
  jars: "Jars", deposits: "Deposits", bonds: "Bonds", "bonds-usd": "Bonds", "revolut-invest": "Investments",
};

export const isMirrored = (a: Account) => isMirror(a.externalId);

export const kindOf = (a: Account) => (isMirror(a.externalId) ? MIRRORS[a.externalId] : a.type === "CARD" ? null : (TYPES[a.type] ?? a.type));

export const placeOf = (a: Account) => [...new Set([a.connectionLabel, kindOf(a)])].filter(Boolean).join(" · ");

export const nameOf = (a: Account) => a.title ?? shortId(a.externalId);

export const detailOf = (a: Account) => [...new Set([nameOf(a), kindOf(a), currencyAlpha(a.currency)])].slice(1).filter(Boolean).join(" · ");

export const ownAmount = (a: Account, at: "opening" | "net" = "net", whole = false) =>
  a.shown.own[at] && a.shown.currency !== a.currency ? formatMoney(a.shown.own[at], a.currency, whole) : null;

type Span = { key?: string; from: string | null; to: string | null };

function periodParams({ key = "", from, to }: Span) {
  if (key.startsWith("m:") || RANGE_PRESETS.some((r) => r.value === key)) return { p: key === "all" ? null : key };
  const month = from?.endsWith("-01") && to?.slice(0, 7) === from.slice(0, 7) ? from.slice(0, 7) : null;
  if (month && to === new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10)) return { p: `m:${month}` };
  return { from, to };
}

export function transactionsHref(accountId: string | null, span: Span, view: View = "balance", category: string | null = null) {
  const dir = { balance: null, transactions: null, income: "in", expense: "out" }[view];
  return hashHref("/transactions", { account: accountId, category, dir, ...periodParams(span) });
}
