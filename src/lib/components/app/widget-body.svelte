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
  import SecondTotal from "./second-total.svelte";
  import Money from "./money.svelte";
  import Sparkline from "./sparkline.svelte";
  import { formatMoney } from "#lib/currency.ts";
  import { data as db } from "#lib/client/store.svelte.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { compactMoney, textWidth, widest } from "#lib/components/charts/chart-utils.ts";
  import { isPeriod } from "#lib/choices.ts";
  import { HOLDERS } from "#lib/drill.ts";
  import type { GroupKey } from "#lib/engine/query.ts";
  import { GROUP_LABELS, METRICS, type WidgetData } from "#lib/engine/widgets.ts";
  import { formatNumber } from "#lib/numbers.ts";

  let {
    name,
    data,
    chart,
    metric,
    group = "category",
    groupLabel = GROUP_LABELS[group as GroupKey],
    valueLabel = METRICS.find((m) => m.id === metric)!.label,
    drillHref,
    height,
    showValues = false,
    cumulative = false,
    single = false,
    changeInline = true,
    whole = data.rows,
  }: {
    name?: string;
    data: WidgetData;
    chart: string;
    metric: string;
    group?: string;
    groupLabel?: string;
    valueLabel?: string;
    drillHref?: (key: string | null) => string | undefined;
    height?: number;
    showValues?: boolean;
    single?: boolean;
    cumulative?: boolean;
    changeInline?: boolean;
    whole?: WidgetData["rows"];
  } = $props();

  let W = $state(0);

  const minus = $derived(metric === "out");
  const thisMonth = db.ledger.today.slice(0, 7);
  const partialLast = $derived(!!data.rows.length && (group === "month" || group === "year") && thisMonth.startsWith(data.rows.at(-1)!.key));
  const lone = $derived(data.rows.length === 1 && chart !== "treemap");
  const sizes = $derived(data.rows.map((r) => ({ ...r, value: minus ? Math.abs(r.value) : r.value })));
  const trend = $derived(data.trend?.map((v) => (minus ? Math.abs(v) : v)) ?? sizes.map((r) => r.value));
  const max = $derived(Math.max(1, ...data.rows.map((r) => Math.max(Math.abs(r.value), Math.abs(r.prev ?? 0)))));
  const sum = $derived(whole.reduce((a, r) => a + (metric === "balance" ? Math.max(0, r.value) : Math.abs(r.value)), 0) || 1);
  const isCount = $derived(metric === "count");
  const hero = $derived(data.totals ? pickMetric(data.totals, metric) : 0);
  const delta = $derived(change(data, metric));
  const hue = $derived(metric === "in" ? "var(--viz-income)" : minus ? "var(--viz-expense)" : "var(--series-1)");
  const plain = $derived(metric === "balance");
  const tone = $derived(plain ? "plain" : "auto");
  const totalHref = $derived(drillHref?.(null));
  const empty = $derived(!data.rows.some((r) => r.value || r.income || r.expense || r.count));
  const nearly = $derived(metric === "balance" && Math.min(...trend) > 0.5 * Math.max(...trend));

  const show = (v: number) => (isCount ? formatNumber(v) : formatMoney(v, data.currency));

  const heroText = $derived(show(hero));
  const sparks = $derived(W >= 190 && trend.length > 2 && trend.some((v) => v) && isPeriod(group));
  const heroRoom = $derived(W - (changeInline && delta !== null ? 80 : 0));
  const heroSize = $derived(Math.max(12, Math.floor(Math.min(32, Math.max(20, W * 0.115), heroRoom / (textWidth(heroText, 1, 600) - 0.03 * heroText.length)))));

  const phone = new IsMobile(640);
  const amountW = $derived(widest(data.rows.map((r) => show(r.value)), 15));
  const longest = $derived(widest(data.rows.map((r) => r.label), 15));
  const nameW = $derived(Math.ceil(Math.min(longest + 2, Math.max(96, Math.min(W * 0.36, 320)))));
  const under = $derived(phone.current || W - nameW - amountW - 96 < 48 || (W < 380 && nameW < longest));
  const sideW = $derived(data.rows.some((r) => r.prev !== undefined) ? 48 : 40);
  const side = $derived(!under || W - amountW - sideW - 24 >= 88);
  const small = $derived(under && W - amountW - 12 < 64);

  const totalOf = (f: (r: WidgetData["rows"][number]) => number) => data.rows.reduce((a, r) => a + f(r), 0);
  const valueTotal = $derived(metric === "balance" ? hero : cumulative ? (data.rows.at(-1)?.value ?? 0) : totalOf((r) => r.value));
  const counts = $derived(!isCount && W - 96 - columnW((r) => r.value, valueLabel) - 116 >= 0);
  const smallTable = $derived(W - columnW((r) => r.value, valueLabel) < 72);

  function columnW(f: (r: WidgetData["rows"][number]) => number, head: string) {
    return Math.max(widest([...data.rows.map((r) => show(f(r))), show(totalOf(f))], 15, 500), textWidth(head, 14, 500)) + 24;
  }
</script>

{#if empty && chart !== "stat"}
  <div class="text-muted-foreground grid min-h-32 flex-1 place-items-center text-center text-sm">Nothing in this period</div>
{:else if chart === "stat"}
  <div class="flex flex-1 flex-col gap-3" bind:clientWidth={W}>
    <div class="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <svelte:element
        this={totalHref ? "a" : "span"}
        href={totalHref}
        class="leading-none font-semibold tracking-[-0.03em] whitespace-nowrap {totalHref ? '-mx-1 rounded-xs px-1 decoration-2 underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring hover:underline' : ''}"
        style="font-size: {heroSize}px"
      >
        {#if isCount}<span class={hero ? "" : "text-muted-foreground"}>{heroText}</span>{:else}<Money value={hero} currency={data.currency} {tone} class="![font-variant-numeric:normal] !text-[length:inherit]" />{/if}
      </svelte:element>
      {#if changeInline && delta !== null}<ChangeChip {delta} {metric} />{/if}
    </div>
    {#if data.second}<SecondTotal value={pickMetric(data.second.totals, metric)} currency={data.second.currency} class="-mt-2 text-sm!" />{/if}
    {#if sparks}
      <div class="pointer-events-none relative max-h-64 min-h-8 flex-1"><Sparkline points={trend} fill tone={metric === "in" ? "income" : metric === "out" ? "expense" : "neutral"} /></div>
    {/if}
  </div>
{:else if chart === "donut"}
  <DonutChart {name} rows={data.rows} currency={data.currency} {isCount} {tone} hrefFor={drillHref} />
{:else if chart === "split"}
  <SplitBar {name} rows={data.rows} currency={data.currency} {isCount} {tone} hrefFor={drillHref} />
{:else if chart === "heatmap"}
  <HeatmapChart {name} rows={sizes} {group} currency={data.currency} {isCount} {minus} {hue} hrefFor={drillHref} />
{:else if chart === "table"}
  <div bind:clientWidth={W}>
    <table class="table-lines w-full text-[0.9375rem]">
      <thead>
        <tr class="th border-b">
          <th class="w-full pb-2 font-medium">{groupLabel}</th>
          {#if counts}<th class="pb-2 text-right font-medium">Transactions</th>{/if}
          <th class="pb-2 text-right font-medium">{valueLabel}</th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as r (r.key)}
          {@const href = r.key === "__other" ? undefined : drillHref?.(r.key)}
          <tr class="hover:bg-muted/50 border-b last:border-0">
            <td class="max-w-0 py-1.5" title={r.label}>
              <svelte:element this={href ? "a" : "div"} {href} class="truncate rounded-xs {href ? '-mx-1 block px-1 outline-none pointer-coarse:-my-1.5 pointer-coarse:py-1.5 focus-visible:ring-2 focus-visible:ring-ring hover:underline' : ''}">{r.label}</svelte:element>
            </td>
            {#if counts}<td class="num py-1.5 text-right">{formatNumber(r.count)}</td>{/if}
            <td class="py-1.5 text-right">{@render amount(r.value)}</td>
          </tr>
        {/each}
      </tbody>
      {#if data.rows.length > 1 && (metric !== "balance" || HOLDERS.includes(group))}
        <tfoot>
          <tr class="border-t-2 font-semibold">
            <td class="py-2">{#if totalHref}<a href={totalHref} class="-mx-1 block rounded-xs px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring hover:underline">Total</a>{:else}Total{/if}</td>
            {#if counts}<td class="num py-2 text-right">{formatNumber(totalOf((r) => r.count))}</td>{/if}
            <td class="py-2 text-right">{@render amount(valueTotal)}</td>
          </tr>
        </tfoot>
      {/if}
    </table>
  </div>
{:else if chart === "ranked"}
  <div
    class="grid gap-x-3"
    style="grid-template-columns: {under ? 'minmax(0, 1fr)' : `${nameW}px minmax(0, 1fr)`} {side ? 'auto' : ''} auto"
    bind:clientWidth={W}
  >
    {#each data.rows as r (r.key)}
      <BarRow
        label={r.label}
        value={r.value}
        {max}
        share={plain && r.value < 0 ? undefined : Math.abs(r.value) / sum}
        currency={data.currency}
        href={r.key === "__other" ? undefined : drillHref?.(r.key)}
        fill={r.key === "__other" || (plain && r.value < 0) ? "var(--viz-neutral)" : isCount || metric === "balance" ? "var(--series-1)" : r.value >= 0 ? "var(--viz-income)" : "var(--viz-expense)"}
        {isCount}
        {tone}
        prev={r.prev}
        upIsGood={metric !== "out"}
        {under}
        {side}
        {small}
      />
    {/each}
  </div>
{:else}
  <div class="flex flex-1 flex-col">
    {#if (chart === "stacked" || lone) && data.series}
      <StackedChart {name} rows={data.rows} names={data.series.names} values={data.series.values} currency={data.currency} {isCount} {minus} {height} {partialLast} {showValues} hrefFor={drillHref} />
    {:else if chart === "line" && !lone}
      <LineChart {name} rows={sizes} currency={data.currency} {height} {isCount} {minus} {plain} {hue} zero={!nearly} hrefFor={drillHref} />
    {:else if chart === "area" && !lone}
      <AreaChart {name} rows={sizes} names={data.series?.names} values={data.series?.values} currency={data.currency} {isCount} {minus} {plain} {height} {hue} hrefFor={drillHref} />
    {:else if chart === "treemap"}
      <TreemapChart {name} rows={sizes} currency={data.currency} {isCount} {minus} {plain} {height} {hue} hrefFor={drillHref} />
    {:else}
      <BarChart
        {name}
        rows={sizes}
        currency={data.currency}
        mode={chart === "bars" && metric === "net" && !single && !cumulative ? "paired" : "net"}
        {isCount}
        {minus}
        {plain}
        hue={metric === "net" ? undefined : hue}
        {partialLast}
        {height}
        {showValues}
        hrefFor={drillHref}
      />
    {/if}
  </div>
{/if}

{#snippet amount(value: number)}
  {#if isCount}<span class="num">{formatNumber(value)}</span>
  {:else}<Money {value} currency={data.currency} {tone} text={smallTable ? compactMoney(value, data.currency) : undefined} />{/if}
{/snippet}
