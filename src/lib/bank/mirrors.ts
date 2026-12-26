import { count } from "#lib/count.ts";
import type { Bodies, Rate, Store } from "#lib/engine/model.ts";
import type { Tx } from "#lib/engine/ledger.ts";
import { currencyAlpha, formatMoney, UAH, USD } from "#lib/currency.ts";
import { minorShift } from "#lib/engine/fx.ts";
import { DEFAULT_DATE_FORMAT, formatDate, isDateFormat, type DateFormat } from "#lib/dates.ts";
import { localDay } from "#lib/time.ts";
import { CASH } from "./banks.ts";
import { Draft, iso, sameInstant, type Plan } from "./plan.ts";
import type { MirrorId } from "#lib/engine/mirrors.ts";
import { MANUAL_PROVIDER } from "#lib/engine/transactions.ts";
import { ensureAccount, type Account, type Transaction } from "./accounts.ts";
import { countRows, ledgerRows, type PreviewCounts, type PreviewRow, type PreviewSource } from "./preview.ts";

export const OWN_IN = "Transfer from own account";
export const OWN_OUT = "Transfer to own account";

const JAR_WITHDRAWAL = /^(?:Часткове зняття банки|Виплата банки|Partial cash out Banka|Cash out Banka) «(.+)»$/s;
const JAR_TOP_UPS = [
  /^(?:Поповнення|Округлення балансу|Top up|Round up balance) «(.+)»$/s,
  /^Top up Banka number (.+)$/s,
  /^Top-up of «(.+)» from .+$/s,
];
const DEPOSIT = /^(Відкриття|Поповнення|Виплата|Дострокове закриття|Закриття) депозиту|^(Opening|Closing|Early closing|Top up)( of)?( a| the)? deposit\b|^Deposit (payout|top up|closing)\b/is;
const BOND = /облігац|\bbonds?\b/i;
const BOND_INTEREST = /процент|відсоток|interest|coupon/i;
const INVESTMENT = /^Revolut Ltd$|Revolut Digital Assets/i;

type Source = { id: string; date: string; amount: bigint; description: string | null };

type Pool = { externalId: MirrorId; title: string; currency: number; prefix: string };

export type MirrorResult = { title: string; currency: number; rows: number; held: bigint };

export type MirrorName = "jars" | "deposits" | "bonds" | "revolut";

export const describeMirror = (r: MirrorResult) =>
  `${r.title}: ${count(r.rows, "transaction")}, ${formatMoney(Number(r.held), r.currency)}`;

export const JARS: Pool = { externalId: "jars", title: "Jars", currency: UAH, prefix: "jar:" };
export const DEPOSITS: Pool = { externalId: "deposits", title: "Deposits", currency: UAH, prefix: "deposit:" };
export const BONDS: Pool[] = [
  { externalId: "bonds", title: "Bonds", currency: UAH, prefix: "bond:" },
  { externalId: "bonds-usd", title: "Dollar bonds", currency: USD, prefix: "bond:" },
];
export const REVOLUT_INVEST: Pool = {
  externalId: "revolut-invest",
  title: "Investments",
  currency: USD,
  prefix: "revolut-invest:",
};

const POOLS = [JARS, DEPOSITS, ...BONDS, REVOLUT_INVEST];

export type MirrorPreview = {
  id: string;
  mirror: MirrorId;
  title: string;
  currency: number;
  isNew: boolean;
  rows: PreviewRow[];
  counts: PreviewCounts;
  before: number;
  after: number;
};

export type MirrorPlan = { plan: Plan; accounts: MirrorPreview[] };

function sources(draft: Draft, provider: string, keep: (t: Transaction) => boolean): Transaction[] {
  const providers = new Map(draft.list("connection").map((c) => [c.id, c.body.provider]));
  const accounts = new Set(
    draft.list("account").filter((a) => a.parentId && providers.get(a.parentId) === provider).map((a) => a.id),
  );
  return draft
    .list("transaction")
    .filter((t) => t.parentId && accounts.has(t.parentId))
    .filter((t) => t.body.status === "booked" || t.body.status === "pending")
    .filter(keep)
    .map((t) => ({ t, at: Date.parse(t.body.date) }))
    .sort((a, b) => a.at - b.at || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0))
    .map((x) => x.t);
}

const source = (t: Transaction): Source => ({
  id: t.id,
  date: t.body.date,
  amount: BigInt(t.body.amount),
  description: t.body.description,
});

export function ensureCashConnection(draft: Draft) {
  const existing = draft.list("connection").find((c) => c.body.provider === MANUAL_PROVIDER);
  if (existing) return existing;
  const id = draft.put("connection", {
    parentId: null,
    ext: null,
    body: { provider: MANUAL_PROVIDER, label: CASH, lastSyncedAt: null },
  });
  ensureAccount(draft, id, {
    externalId: `cash-${crypto.randomUUID().slice(0, 8)}`,
    type: "CASH",
    title: CASH,
    currency: UAH,
  });
  return draft.get("connection", id)!;
}

export function mirrorAccount(draft: Draft, pool: Pool): Account | undefined {
  const all = draft.list("account").filter((a) => a.body.externalId === pool.externalId);
  const manual = new Set(draft.list("connection").filter((c) => c.body.provider === MANUAL_PROVIDER).map((c) => c.id));
  return all.find((a) => a.parentId && manual.has(a.parentId)) ?? all[0];
}

const sameEdit = (a: Bodies["transaction"]["edit"], category: string) =>
  a != null && Object.keys(a).length === 1 && a.category === category;

const createMirror = (draft: Draft, { externalId, title, currency }: Pool): Account =>
  ensureAccount(draft, ensureCashConnection(draft).id, { externalId, type: "CASH", title, currency });

function rebuild(draft: Draft, pool: Pool, moves: Source[]): MirrorResult {
  let held = 0n;
  const rows: Bodies["transaction"][] = [];
  for (const m of moves) {
    const move = m.amount < 0n ? -m.amount : -(m.amount < held ? m.amount : held);
    held += move;
    if (move === 0n) continue;
    const category = move > 0n ? OWN_IN : OWN_OUT;
    rows.push({
      externalId: pool.prefix + m.id,
      date: iso(new Date(m.date)),
      amount: Number(move),
      currency: pool.currency,
      originalAmount: null,
      originalCurrency: null,
      description: m.description,
      mcc: null,
      category,
      status: "booked",
      commission: null,
      edit: { category },
    });
  }

  const account = mirrorAccount(draft, pool) ?? (rows.length ? createMirror(draft, pool) : null);
  if (!account) return { title: pool.title, currency: pool.currency, rows: 0, held };

  const stale = new Map(
    draft
      .children("transaction", account.id)
      .filter((t) => t.body.externalId.startsWith(pool.prefix))
      .map((t) => [t.body.externalId, t]),
  );
  for (const body of rows) {
    const old = stale.get(body.externalId);
    stale.delete(body.externalId);
    if (old && sameMirrorRow(old.body, body)) continue;
    draft.put("transaction", { id: old?.id, parentId: account.id, ext: body.externalId, body: { ...old?.body, ...body } });
  }
  for (const t of stale.values()) draft.remove(t.id);
  return { title: account.body.title ?? pool.title, currency: pool.currency, rows: rows.length, held };
}

function sameMirrorRow(a: Bodies["transaction"], b: Bodies["transaction"]) {
  return (
    sameInstant(a.date, b.date) &&
    a.amount === b.amount &&
    a.currency === b.currency &&
    (a.originalAmount ?? null) === null &&
    (a.originalCurrency ?? null) === null &&
    (a.description ?? null) === b.description &&
    (a.mcc ?? null) === null &&
    a.category === b.category &&
    a.status === b.status &&
    (a.commission ?? null) === null &&
    sameEdit(a.edit, b.category!)
  );
}

const withdrawnJar = (description: string | null) => JAR_WITHDRAWAL.exec(description ?? "")?.[1];

const jarOf = (description: string | null) =>
  withdrawnJar(description) ?? JAR_TOP_UPS.map((re) => re.exec(description ?? "")?.[1]).find((jar) => jar != null);

export function mirrorJars(draft: Draft): MirrorResult {
  const src = sources(draft, "monobank", (t) => t.body.currency === UAH && jarOf(t.body.description) != null);
  const own = new Set(src.map((t) => withdrawnJar(t.body.description)));
  return rebuild(draft, JARS, src.filter((t) => own.has(jarOf(t.body.description))).map(source));
}

export function mirrorDeposits(draft: Draft): MirrorResult {
  const src = sources(draft, "monobank", (t) => t.body.currency === UAH && DEPOSIT.test(t.body.description ?? ""));
  return rebuild(draft, DEPOSITS, src.map(source));
}

export function mirrorBonds(draft: Draft): MirrorResult[] {
  return BONDS.map((pool) => {
    const src = sources(draft, "monobank", (t) => {
      const d = t.body.description;
      return t.body.currency === pool.currency && d != null && BOND.test(d) && !BOND_INTEREST.test(d);
    });
    return rebuild(draft, pool, src.map(source));
  });
}

type Num = { n: bigint; scale: number };

const TEN = (n: number) => 10n ** BigInt(n);

function exactOf(rate: number): Num {
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(rate));
  if (!m) throw new Error(`bad rate ${rate}`);
  const n = BigInt(m[1] + (m[2] ?? ""));
  const scale = (m[2]?.length ?? 0) - Number(m[3] ?? 0);
  if (scale <= 10) return { n: n * TEN(10 - scale), scale: 10 };
  return { n: halfAway(n, TEN(scale - 10)), scale: 10 };
}

function halfAway(n: bigint, d: bigint): bigint {
  const neg = (n < 0n) !== (d < 0n);
  const a = n < 0n ? -n : n;
  const b = d < 0n ? -d : d;
  const q = (a * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

function head(x: Num): [number, bigint] {
  const n = x.n < 0n ? -x.n : x.n;
  if (n === 0n) return [0, 0n];
  const p = n.toString().length - x.scale - 1;
  const w = Math.floor(p / 4);
  const shift = x.scale + 4 * w;
  return [w, shift >= 0 ? n / TEN(shift) : n * TEN(-shift)];
}

function divScale(a: Num, b: Num) {
  const [w1, f1] = head(a);
  const [w2, f2] = head(b);
  let q = w1 - w2;
  if (f1 <= f2) q--;
  return Math.min(1000, Math.max(16 - q * 4, a.scale, b.scale, 0));
}

export function numericDivide(a: Num, b: Num): number {
  const scale = divScale(a, b);
  const q = halfAway(a.n * TEN(b.scale + scale), b.n * TEN(a.scale));
  const abs = (q < 0n ? -q : q).toString().padStart(scale + 1, "0");
  const text = scale ? `${abs.slice(0, -scale)}.${abs.slice(-scale)}` : abs;
  return Number((q < 0n ? "-" : "") + text);
}

export function usdRate(rates: Rate[], format: DateFormat = DEFAULT_DATE_FORMAT) {
  const series = new Map<number, Rate[]>();
  for (const r of rates) {
    let s = series.get(r.quote);
    if (!s) series.set(r.quote, (s = []));
    s.push(r);
  }
  for (const s of series.values()) s.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const on = (quote: number, day: string): Num | null => {
    const s = series.get(quote);
    if (!s) return null;
    let lo = 0;
    let hi = s.length - 1;
    let hit = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid].day <= day) {
        hit = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return hit < 0 ? null : exactOf(s[hit].rate);
  };
  return (currency: number, date: string): number => {
    if (currency === USD) return 1;
    const day = localDay(date);
    const uah = on(USD, day);
    const own = currency === UAH ? { n: 1n, scale: 0 } : on(currency, day);
    if (!own || !uah) throw new Error(`No exchange rate for ${currencyAlpha(currency)} on ${formatDate(day, format)}`);
    return numericDivide(own, uah);
  };
}

export function mirrorRevolutHoldings(draft: Draft, rates: Rate[] = draft.store.rates): MirrorResult {
  const src = sources(draft, "revolut", (t) =>
    (t.body.category ?? "Exchange") === "Exchange" && INVESTMENT.test(t.body.description ?? ""));
  const format = draft.list("settings")[0]?.body.dateFormat;
  const rate = usdRate(rates, isDateFormat(format) ? format : undefined);
  const moves: Source[] = [];
  for (const t of src) {
    const gross = BigInt(t.body.amount) + BigInt(t.body.commission ?? 0);
    moves.push({ ...source(t), amount: BigInt(Math.round(Number(gross) * rate(t.body.currency, t.body.date) * 10 ** minorShift(t.body.currency, USD))) });
  }
  return rebuild(draft, REVOLUT_INVEST, moves);
}

export function planMirrors(
  store: Store | Draft,
  which: MirrorName[] = ["jars", "deposits", "bonds", "revolut"],
  rates?: Rate[],
): { plan: Plan; results: MirrorResult[] } {
  const draft = store instanceof Draft ? store : new Draft(store);
  const results: MirrorResult[] = [];
  for (const name of which) {
    if (name === "jars") results.push(mirrorJars(draft));
    if (name === "deposits") results.push(mirrorDeposits(draft));
    if (name === "bonds") results.push(...mirrorBonds(draft));
    if (name === "revolut") results.push(mirrorRevolutHoldings(draft, rates));
  }
  return { plan: draft.flush(), results };
}

function previewMirror(store: Store, draft: Draft, pool: Pool, account: Account): MirrorPreview {
  const read = (rows: Transaction[]) => new Map(ledgerRows(store, draft.list("connection"), account, rows).map((tx) => [tx.id, tx]));
  const sumOf = (txs: Iterable<Tx>) => [...txs].reduce((sum, t) => sum + (t.moved ? t.amount : 0), 0);

  function sourceOf(t: Transaction): PreviewSource | null {
    if (!t.body.externalId.startsWith(pool.prefix)) return null;
    const card = draft.get("account", draft.get("transaction", t.body.externalId.slice(pool.prefix.length))?.parentId ?? "");
    const bank = draft.get("connection", card?.parentId ?? "");
    return card && bank ? { provider: bank.body.provider, label: card.body.title ?? card.body.externalId } : null;
  }

  const stored = new Map((store.docs.transaction ?? []).filter((t) => t.parentId === account.id).map((t) => [t.id, t]));
  const kept = draft.children("transaction", account.id);
  const [old, next] = [read([...stored.values()]), read(kept)];
  const rows: PreviewRow[] = kept.map((t) => {
    const from = sourceOf(t);
    const tx = next.get(t.id)!;
    if (!stored.has(t.id)) return { status: "new", tx, from };
    return stored.get(t.id) === t ? { status: "existing", tx, from } : { status: "edited", tx, from, was: old.get(t.id) };
  });
  for (const [id, t] of stored) if (!next.has(id)) rows.push({ status: "missing", tx: old.get(id)!, from: sourceOf(t) });
  rows.sort((a, b) => b.tx.at - a.tx.at);

  return {
    id: account.id,
    mirror: pool.externalId,
    title: account.body.title ?? pool.title,
    currency: account.body.currency,
    isNew: !store.docs.account?.some((a) => a.id === account.id),
    rows,
    counts: countRows(rows),
    before: sumOf(old.values()),
    after: sumOf(next.values()),
  };
}

export function previewMirrors(store: Store, rates?: Rate[]): MirrorPlan {
  const draft = new Draft(store);
  const { plan } = planMirrors(draft, undefined, rates);
  const accounts = POOLS.flatMap((pool) => {
    const account = mirrorAccount(draft, pool);
    return account ? [previewMirror(store, draft, pool, account)] : [];
  });
  return { plan, accounts };
}

export function pendingMirrorChanges(store: Store): number | null {
  try {
    const { puts, deletes } = planMirrors(store).plan;
    return puts.filter((p) => p.kind === "transaction").length + deletes.length;
  } catch {
    return null;
  }
}

export function approveMirrors({ plan, accounts }: MirrorPlan, approved: MirrorPreview[]): Plan {
  const left = new Set(accounts.filter((a) => !approved.includes(a)).flatMap((a) => [a.id, ...a.rows.map((r) => r.tx.id)]));
  return { puts: plan.puts.filter((p) => !left.has(p.id)), deletes: plan.deletes.filter((id) => !left.has(id)) };
}
