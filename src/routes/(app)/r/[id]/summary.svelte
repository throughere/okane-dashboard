<script lang="ts">
  import Money from "#lib/components/app/money.svelte";
  import { change, pickMetric } from "#lib/stat.ts";
  import type { ReportConfig, WidgetData } from "#lib/engine/widgets.ts";

  let {
    data,
    config: c,
    metricLabel,
    rangeLabel,
    groupLabel,
  }: {
    data: WidgetData;
    config: ReportConfig;
    metricLabel: string;
    rangeLabel: string;
    groupLabel: string;
  } = $props();

  const isCount = $derived(c.metric === "count");
  const hero = $derived(data.totals ? pickMetric(data.totals, c.metric) : 0);
  const delta = $derived(change(data, c.metric));
  const overTime = $derived(["month", "day", "year", "weekday"].includes(c.group));
  const top = $derived(
    data.rows.filter((r) => r.key !== "__other").toSorted((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 3),
  );
</script>

<aside class="bg-card hidden min-h-0 overflow-y-auto border-l 2xl:block">
  <section class="@container grid gap-1 border-b px-5 py-5">
    <h2 class="eyebrow">{metricLabel} · {rangeLabel}</h2>
    {#if isCount}
      <span class="num text-[clamp(1.5rem,12cqi,2.25rem)] leading-tight font-semibold tracking-[-0.025em]">{hero.toLocaleString("en-GB")}</span>
    {:else}
      <span class="text-[clamp(1.5rem,12cqi,2.25rem)] leading-tight"><Money value={hero} currency={data.currency} tone={c.metric === "balance" ? "plain" : "auto"} size="lg" class="!text-[length:inherit]" /></span>
    {/if}
    {#if delta !== null}
      {@const good = c.metric === "out" ? delta < 0 : delta > 0}
      <span class="text-xs {isCount ? 'text-muted-foreground' : good ? 'text-[var(--viz-income)]' : 'text-[var(--viz-expense)]'}">
        {delta > 0 ? "▲" : "▼"} {Math.abs(delta)}% vs {c.compare === "yoy" ? "last year" : "previous period"}
      </span>
    {/if}
  </section>

  {#if c.metric === "balance" && data.rows.length}
    {@const first = data.rows[0]}
    {@const start = first.value - (first.income + first.expense)}
    {@const end = data.rows.at(-1)!.value}
    <dl class="grid gap-2.5 border-b px-5 py-5 text-[0.9375rem]">
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">At the start</dt><dd><Money value={start} currency={data.currency} tone="plain" /></dd></div>
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Now</dt><dd><Money value={end} currency={data.currency} tone="plain" /></dd></div>
      <div class="flex justify-between gap-3 border-t pt-2.5 font-medium"><dt>Change</dt><dd><Money value={end - start} currency={data.currency} /></dd></div>
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Highest</dt><dd><Money value={Math.max(...data.rows.map((r) => r.value))} currency={data.currency} tone="plain" /></dd></div>
    </dl>
  {:else if data.totals}
    <dl class="grid gap-2.5 border-b px-5 py-5 text-[0.9375rem]">
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Money in</dt><dd><Money value={data.totals.income} currency={data.currency} tone="income" /></dd></div>
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Money out</dt><dd><Money value={data.totals.expense} currency={data.currency} /></dd></div>
      <div class="flex justify-between gap-3 border-t pt-2.5 font-medium"><dt>Net</dt><dd><Money value={data.totals.net} currency={data.currency} /></dd></div>
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Transactions</dt><dd class="num">{data.totals.count.toLocaleString("en-GB")}</dd></div>
      {#if overTime && data.rows.length > 1 && !isCount && !c.cumulative}
        {@const per = data.rows.reduce((a, r) => a + r.value, 0) / data.rows.length}
        <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Average per {groupLabel.toLowerCase()}</dt><dd><Money value={Math.round(per)} currency={data.currency} /></dd></div>
      {/if}
      <div class="flex justify-between gap-3"><dt class="text-muted-foreground">Rows</dt><dd class="num">{data.rows.length}</dd></div>
    </dl>
  {/if}

  {#if top.length && c.chart !== "stat" && c.metric !== "balance"}
    <section class="grid gap-2.5 px-5 py-5">
      <h2 class="eyebrow">Largest</h2>
      {#each top as r (r.key)}
        <div class="flex min-w-0 items-baseline justify-between gap-3 text-[0.9375rem]">
          <span class="min-w-0 truncate">{r.label}</span>
          {#if isCount}<span class="num">{r.value}</span>{:else}<Money value={r.value} currency={data.currency} />{/if}
        </div>
      {/each}
    </section>
  {/if}
</aside>
