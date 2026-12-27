<script lang="ts">
  import { count } from "#lib/count.ts";
  import type { Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { showDay } from "#lib/client/dates.svelte.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import ChevronIcon from "@lucide/svelte/icons/chevron-down";
  import CategoryBadge from "#lib/components/app/category-badge.svelte";
  import CurrencyPicker from "#lib/components/app/currency-picker.svelte";
  import Money from "#lib/components/app/money.svelte";
  import PeriodPicker, { type Pick } from "#lib/components/app/period-picker.svelte";
  import Popup from "#lib/components/app/popup.svelte";
  import Segmented from "#lib/components/app/segmented.svelte";
  import BarChart from "#lib/components/charts/bar-chart.svelte";
  import LineChart from "#lib/components/charts/line-chart.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { formatMoney } from "#lib/currency.ts";
  import { NO_CATEGORY, pages } from "#lib/engine/index.ts";
  import { transactionsHref, type Entry, type Period, type Shown, type Side, type View } from "./account.ts";

  let {
    title,
    about,
    accountId,
    shown,
    own = null,
    period,
    allTime,
    show,
    currencies,
    view = $bindable(),
    logo,
    edit,
    onperiod,
    oncurrency,
    onclose,
  }: {
    title: string;
    about: string;
    accountId: string | null;
    shown: Shown;
    own?: { opening: string | null; net: string | null } | null;
    period: Period;
    allTime: boolean;
    show: number;
    currencies: number[];
    view: View;
    logo?: Snippet;
    edit?: Snippet;
    onperiod: (p: Pick) => void;
    oncurrency: (code: string) => void;
    onclose: () => void;
  } = $props();

  const VIEWS: { value: View; label: string }[] = [
    { value: "balance", label: "Balance" },
    { value: "income", label: "Money in" },
    { value: "expense", label: "Money out" },
    { value: "transactions", label: "Transactions" },
  ];
  const EMPTY: Record<View, string> = {
    balance: "The balance was zero the whole time",
    income: "No money came in",
    expense: "No money went out",
    transactions: "No transactions",
  };
  const touch = new MediaQuery("(pointer: coarse)");
  const small = new IsMobile(640);
  const height = $derived(small.current ? 220 : 340);

  let open = $state(true);
  let content = $state<HTMLElement | null>(null);

  const details = $derived(pages.accountDetails(db.ledger, accountId, shown.currency, period));
  const side = $derived(view === "income" || view === "expense" ? view : null);
  const moves = $derived(side ? details[side].transactions : shown.transactions);
  const latest = $derived(side ? details[side].latest : details.latest);
  const money = (v: number) => formatMoney(v, shown.currency);

  const rows = $derived.by(() => {
    const all = period.steps.map((s, i) => ({ ...s, ...shown.steps[i], value: Math.abs(shown.steps[i][view]) }));
    if (view === "balance") all.forEach((r) => (r.value = r.balance));
    const used = allTime ? all.findIndex((r) => r.transactions || r.balance) : 0;
    return all.slice(Math.max(0, used));
  });
  const byKey = $derived(new Map(rows.map((r) => [r.key, r])));
  const hrefFor = $derived(
    touch.current
      ? undefined
      : (key: string) => {
          const r = byKey.get(key);
          return r && (side ? r[side] : r.transactions) ? transactionsHref(accountId, r, view) : undefined;
        },
  );
  const notes = (key: string) => {
    const r = byKey.get(key);
    if (!r) return [];
    return [
      { label: "Balance", value: money(r.balance), strong: view === "balance" },
      { label: "Money in", value: money(r.income), ink: r.income ? "var(--viz-income)" : undefined, strong: view === "income" },
      { label: "Money out", value: money(r.expense), ink: r.expense ? "var(--viz-expense)" : undefined, strong: view === "expense" },
      { label: "Transactions", value: r.transactions.toLocaleString("en-GB"), strong: view === "transactions" },
    ];
  };

  let unfolded = $state<Partial<Record<"income" | "expense", boolean>>>({});
  const slices = (from: Side, most: number) => {
    const total = from.categories.reduce((sum, c) => sum + c.value, 0) || 1;
    const top = from.categories.length > most ? from.categories.slice(0, most - 1) : from.categories;
    const rest = from.categories.slice(top.length);
    return [
      ...top.map((c) => ({ ...c, label: c.name ?? "Uncategorised", share: c.value / total, category: c.name ?? NO_CATEGORY as string | null })),
      ...(rest.length
        ? [{
            icon: null, color: null, name: null, label: `${rest.length} more`, category: null,
            value: rest.reduce((sum, c) => sum + c.value, 0),
            transactions: rest.reduce((sum, c) => sum + c.transactions, 0),
            share: rest.reduce((sum, c) => sum + c.value, 0) / total,
          }]
        : []),
    ];
  };
  const breakdown = $derived(
    (side ? [side] : (["income", "expense"] as const))
      .map((s) => ({ side: s, title: `${s === "income" ? "Money in" : "Money out"} by category`, list: slices(details[s], unfolded[s] ? Infinity : side ? 10 : s === "income" ? 4 : 6) }))
      .filter((b) => b.list.length),
  );
  const percent = (share: number) => (share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`);

  const FACT = "flex items-baseline justify-between gap-3 px-5 py-1 leading-5";
  const LIST = "grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3";
  const ROW = "col-span-full grid w-full grid-cols-subgrid items-center px-5 py-2 text-left";
  const LINK = "hover:bg-muted/50 focus-visible:ring-ring cursor-pointer outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset";
</script>

{#snippet amount(label: string, value: number, tone: "plain" | "auto", under: string | null = null, strong = false)}
  <div class={FACT}>
    <dt class={strong ? "font-medium" : "text-muted-foreground"}>{label}</dt>
    <dd class="text-right whitespace-nowrap">
      <Money {value} currency={shown.currency} {tone} class={strong ? "font-semibold" : ""} />
      {#if under}<span class="num text-muted-foreground block text-xs">{under}</span>{/if}
    </dd>
  </div>
{/snippet}

{#snippet plain(label: string, value: string)}
  <div class={FACT}>
    <dt class="text-muted-foreground">{label}</dt>
    <dd class="num whitespace-nowrap">{value}</dd>
  </div>
{/snippet}

{#snippet dated(label: string, point: { value: number; day: string })}
  <div class={FACT}>
    <dt class="text-muted-foreground grid">{label}<span class="num text-xs">{showDay(point.day)}</span></dt>
    <dd class="whitespace-nowrap"><Money value={point.value} currency={shown.currency} tone="plain" /></dd>
  </div>
{/snippet}

{#snippet biggest(label: string, e: Entry)}
  <div class={FACT}>
    <dt class="text-muted-foreground grid min-w-0">
      {label}
      <span class="num truncate text-xs">{showDay(e.day)} · {e.payee ?? "No payee"}</span>
    </dt>
    <dd class="whitespace-nowrap"><Money value={e.value} currency={e.currency} /></dd>
  </div>
{/snippet}

{#snippet all()}
  <Button href={transactionsHref(accountId, period, view)}>Show {count(moves, "transaction")}</Button>
{/snippet}

{#snippet pickers()}
  <div class="flex min-w-0 items-center gap-2">
    <PeriodPicker phoneButton value={period.key} from={period.from ?? ""} to={period.to ?? ""} label={period.label} onpick={onperiod} />
    <CurrencyPicker value={String(show)} pinned={currencies} class="w-20 shrink-0" onchange={oncurrency} />
  </div>
{/snippet}

{#snippet heading()}
  <div class="flex items-center gap-6">
    <div class="grid min-w-0 flex-1 gap-0.5">
      <Dialog.Title class="truncate leading-snug">{title}</Dialog.Title>
      <Dialog.Description class="truncate text-xs">{about}</Dialog.Description>
    </div>
    {#if !small.current}{@render pickers()}{/if}
  </div>
{/snippet}

<Popup bind:open bind:ref={content} {title} lead={logo} {heading} size="xl" flush start={edit} footer={moves ? all : undefined} onclosed={onclose}
  class="max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:rounded-none sm:max-w-[min(64rem,calc(100%-var(--sides)))] {shown.transactions ? (details.latest.length < 10 ? 'sm:h-[58rem]' : 'sm:h-[80rem]') : ''}"
  bodyClass="@container"
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    content?.focus();
  }}>
  <div class="grid grid-cols-[minmax(0,1fr)] @3xl:min-h-full @3xl:grid-cols-[minmax(0,1fr)_24rem]">
    <section class="grid grid-cols-[minmax(0,1fr)] content-start gap-4 p-5">
      {#if small.current}{@render pickers()}{/if}
      <Segmented label="Show" size="fit" items={VIEWS} bind:value={view} />
      <div class="grid gap-1">
        <span class="text-muted-foreground text-xs">
          {view === "balance" ? (period.until ? `Balance on ${showDay(period.until)}` : "Balance now") : VIEWS.find((v) => v.value === view)?.label}
        </span>
        <span class="flex flex-wrap items-baseline gap-x-3">
          {#if view === "transactions"}
            <span class="num text-2xl font-semibold tracking-[-0.02em]">{shown.transactions.toLocaleString("en-GB")}</span>
          {:else}
            <Money value={view === "balance" ? shown.net : shown[view]} currency={shown.currency} tone={view === "balance" ? "plain" : "auto"} size="lg" />
          {/if}
          {#if view === "balance" && own?.net}<span class="num text-muted-foreground text-sm">{own.net}</span>{/if}
          {#if side && moves}<span class="num text-muted-foreground text-sm">{count(moves, "transaction")}</span>{/if}
          {#if view === "transactions" && moves}
            <span class="num text-muted-foreground text-sm">{details.income.transactions.toLocaleString("en-GB")} in · {details.expense.transactions.toLocaleString("en-GB")} out</span>
          {/if}
        </span>
      </div>
      {#if !rows.some((r) => r.value)}
        <p class="text-muted-foreground grid place-items-center text-sm" style="height: {height}px">{EMPTY[view]}</p>
      {:else if view === "balance"}
        <LineChart {rows} currency={shown.currency} {height} endLabel={false} {hrefFor} {notes} />
      {:else}
        <BarChart {rows} currency={shown.currency} {height} mode="net" isCount={view === "transactions"} {hrefFor} {notes}
          hue={side ? `var(--viz-${side})` : "var(--series-1)"} partialLast={rows.at(-1)?.to === db.ledger.today} />
      {/if}
    </section>

    <div class="divide-y border-t text-[0.9375rem] @3xl:border-t-0 @3xl:border-l">
      <dl class="py-1.5">
        {#if !allTime}{@render amount("Opening balance", shown.opening, "plain", own?.opening)}{/if}
        {@render amount("Money in", shown.income, "auto")}
        {@render amount("Money out", shown.expense, "auto")}
        {@render amount(allTime ? "Balance" : "Closing balance", shown.net, "plain", own?.net, true)}
      </dl>
      <dl class="py-1.5">
        {@render plain("Transactions", shown.transactions.toLocaleString("en-GB"))}
        {#if details.first && details.last}
          {@render plain("First used", showDay(details.first))}
          {@render plain("Last used", showDay(details.last))}
        {:else}
          {@render plain("Last used", shown.lastAt ? showDay(shown.lastAt) : "—")}
        {/if}
      </dl>
      {#if details.highest && details.lowest && details.highest.value !== details.lowest.value}
        <dl class="py-1.5">
          {@render dated("Highest balance", details.highest)}
          {@render dated("Lowest balance", details.lowest)}
        </dl>
      {/if}
      {#if details.income.biggest || details.expense.biggest}
        <dl class="py-1.5">
          {#if details.income.biggest}{@render biggest("Biggest money in", details.income.biggest)}{/if}
          {#if details.expense.biggest}{@render biggest("Biggest money out", details.expense.biggest)}{/if}
        </dl>
      {/if}
      {#if details.pace && (shown.income || shown.expense)}
        <dl class="py-1.5">
          {@render amount(`Money in per ${details.pace.every}`, Math.round(shown.income / details.pace.count), "auto")}
          {@render amount(`Money out per ${details.pace.every}`, Math.round(shown.expense / details.pace.count), "auto")}
        </dl>
      {/if}
    </div>

    {#if latest.length}
      <section class="border-t pb-3">
        {#each breakdown as b (b.side)}
          <h3 class="th px-5 pt-4 pb-1 font-medium">{b.title}</h3>
          <ul class={LIST}>
            {#each b.list as c (c.category)}
              <li class="contents">
                <svelte:element this={c.category ? "a" : "button"} class="{ROW} {LINK}" {...(c.category
                  ? { href: transactionsHref(accountId, period, b.side, c.category) }
                  : { type: "button", onclick: () => (unfolded[b.side] = true) })}>
                  {#if c.category}
                    <CategoryBadge name={c.name} icon={c.icon} color={c.color} bare />
                  {:else}
                    <span class="text-muted-foreground bg-muted grid size-6 place-items-center rounded-md"><ChevronIcon class="size-4" /></span>
                  {/if}
                  <span class="grid min-w-0 gap-1.5">
                    <span class="flex min-w-0 items-baseline gap-2">
                      <span class="truncate text-[0.9375rem] leading-5">{c.label}</span>
                      <span class="num text-muted-foreground shrink-0 text-xs">{c.transactions.toLocaleString("en-GB")}</span>
                    </span>
                    <span class="bg-muted block h-1.5 rounded-full">
                      <span class="block h-full min-w-[3px] rounded-full" style="width: {c.share * 100}%; background: {c.category ? `var(--viz-${b.side})` : 'var(--viz-neutral)'}"></span>
                    </span>
                  </span>
                  <span class="grid text-right whitespace-nowrap">
                    <Money value={c.value} currency={shown.currency} class="leading-5" />
                    <span class="num text-muted-foreground text-xs">{percent(c.share)}</span>
                  </span>
                </svelte:element>
              </li>
            {/each}
          </ul>
        {/each}
      </section>

      <section class="border-t pb-3 @3xl:border-l">
        <h3 class="th px-5 pt-4 pb-1 font-medium">Latest {side === "income" ? "money in" : side === "expense" ? "money out" : "transactions"}</h3>
        <ul class={LIST}>
          {#each latest as e (e.id)}
            <li class="contents">
              <a href={transactionsHref(accountId, { from: e.day, to: e.day }, view)} class="{ROW} {LINK}">
                <CategoryBadge name={e.category} icon={e.icon} color={e.color} bare />
                <span class="grid min-w-0">
                  <span class="truncate text-[0.9375rem] leading-5 {e.payee ? '' : 'text-muted-foreground'}">{e.payee ?? "No payee"}</span>
                  <span class="num text-muted-foreground truncate text-xs">{showDay(e.day)} · {accountId ? (e.category ?? "Uncategorised") : e.account}</span>
                </span>
                <span class="grid text-right whitespace-nowrap">
                  <Money value={e.own?.value ?? e.value} currency={e.own?.currency ?? e.currency} class="leading-5 {e.moved ? '' : 'opacity-50'}" />
                  {#if !e.moved}<span class="text-muted-foreground text-xs">Info only</span>
                  {:else if e.own}<span class="num text-muted-foreground text-xs">{formatMoney(e.value, e.currency)}</span>{/if}
                </span>
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  </div>
</Popup>
