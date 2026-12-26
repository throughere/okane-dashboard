<script lang="ts">
  import BarChart from "#lib/components/charts/bar-chart.svelte";
  import StackedChart from "#lib/components/charts/stacked-chart.svelte";
  import DonutChart from "#lib/components/charts/donut-chart.svelte";
  import LineChart from "#lib/components/charts/line-chart.svelte";
  import TreemapChart from "#lib/components/charts/treemap-chart.svelte";
  import HeatmapChart from "#lib/components/charts/heatmap-chart.svelte";
  import SplitBar from "#lib/components/charts/split-bar.svelte";
  import AreaChart from "#lib/components/charts/area-chart.svelte";
  import ChangeChip from "./change-chip.svelte";
  import { change, pickMetric } from "#lib/stat.ts";
  import BarRow from "./bar-row.svelte";
  import Money from "./money.svelte";
  import Sparkline from "./sparkline.svelte";
  import type { WidgetData } from "#lib/engine/widgets.ts";

  let {
    data,
    chart,
    metric,
    group = "category",
    groupLabel = "Group",
    valueLabel = "Value",
    drillHref,
    height = 260,
    detailed = false,
    showValues = false,
    cumulative = false,
    single = false,
    changeInline = true,
  }: {
    data: WidgetData;
    chart: string;
    metric: string;
    group?: string;
    groupLabel?: string;
    valueLabel?: string;
    drillHref?: (key: string | null) => string | undefined;
    height?: number;
    detailed?: boolean;
    showValues?: boolean;
    single?: boolean;
    cumulative?: boolean;
    changeInline?: boolean;
  } = $props();

  const thisMonth = new Date().toISOString().slice(0, 7);
  const partialLast = $derived(data.rows.at(-1)?.key === thisMonth);
  const magnitude = $derived(data.rows.map((r) => ({ ...r, value: metric === "out" ? Math.abs(r.value) : r.value })));
  const trend = $derived(magnitude.map((r) => r.value));
  const showIn = $derived(detailed && metric !== "in" && data.rows.some((r) => r.income !== 0));
  const showOut = $derived(detailed && metric !== "out" && data.rows.some((r) => r.expense !== 0));
  const max = $derived(Math.max(1, ...data.rows.map((r) => Math.max(Math.abs(r.value), Math.abs(r.prev ?? 0)))));
  const sum = $derived(data.rows.reduce((a, r) => a + Math.abs(r.value), 0) || 1);
  const isCount = $derived(metric === "count");
  const hero = $derived(data.totals ? pickMetric(data.totals, metric) : 0);
  const delta = $derived(change(data, metric));
  const hue = $derived(metric === "in" ? "var(--viz-income)" : metric === "out" ? "var(--viz-expense)" : "var(--series-1)");
  const tone = $derived(metric === "balance" ? "plain" : "auto");
  const totalHref = $derived(drillHref?.(null));
</script>

{#if !data.rows.length && chart !== "stat"}
  <div class="text-muted-foreground grid h-full min-h-32 place-items-center text-sm">
    Nothing in {data.rangeLabel.toLowerCase()}
  </div>
{:else if chart === "stat"}
  <div class="flex min-h-0 flex-1 items-end justify-between gap-3">
    <div class="flex min-w-0 items-center gap-2">
      <svelte:element this={totalHref ? "a" : "span"} href={totalHref} class="min-w-0 truncate text-[clamp(1.125rem,10.5cqi,2rem)] leading-none font-semibold tracking-[-0.03em] {totalHref ? 'decoration-2 underline-offset-4 hover:underline' : ''}">
        {#if isCount}{hero.toLocaleString("en-GB")}{:else}<Money value={hero} currency={data.currency} {tone} class="![font-variant-numeric:normal] !text-[length:inherit]" />{/if}
      </svelte:element>
      {#if changeInline && delta !== null}<ChangeChip {delta} {metric} />{/if}
    </div>
    {#if trend.length > 2 && ["day", "month", "year"].includes(group)}
      <span class="hidden shrink-0 @[24rem]:block">
        <Sparkline points={trend} w={88} h={24} tone={metric === "in" ? "income" : metric === "out" ? "expense" : "neutral"} />
      </span>
    {/if}
  </div>
{:else if chart === "bars"}
  <BarChart
    rows={magnitude}
    currency={data.currency}
    mode={metric === "net" && !single && !cumulative ? "paired" : "net"}
    {isCount}
    hue={metric === "net" ? undefined : hue}
    {partialLast}
    {height}
    {showValues}
    hrefFor={drillHref}
  />
{:else if chart === "stacked"}
  {#if data.series}
    <StackedChart rows={data.rows} names={data.series.names} values={data.series.values} currency={data.currency} {isCount} {height} {partialLast} {showValues} hrefFor={drillHref} />
  {:else}
    <div class="text-muted-foreground grid min-h-32 place-items-center text-center text-sm">Choose what to split by to stack the columns.</div>
  {/if}
{:else if chart === "donut"}
  <DonutChart rows={data.rows} currency={data.currency} {isCount} {tone} hrefFor={drillHref} />
{:else if chart === "line"}
  <LineChart rows={magnitude} currency={data.currency} {height} {isCount} hrefFor={drillHref} />
{:else if chart === "area"}
  <AreaChart rows={magnitude} names={data.series?.names} values={data.series?.values} currency={data.currency} {isCount} {height} {hue} hrefFor={drillHref} />
{:else if chart === "split"}
  <SplitBar rows={data.rows} currency={data.currency} {isCount} {tone} hrefFor={drillHref} />
{:else if chart === "treemap"}
  <TreemapChart rows={data.rows} currency={data.currency} {isCount} {height} {hue} hrefFor={drillHref} />
{:else if chart === "heatmap"}
  <HeatmapChart rows={data.rows} {group} currency={data.currency} {isCount} {hue} hrefFor={drillHref} />
{:else if chart === "table"}
  <table class="table-lines w-full text-[0.9375rem]">
    <thead>
      <tr class="th border-b">
        <th class="pb-2 font-medium">{groupLabel}</th>
        <th class="w-20 pb-2 text-right font-medium">Count</th>
        {#if showIn}<th class="w-36 pb-2 text-right font-medium">In</th>{/if}
        {#if showOut}<th class="w-36 pb-2 text-right font-medium">Out</th>{/if}
        <th class="w-36 pb-2 text-right font-medium">{valueLabel}</th>
      </tr>
    </thead>
    <tbody>
      {#each data.rows as r (r.key)}
        {@const href = r.key === "__other" ? undefined : drillHref?.(r.key)}
        <tr class="hover:bg-muted/50 border-b last:border-0">
          <td class="max-w-0 truncate py-1.5 pr-3">
            {#if href}<a {href} class="hover:underline">{r.label}</a>{:else}{r.label}{/if}
          </td>
          <td class="num text-muted-foreground py-1.5 text-right">{r.count}</td>
          {#if showIn}<td class="py-1.5 text-right"><Money value={r.income} currency={data.currency} tone="income" /></td>{/if}
          {#if showOut}<td class="py-1.5 text-right"><Money value={r.expense} currency={data.currency} /></td>{/if}
          <td class="py-1.5 text-right font-medium">
            {#if isCount}<span class="num">{r.value}</span>{:else}<Money value={r.value} currency={data.currency} {tone} />{/if}
          </td>
        </tr>
      {/each}
    </tbody>
    {#if data.rows.length > 1 && metric !== "balance"}
      {@const sumOf = (f: (r: (typeof data.rows)[number]) => number) => data.rows.reduce((a, r) => a + f(r), 0)}
      {@const valueTotal = cumulative ? (data.rows.at(-1)?.value ?? 0) : sumOf((r) => r.value)}
      <tfoot>
        <tr class="border-t-2 font-medium">
          <td class="py-2 pr-3">{#if totalHref}<a href={totalHref} class="hover:underline">Total</a>{:else}Total{/if}</td>
          <td class="num text-muted-foreground py-2 text-right">{sumOf((r) => r.count).toLocaleString("en-GB")}</td>
          {#if showIn}<td class="py-2 text-right"><Money value={sumOf((r) => r.income)} currency={data.currency} tone="income" /></td>{/if}
          {#if showOut}<td class="py-2 text-right"><Money value={sumOf((r) => r.expense)} currency={data.currency} /></td>{/if}
          <td class="py-2 text-right">
            {#if isCount}<span class="num">{valueTotal.toLocaleString("en-GB")}</span>{:else}<Money value={valueTotal} currency={data.currency} />{/if}
          </td>
        </tr>
      </tfoot>
    {/if}
  </table>
{:else}
  <div class="grid grid-cols-[minmax(0,8rem)_minmax(2.5rem,1fr)_minmax(6.5rem,auto)] gap-x-3 @md:grid-cols-[11rem_minmax(3rem,1fr)_3rem_minmax(6.5rem,auto)]">
    {#each data.rows as r (r.key)}
      <BarRow
        label={r.label}
        value={r.value}
        {max}
        share={Math.abs(r.value) / sum}
        currency={data.currency}
        href={r.key === "__other" ? undefined : drillHref?.(r.key)}
        fill={r.key === "__other" ? "var(--viz-neutral)" : isCount || metric === "balance" ? "var(--series-1)" : r.value >= 0 ? "var(--viz-income)" : "var(--viz-expense)"}
        {isCount}
        {tone}
        prev={r.prev}
        upIsGood={metric !== "out"}
      />
    {/each}
  </div>
{/if}

{#if data.missingRates}
  <p class="text-muted-foreground mt-2 text-xs" role="status">Some amounts are left out: no exchange rate yet. <a href="/rates" class="underline underline-offset-2">Update rates</a></p>
{/if}
