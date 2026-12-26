import { sql } from "drizzle-orm";
import type { Conn } from "#lib/database/db.ts";
import { RATE_CURRENCIES, UAH, currencyAlpha, isKnownCurrency } from "#lib/currency.ts";

const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

export const RATES_SINCE = "2015-01-01";

let inflight: Promise<number> | null = null;
const backfilled = new Set<number>();

export function refreshRates(db: Conn): Promise<number> {
  inflight ??= fetchFixed(db).finally(() => (inflight = null));
  return inflight;
}

type Span = { currency: number; from: string; to: string | null };

const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

async function fetchFixed(db: Conn): Promise<number> {
  const stored = (
    await db.execute(sql`
      select a.currency, r.first::text as first, (r.last + 1)::text as next
      from unnest(${`{${RATE_CURRENCIES.join(",")}}`}::int[]) as a(currency)
      cross join lateral (select min(day) as first, max(day) as last from fx_rate
        where base = ${UAH} and quote = a.currency) r`)
  ).rows as { currency: number; first: string | null; next: string | null }[];
  const spans: Span[] = [];
  for (const { currency, first, next } of stored) {
    if (!first || !next) {
      spans.push({ currency, from: RATES_SINCE, to: null });
      continue;
    }
    if (first > RATES_SINCE && !backfilled.has(currency)) {
      backfilled.add(currency);
      spans.push({ currency, from: RATES_SINCE, to: dayBefore(first) });
    }
    spans.push({ currency, from: next, to: null });
  }
  return fetchNbu(db, spans);
}

async function fetchNbu(db: Conn, spans: Span[]): Promise<number> {
  let added = 0;
  for (const { currency, from, to } of spans) {
    const start = new Date(`${from}T00:00:00Z`);
    const end = to ? new Date(`${to}T00:00:00Z`) : new Date();
    if (start > end || !isKnownCurrency(currency)) continue;
    const code = currencyAlpha(currency).toLowerCase();
    const url = `https://bank.gov.ua/NBU_Exchange/exchange_site?start=${ymd(start)}&end=${ymd(end)}&valcode=${code}&sort=exchangedate&order=asc&json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`NBU rates for ${currencyAlpha(currency)}: HTTP ${res.status}`);
    const days = (await res.json()) as { exchangedate: string; r030: number; rate_per_unit: number }[];
    const rows = days
      .filter((d) => d.r030 === currency)
      .map((d) => {
        const [dd, mm, yyyy] = d.exchangedate.split(".");
        return sql`(${`${yyyy}-${mm}-${dd}`}::date, ${UAH}, ${currency}, ${d.rate_per_unit})`;
      });
    if (!rows.length) continue;
    const r = await db.execute(sql`
      insert into fx_rate (day, base, quote, rate) values ${sql.join(rows, sql`, `)}
      on conflict do nothing`);
    added += r.rowCount ?? 0;
  }
  return added;
}
