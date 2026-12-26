import { date, integer, numeric, pgTable, unique } from "drizzle-orm/pg-core";

export const fxRate = pgTable(
  "fx_rate",
  {
    day: date().notNull(),
    base: integer().notNull(),
    quote: integer().notNull(),
    rate: numeric({ precision: 20, scale: 10 }).notNull(),
  },
  (t) => [unique("fx_rate_uq").on(t.base, t.quote, t.day)],
);
